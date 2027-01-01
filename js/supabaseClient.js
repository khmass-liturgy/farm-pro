// Supabase 클라이언트 초기화 + 동기 STORE 캐시.
//
// 기존 앱의 render*()/populate*Select()/getDrugOptions() 등 수십 곳이
// load(key)를 "동기 함수"로 가정하고 호출한다. 이를 깨지 않기 위해
// 부팅 시 refreshAllStores()로 전체 테이블을 한 번에 읽어 STORE에 캐싱하고,
// load(key)는 항상 STORE[key]를 동기적으로 반환한다.
// 저장(insertRow/updateRow/deleteRow)만 async로 Supabase에 접근한다.

const sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);

const STORE = { farms: [], drugs: [], vaccines: [], feeds: [], programs: [], batches: [], medicationLogs: [], rxProducts: [], prescriptions: [], clinicalAssessments: [], rodentAssessments: [], preShipments: [], movePermits: [], carriers: [], henShipments: [], necropsyReports: [], vetReportEntries: [], vetOfficeInfo: [], vetSavedReports: [], drugStatements: [], placementReports: [], vetPhotos: [], vetPhotoComments: [] };

// 현재 편집 중인 각 엔티티의 id. 여러 feature 파일이 공유하는 전역 상태라 여기서 한 번만 선언한다.
const editingId = { farm: null, drug: null, vaccine: null, feed: null, program: null, batch: null, medicationLog: null, rxProduct: null, prescription: null, clinicalAssessment: null, rodentAssessment: null, preShipment: null, movePermit: null, henShipment: null, necropsyReport: null, vetReportEntry: null, drugStatement: null, placementReport: null };

// 빈 입력칸("")을 0으로 저장하지 않기 위한 변환. 숫자 칸은 안 적으면 null이어야 한다
// (0으로 들어가면 "사육수수 0마리"처럼 사실과 다른 값이 서식에 인쇄된다).
function numOrNull(v) {
  return v === '' || v == null ? null : Number(v);
}

// key(JS 쪽에서 쓰는 이름) -> { table, orderBy, ascending, columns(insert/update 시 허용 필드), toRow, fromRow }
const TABLES = {
  farms: {
    table: 'farms', orderBy: 'created_at', ascending: true,
    toRow(o) {
      return {
        name: o.name, owner: o.owner, type: o.type,
        count: o.count === '' || o.count == null ? null : Number(o.count),
        address: o.address, phone: o.phone || null, vet: o.vet || null, vet_phone: o.vet_phone || null,
        houses: o.houses === '' || o.houses == null ? null : Number(o.houses),
        focus: o.focus || null, notes: o.notes || null,
        owner_birth: o.owner_birth || null, barn_range: o.barn_range || null,
      };
    },
    fromRow(r) { return { ...r }; },
  },
  drugs: {
    table: 'drugs', orderBy: 'created_at', ascending: true,
    toRow(o) {
      return {
        name: o.name, type: o.type, ingredient: o.ingredient || null, maker: o.maker || null,
        dose: o.dose || null, withdrawal: o.withdrawal || null, indication: o.indication || null, notes: o.notes || null,
      };
    },
    fromRow(r) { return { ...r }; },
  },
  vaccines: {
    table: 'vaccines', orderBy: 'created_at', ascending: true,
    toRow(o) {
      return {
        name: o.name, disease: o.disease || null, method: o.method, age: o.age || null, dilution: o.dilution || null,
        maker: o.maker || null, ingredient: o.ingredient || null,
        species: o.species || '공통', notes: o.notes || null,
      };
    },
    fromRow(r) { return { ...r }; },
  },
  feeds: {
    table: 'feeds', orderBy: 'created_at', ascending: true,
    toRow(o) {
      return {
        name: o.name, type: o.type, ingredient: o.ingredient || null, maker: o.maker || null,
        dose: o.dose || null, period: o.period || null, effect: o.effect || null, notes: o.notes || null,
      };
    },
    fromRow(r) { return { ...r }; },
  },
  programs: {
    table: 'programs', orderBy: 'created_at', ascending: true,
    toRow(o) {
      return {
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName || null,
        name: o.name, duration: Number(o.duration) || 30, placement_date: o.placementDate || null,
        species: o.species || null, breed: o.breed || null,
        houses: o.houses === '' || o.houses == null ? null : Number(o.houses),
        bird_count: o.birdCount === '' || o.birdCount == null ? null : Number(o.birdCount),
        focus: o.focus || null, notes: o.notes || null,
        feed_memo: o.feedMemo || null, feed_items: o.feedItems || [], days: o.days || [],
      };
    },
    fromRow(r) {
      return {
        id: r.id, farmId: r.farm_id, farmName: r.farm_name_snapshot,
        name: r.name, duration: r.duration, placementDate: r.placement_date,
        species: r.species, breed: r.breed,
        houses: r.houses, birdCount: r.bird_count,
        focus: r.focus, notes: r.notes,
        feedMemo: r.feed_memo, feedItems: r.feed_items || [], days: r.days || [],
        createdAt: r.created_at,
      };
    },
  },
  batches: {
    table: 'batches', orderBy: 'placement_date', ascending: false,
    toRow(o) {
      return {
        farm_id: o.farmId, program_id: o.programId || null, program_name_snapshot: o.programName || null,
        house: o.house || null, placement_date: o.placementDate,
        bird_count: o.birdCount === '' || o.birdCount == null ? null : Number(o.birdCount),
        species: o.species || null, breed: o.breed || null,
        status: o.status || 'active', end_date: o.endDate || null, notes: o.notes || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, farmId: r.farm_id, programId: r.program_id, programName: r.program_name_snapshot,
        house: r.house, placementDate: r.placement_date, birdCount: r.bird_count,
        species: r.species, breed: r.breed,
        status: r.status, endDate: r.end_date, notes: r.notes, createdAt: r.created_at,
      };
    },
  },
  medicationLogs: {
    table: 'medication_logs', orderBy: 'log_date', ascending: false,
    toRow(o) {
      return {
        batch_id: o.batchId || null, log_date: o.logDate, program_day: o.programDay ?? null,
        // 입추 없이 농장만 고른 진료기록일 때만 보낸다(입추가 있으면 농장은 입추에서 찾는다). 그래서
        // schema.sql을 다시 실행하기 전 DB에서도 입추가 있는 기록 저장은 그대로 된다.
        ...(o.farmId ? { farm_id: o.farmId } : {}),
        drug_id: o.drugId || null, drug_name_text: o.drugName || null,
        vaccine_id: o.vaccineId || null, vaccine_name_text: o.vaccineName || null,
        dose_note: o.doseNote || null, administered_by_email: o.administeredByEmail || null,
        note: o.note || null, disease: o.disease || null,
        // 명시적으로 false를 넘긴 경우(미투약)만 false. 나머지는 전부 실제 투약으로 본다.
        administered: o.administered === false ? false : true,
        necropsy_photos: o.necropsyPhotos || [],
      };
    },
    fromRow(r) {
      return {
        id: r.id, batchId: r.batch_id, farmId: r.farm_id || null, logDate: r.log_date, programDay: r.program_day,
        drugId: r.drug_id, drugName: r.drug_name_text, vaccineId: r.vaccine_id, vaccineName: r.vaccine_name_text,
        doseNote: r.dose_note, administeredByEmail: r.administered_by_email, note: r.note,
        disease: r.disease, administered: r.administered !== false,
        necropsyPhotos: r.necropsy_photos || [], createdAt: r.created_at,
      };
    },
  },
  rxProducts: {
    table: 'prescription_products', orderBy: 'name', ascending: true,
    toRow(o) {
      return {
        name: o.name, ingredient: o.ingredient || null,
        withdrawal_days: o.withdrawal_days === '' || o.withdrawal_days == null ? null : Number(o.withdrawal_days),
        purpose: o.purpose || null, dose_amount: o.dose_amount || null,
        category: o.category, usage_method: o.usage_method,
      };
    },
    fromRow(r) { return { ...r }; },
  },
  prescriptions: {
    table: 'prescriptions', orderBy: 'created_at', ascending: false,
    toRow(o) {
      return {
        issue_date: o.issueDate, scope: o.scope || 'group',
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        owner_snapshot: o.owner || null, phone_snapshot: o.phone || null,
        owner_birth_snapshot: o.ownerBirth || null, animal_type_snapshot: o.animalType || null,
        head_count_snapshot: o.headCount === '' || o.headCount == null ? null : Number(o.headCount),
        barn_range_snapshot: o.barnRange || null,
        items: o.items || [],
        issued_by_email: o.issuedByEmail || null,
        signature: o.signature || null, sign_mode: o.signMode || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, issueNo: r.issue_no, issueDate: r.issue_date, validUntil: r.valid_until, scope: r.scope,
        farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, phone: r.phone_snapshot, ownerBirth: r.owner_birth_snapshot,
        animalType: r.animal_type_snapshot, headCount: r.head_count_snapshot, barnRange: r.barn_range_snapshot,
        items: r.items || [],
        issuedByEmail: r.issued_by_email, createdAt: r.created_at,
        signature: r.signature || null, signMode: r.sign_mode || null,
      };
    },
  },
  rodentAssessments: {
    table: 'rodent_assessments', orderBy: 'assessed_at', ascending: false,
    toRow(o) {
      return {
        assessed_at: o.assessedAt, farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        scores: o.scores || {}, evidence: o.evidence || {},
        risk_score: o.riskScore, max_score: o.maxScore, risk_pct: o.riskPct,
        grade: o.grade, critical_count: o.criticalCount, area_scores: o.areaScores || {},
        notes: o.notes || null, assessed_by_email: o.assessedByEmail || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, assessedAt: r.assessed_at, farmId: r.farm_id, farmName: r.farm_name_snapshot,
        scores: r.scores || {}, evidence: r.evidence || {},
        riskScore: r.risk_score, maxScore: r.max_score, riskPct: Number(r.risk_pct),
        grade: r.grade, criticalCount: r.critical_count, areaScores: r.area_scores || {},
        notes: r.notes, assessedByEmail: r.assessed_by_email, createdAt: r.created_at,
      };
    },
  },
  preShipments: {
    table: 'pre_shipment_inspections', orderBy: 'sampled_at', ascending: false,
    toRow(o) {
      return {
        doc_no: o.docNo || null, purpose: o.purpose || '출하전검사', sampled_at: o.sampledAt,
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        owner_snapshot: o.owner || null, address_snapshot: o.address || null, phone_snapshot: o.phone || null,
        scale: numOrNull(o.scale), house_count: numOrNull(o.houseCount),
        species: o.species || null, breed: o.breed || null, housing_type: o.housingType || null,
        ship_date: o.shipDate || null, ship_houses: o.shipHouses || null,
        ship_count: numOrNull(o.shipCount), age_days: numOrNull(o.ageDays),
        etc_note: o.etcNote || null, rows: o.rows || [],
        sampler_org: o.samplerOrg || null, sampler_title: o.samplerTitle || null,
        sampler_name: o.samplerName || null, sampler_phone: o.samplerPhone || null,
        request_org: o.requestOrg || null, requested_at: o.requestedAt || null,
        created_by_email: o.createdByEmail || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, docNo: r.doc_no, purpose: r.purpose, sampledAt: r.sampled_at,
        farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, address: r.address_snapshot, phone: r.phone_snapshot,
        scale: r.scale, houseCount: r.house_count,
        species: r.species, breed: r.breed, housingType: r.housing_type,
        shipDate: r.ship_date, shipHouses: r.ship_houses, shipCount: r.ship_count, ageDays: r.age_days,
        etcNote: r.etc_note, rows: r.rows || [],
        samplerOrg: r.sampler_org, samplerTitle: r.sampler_title,
        samplerName: r.sampler_name, samplerPhone: r.sampler_phone,
        requestOrg: r.request_org, requestedAt: r.requested_at,
        createdByEmail: r.created_by_email, createdAt: r.created_at,
      };
    },
  },
  // 데이터 › 약품 거래명세표 (js/drugStatements.js). items 원소: { name, spec, kind, qty, unitPrice, amount }
  // balanceAmount: 명세표에 적힌 최종 잔액
  drugStatements: {
    table: 'drug_statements', orderBy: 'trade_date', ascending: false,
    toRow(o) {
      return {
        trade_date: o.tradeDate, farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        owner_snapshot: o.owner || null, address_snapshot: o.address || null, phone_snapshot: o.phone || null,
        printed_farm_name: o.printedFarmName || null, items: o.items || [],
        total_amount: numOrNull(o.totalAmount), memo: o.memo || null,
        image_path: o.imagePath || null, ocr_text: o.ocrText || null,
        created_by_email: o.createdByEmail || null,
        // balance_amount 컬럼은 나중에 추가됐다. schema.sql을 아직 안 돌린 DB에서도 저장이 되도록
        // 값을 넘긴 경우에만 보낸다(drugStatements.js가 컬럼 없음 오류면 빼고 다시 저장한다).
        ...(o.balanceAmount !== undefined ? { balance_amount: numOrNull(o.balanceAmount) } : {}),
        // 2쪽부터의 사진(여러 쪽 명세표). 넘긴 경우에만 보낸다 — 넘기지 않은 저장이 있어도 지우지 않게.
        ...(o.extraImagePaths !== undefined ? { extra_image_paths: o.extraImagePaths && o.extraImagePaths.length ? o.extraImagePaths : null } : {}),
      };
    },
    fromRow(r) {
      return {
        id: r.id, tradeDate: r.trade_date, farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, address: r.address_snapshot, phone: r.phone_snapshot,
        printedFarmName: r.printed_farm_name, items: r.items || [],
        totalAmount: r.total_amount == null ? null : Number(r.total_amount), memo: r.memo,
        balanceAmount: r.balance_amount == null ? null : Number(r.balance_amount),
        imagePath: r.image_path, ocrText: r.ocr_text,
        extraImagePaths: Array.isArray(r.extra_image_paths) ? r.extra_image_paths.filter(Boolean) : [],
        createdByEmail: r.created_by_email, createdAt: r.created_at,
      };
    },
  },
  movePermits: {
    table: 'move_permits', orderBy: 'issue_date', ascending: false,
    toRow(o) {
      return {
        form_type: o.formType || 'general',
        doc_no_prefix: o.docNoPrefix || null, doc_no_serial: numOrNull(o.docNoSerial),
        issue_date: o.issueDate || null, // 빈 양식은 발급일 없이 저장한다
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        owner_snapshot: o.owner || null, address_snapshot: o.address || null, phone_snapshot: o.phone || null,
        owner_birth_snapshot: o.ownerBirth || null, head_count: numOrNull(o.headCount),
        clinical_signs: o.clinicalSigns || [], dead_count: numOrNull(o.deadCount),
        laying_rate: numOrNull(o.layingRate), clinical_result: o.clinicalResult || '정상',
        sampling_date: o.samplingDate || null, test_result: o.testResult || null,
        test_16w: !!o.test16w, test_36w: !!o.test36w, test_56w: !!o.test56w,
        mg_vaccine: o.mgVaccine || null,
        ship_to: o.shipTo || null, ship_count: numOrNull(o.shipCount),
        release_date: o.releaseDate || null, vehicle_no: o.vehicleNo || null,
        species: o.species || null, breed: o.breed || null, age_label: o.ageLabel || null,
        carrier_name: o.carrierName || null, carrier_phone: o.carrierPhone || null,
        note: o.note || null, issued_by_email: o.issuedByEmail || null,
        signature: o.signature || null, sign_mode: o.signMode || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, formType: r.form_type,
        docNoPrefix: r.doc_no_prefix, docNoSerial: r.doc_no_serial, issueDate: r.issue_date,
        farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, address: r.address_snapshot, phone: r.phone_snapshot,
        ownerBirth: r.owner_birth_snapshot, headCount: r.head_count,
        clinicalSigns: Array.isArray(r.clinical_signs) ? r.clinical_signs : [], deadCount: r.dead_count, // 배열이 아닌 값({} 등)이 들어 있어도 인쇄·PDF가 멈추지 않게
        layingRate: r.laying_rate == null ? null : Number(r.laying_rate),
        clinicalResult: r.clinical_result,
        samplingDate: r.sampling_date, testResult: r.test_result,
        test16w: r.test_16w, test36w: r.test_36w, test56w: r.test_56w,
        mgVaccine: r.mg_vaccine,
        shipTo: r.ship_to, shipCount: r.ship_count,
        releaseDate: r.release_date, vehicleNo: r.vehicle_no,
        species: r.species, breed: r.breed, ageLabel: r.age_label,
        carrierName: r.carrier_name, carrierPhone: r.carrier_phone,
        note: r.note, issuedByEmail: r.issued_by_email, createdAt: r.created_at,
        signature: r.signature || null, signMode: r.sign_mode || null,
      };
    },
  },
  carriers: {
    table: 'carriers', orderBy: 'name', ascending: true,
    toRow(o) {
      return { name: o.name, vehicle_no: o.vehicleNo || '', phone: o.phone || null, note: o.note || null };
    },
    fromRow(r) {
      return { id: r.id, name: r.name, vehicleNo: r.vehicle_no || '', phone: r.phone, note: r.note };
    },
  },
  henShipments: {
    table: 'hen_shipments', orderBy: 'applied_at', ascending: false,
    toRow(o) {
      return {
        doc_no: o.docNo || null,
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        owner_snapshot: o.owner || null, address_snapshot: o.address || null, phone_snapshot: o.phone || null,
        ship_count: numOrNull(o.shipCount), ship_week: numOrNull(o.shipWeek),
        ship_date: o.shipDate || null, slaughterhouse: o.slaughterhouse || null,
        reexam: !!o.reexam,
        applied_at: o.appliedAt, request_org: o.requestOrg || null,
        signature: o.signature || null, sign_mode: o.signMode || null,
        created_by_email: o.createdByEmail || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, docNo: r.doc_no,
        farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, address: r.address_snapshot, phone: r.phone_snapshot,
        shipCount: r.ship_count, shipWeek: r.ship_week,
        shipDate: r.ship_date, slaughterhouse: r.slaughterhouse,
        reexam: r.reexam,
        appliedAt: r.applied_at, requestOrg: r.request_org,
        signature: r.signature || null, signMode: r.sign_mode || (r.signature ? 'sign' : null),
        createdByEmail: r.created_by_email, createdAt: r.created_at,
      };
    },
  },
  // 공수의 보고서 › 사진자료실(js/vetPhotos.js). 농장 이름·농장주는 올릴 당시 값을 스냅샷으로 남긴다.
  // path = 인쇄용 사진(긴 변 1600px), thumbPath = 목록용 미리보기(긴 변 480px). 둘 다 necropsy-photos 버킷 경로.
  vetPhotos: {
    table: 'vet_photos', orderBy: 'taken_date', ascending: false,
    toRow(o) {
      return {
        taken_date: o.takenDate, farm_id: o.farmId || null,
        farm_name_snapshot: o.farmName || null, owner_snapshot: o.owner || null,
        category: String(o.category || '').trim() || '기타', caption: o.caption || null,
        path: o.path, thumb_path: o.thumbPath || null, file_name: o.fileName || null,
        created_by_email: o.createdByEmail || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, takenDate: r.taken_date, farmId: r.farm_id,
        farmName: r.farm_name_snapshot, owner: r.owner_snapshot,
        category: r.category || '기타', caption: r.caption || '',
        path: r.path, thumbPath: r.thumb_path, fileName: r.file_name,
        createdByEmail: r.created_by_email, createdAt: r.created_at,
      };
    },
  },
  // 사진자료실 사진마다 다는 코멘트(js/vetPhotos.js). 오래된 것부터.
  vetPhotoComments: {
    table: 'vet_photo_comments', orderBy: 'created_at', ascending: true,
    toRow(o) {
      return { photo_id: o.photoId, body: String(o.body || '').trim(), created_by_email: o.createdByEmail || null };
    },
    fromRow(r) {
      return { id: r.id, photoId: r.photo_id, body: r.body || '', createdByEmail: r.created_by_email, createdAt: r.created_at };
    },
  },
  // 입식신고(가축(닭ㆍ오리)의 입식 사전 신고서). 신고인 정보는 신고 당시 값을 스냅샷으로 남긴다.
  // placement_dates = [{ date: 'YYYY-MM-DD', count: 수수|null }], checklist = { 항목key: { i, q, w } },
  // signature = 신고인 서명 PNG(data URL) — js/placementReport.js 참고.
  placementReports: {
    table: 'placement_reports', orderBy: 'report_date', ascending: false,
    toRow(o) {
      return {
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        owner_snapshot: o.owner || null, phone_snapshot: o.phone || null, address_snapshot: o.address || null,
        species: o.species || null, current_scale: o.currentScale || null,
        placement_count: numOrNull(o.placementCount), placement_age: o.placementAge || null,
        placement_dates: Array.isArray(o.placementDates) ? o.placementDates : [],
        facility_houses: numOrNull(o.facilityHouses), facility_area: numOrNull(o.facilityArea),
        rearing_type: o.rearingType || null, ship_plan: o.shipPlan || null,
        supplier_rep: o.supplierRep || null, supplier_phone: o.supplierPhone || null, supplier_address: o.supplierAddress || null,
        integrator_rep: o.integratorRep || null, integrator_phone: o.integratorPhone || null, integrator_address: o.integratorAddress || null,
        disinfect_ok: o.disinfectOk !== false, quarantine_ok: o.quarantineOk !== false, working_ok: o.workingOk !== false,
        checklist: o.checklist && typeof o.checklist === 'object' ? o.checklist : {},
        report_date: o.reportDate, recipient: o.recipient || null,
        signer_name: o.signerName || null, signature: o.signature || null, sign_mode: o.signMode || null,
        created_by_email: o.createdByEmail || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, phone: r.phone_snapshot, address: r.address_snapshot,
        species: r.species, currentScale: r.current_scale,
        placementCount: r.placement_count, placementAge: r.placement_age,
        placementDates: Array.isArray(r.placement_dates) ? r.placement_dates : [],
        facilityHouses: r.facility_houses, facilityArea: r.facility_area == null ? null : Number(r.facility_area),
        rearingType: r.rearing_type, shipPlan: r.ship_plan,
        supplierRep: r.supplier_rep, supplierPhone: r.supplier_phone, supplierAddress: r.supplier_address,
        integratorRep: r.integrator_rep, integratorPhone: r.integrator_phone, integratorAddress: r.integrator_address,
        disinfectOk: r.disinfect_ok, quarantineOk: r.quarantine_ok, workingOk: r.working_ok,
        checklist: r.checklist || {},
        reportDate: r.report_date, recipient: r.recipient,
        signerName: r.signer_name, signature: r.signature, signMode: r.sign_mode || (r.signature ? 'sign' : null),
        createdByEmail: r.created_by_email, createdAt: r.created_at,
      };
    },
  },
  // 부검소견서(검안서). 농장 정보는 발급 당시 값을 스냅샷으로 남긴다.
  necropsyReports: {
    table: 'necropsy_reports', orderBy: 'visit_date', ascending: false,
    toRow(o) {
      return {
        doc_no: o.docNo || null, visit_date: o.visitDate, issue_date: o.issueDate || null,
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        owner_snapshot: o.owner || null, phone_snapshot: o.phone || null,
        address_snapshot: o.address || null, species: o.species || null,
        farm_status: o.farmStatus || null, findings: o.findings || null,
        final_opinion: o.finalOpinion || null, prescription: o.prescription || null,
        created_by_email: o.createdByEmail || null,
        signature: o.signature || null, sign_mode: o.signMode || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, docNo: r.doc_no, visitDate: r.visit_date, issueDate: r.issue_date,
        farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, phone: r.phone_snapshot, address: r.address_snapshot, species: r.species,
        farmStatus: r.farm_status, findings: r.findings,
        finalOpinion: r.final_opinion, prescription: r.prescription,
        createdByEmail: r.created_by_email, createdAt: r.created_at,
        signature: r.signature || null, signMode: r.sign_mode || null,
      };
    },
  },
  clinicalAssessments: {
    table: 'clinical_assessments', orderBy: 'assessed_at', ascending: false,
    toRow(o) {
      return {
        assessed_at: o.assessedAt, farm_id: o.farmId || null, farm_name_snapshot: o.farmName,
        batch_id: o.batchId || null,
        subject_id: o.subjectId || null, house: o.house || null,
        age_days: o.ageDays === '' || o.ageDays == null ? null : Number(o.ageDays),
        temperature_c: o.temperatureC === '' || o.temperatureC == null ? null : Number(o.temperatureC),
        humidity_pct: o.humidityPct === '' || o.humidityPct == null ? null : Number(o.humidityPct),
        scs: o.scs || {}, clinical: o.clinical || {},
        scs_score: o.scsScore, scs_unknown: o.scsUnknown, clinical_score: o.clinicalScore,
        si: o.si, ci: o.ci, di: o.di, grade: o.grade, urgent_flags: o.urgentFlags || [],
        notes: o.notes || null, assessed_by_email: o.assessedByEmail || null,
      };
    },
    fromRow(r) {
      return {
        id: r.id, assessedAt: r.assessed_at, farmId: r.farm_id, farmName: r.farm_name_snapshot,
        batchId: r.batch_id,
        subjectId: r.subject_id, house: r.house, ageDays: r.age_days,
        temperatureC: r.temperature_c, humidityPct: r.humidity_pct,
        scs: r.scs || {}, clinical: r.clinical || {},
        scsScore: r.scs_score, scsUnknown: r.scs_unknown, clinicalScore: r.clinical_score,
        si: Number(r.si), ci: Number(r.ci), di: Number(r.di), grade: r.grade,
        urgentFlags: r.urgent_flags || [],
        notes: r.notes, assessedByEmail: r.assessed_by_email, createdAt: r.created_at,
      };
    },
  },
  vetReportEntries: {
    table: 'vet_report_entries', orderBy: 'visit_date', ascending: true,
    toRow(o) {
      return {
        visit_date: o.visitDate,
        farm_id: o.farmId || null, farm_name_snapshot: o.farmName || null,
        owner_snapshot: o.owner || null, address_snapshot: o.address || null,
        species_snapshot: o.species || null, scale_snapshot: numOrNull(o.scale),
        content: o.content || '',
        created_by_email: o.createdByEmail || null,
        // 일자별 근무내용의 관련자료 사진 경로(올린 순서). 값이 있을 때만 보내서 이 컬럼이 아직 없는 DB에서도
        // 방문 기록 저장·수정이 그대로 된다.
        ...(o.photos !== undefined ? { photos: o.photos } : {}),
        // 예찰내용이 "이동승인서 발급"인 날, 일자별 근무내용 관련자료(이동승인서)에 찍을 운송인 성명·차량번호.
        // 이 두 컬럼이 아직 없는 DB에서는 fromRow가 undefined를 돌려주므로 보내지 않는다(다른 저장은 그대로 된다).
        ...(o.carrierName !== undefined ? { carrier_name: o.carrierName || null } : {}),
        ...(o.vehicleNo !== undefined ? { vehicle_no: o.vehicleNo || null } : {}),
      };
    },
    fromRow(r) {
      return {
        id: r.id, visitDate: r.visit_date,
        farmId: r.farm_id, farmName: r.farm_name_snapshot,
        owner: r.owner_snapshot, address: r.address_snapshot,
        species: r.species_snapshot, scale: r.scale_snapshot,
        content: r.content,
        photos: r.photos || [],
        carrierName: r.carrier_name, vehicleNo: r.vehicle_no,
        createdByEmail: r.created_by_email, createdAt: r.created_at,
      };
    },
  },
  // 월별 보고서 저장본(인쇄 본문 html은 용량이 커서 목록에는 싣지 않는다 — columns로 제외하고 불러올 때만 따로 읽는다)
  vetSavedReports: {
    table: 'vet_saved_reports', orderBy: 'updated_at', ascending: false,
    columns: 'id,ym,kind,meta,saved_by_email,updated_at',
    toRow(o) {
      return { ym: o.ym, kind: o.kind, html: o.html, meta: o.meta || {}, saved_by_email: o.savedByEmail || null };
    },
    fromRow(r) {
      return { id: r.id, ym: r.ym, kind: r.kind, meta: r.meta || {}, savedByEmail: r.saved_by_email, updatedAt: r.updated_at };
    },
  },
  // 단일 행(id=true)짜리 설정표라 orderBy는 의미가 없지만 load()/refreshAllStores()가
  // 공통으로 거치는 select 경로를 그대로 타야 해서 다른 테이블과 같은 모양을 갖춘다.
  vetOfficeInfo: {
    table: 'vet_office_info', orderBy: 'updated_at', ascending: false,
    toRow(o) {
      return {
        id: true,
        clinic_name: o.clinicName || null, vet_name: o.vetName || null, license_no: o.licenseNo || null,
        address: o.address || null, resident_no: o.residentNo || null,
        bank_name: o.bankName || null, bank_account: o.bankAccount || null,
        travel_fee_per_visit: numOrNull(o.travelFeePerVisit) ?? 20000,
        monthly_activity_allowance: numOrNull(o.monthlyActivityAllowance),
        // 근무상황보고서 기타실적에 직접 입력해 저장한 문구(항목 번호 → 문구 목록). 값이 없으면 아예 보내지 않아서
        // 이 컬럼이 아직 없는 DB에서도 사무실 정보 저장이 그대로 된다.
        ...(o.workEtcOptions !== undefined ? { work_etc_options: o.workEtcOptions } : {}),
      };
    },
    fromRow(r) {
      return {
        id: r.id,
        clinicName: r.clinic_name, vetName: r.vet_name, licenseNo: r.license_no,
        address: r.address, residentNo: r.resident_no,
        bankName: r.bank_name, bankAccount: r.bank_account,
        travelFeePerVisit: r.travel_fee_per_visit, monthlyActivityAllowance: r.monthly_activity_allowance,
        workEtcOptions: r.work_etc_options || {},
        updatedAt: r.updated_at,
      };
    },
  },
};

function load(key) {
  return STORE[key] || [];
}

async function refreshOne(key) {
  const cfg = TABLES[key];
  const { data, error } = await sb.from(cfg.table).select(cfg.columns || '*').order(cfg.orderBy, { ascending: cfg.ascending });
  if (error) throw error;
  STORE[key] = (data || []).map(cfg.fromRow);
  return STORE[key];
}

// 테이블 하나가 실패해도 앱 전체를 못 쓰게 만들지 않는다.
// 새 기능을 배포한 직후 supabase/schema.sql을 아직 실행하지 않았으면 그 테이블만
// 조회에 실패하는데, 예전처럼 Promise.all로 묶으면 부팅이 통째로 중단돼 화면이 뜨지 않았다.
// 전부 실패한 경우(설정·네트워크·인증 문제)에만 호출부로 에러를 올린다.
// 마지막 새로고침에서 읽지 못한 표의 key(새 기능의 표를 schema.sql로 아직 만들지 않은 경우 등) — 화면이 이유를 안내하는 데 쓴다.
let STORE_FAILED = new Set();
async function refreshAllStores() {
  const keys = Object.keys(TABLES);
  const results = await Promise.allSettled(keys.map(refreshOne));
  const failed = results
    .map((r, i) => (r.status === 'rejected' ? { key: keys[i], table: TABLES[keys[i]].table, reason: r.reason } : null))
    .filter(Boolean);
  STORE_FAILED = new Set(failed.map(f => f.key));
  if (failed.length === keys.length) throw failed[0].reason;
  failed.forEach(f => {
    console.warn(`[farm-pro] '${f.table}' 테이블을 불러오지 못했습니다. supabase/schema.sql을 실행했는지 확인하세요.`, f.reason);
  });
  return failed;
}

// PostgREST 오류 원문("Could not find the 'x' column ... in the schema cache")만으로는
// 무엇을 해야 할지 알 수 없다. 새 컬럼을 추가하는 기능을 배포한 뒤 supabase/schema.sql을
// 아직 실행하지 않았거나, 실행은 했지만 PostgREST 스키마 캐시가 아직 갱신되지 않은 경우다.
// 저장 경로가 모두 insertRow/updateRow를 지나므로 여기서 한 번에 안내 문구로 바꾼다.
function describeDbError(error) {
  const msg = error?.message || String(error);
  const col = /Could not find the '([^']+)' column of '([^']+)'/.exec(msg);
  if (col) {
    return `저장에 필요한 '${col[2]}.${col[1]}' 컬럼이 데이터베이스에 없습니다.\n\n` +
      `Supabase SQL Editor에서 supabase/schema.sql을 다시 실행하세요.\n` +
      `이미 실행하셨다면 스키마 캐시 갱신이 필요합니다:\n` +
      `    notify pgrst, 'reload schema';\n\n(원문: ${msg})`;
  }
  if (/row-level security/i.test(msg)) {
    return `이 작업을 할 권한이 없습니다(RLS 정책).\n\n` +
      `로그아웃 후 다시 로그인해보시고, 그래도 같으면 supabase/schema.sql의 ` +
      `맨 끝 RLS 정책 블록을 다시 실행하세요.\n\n(원문: ${msg})`;
  }
  return msg;
}

async function insertRow(key, obj) {
  const cfg = TABLES[key];
  const { data, error } = await sb.from(cfg.table).insert(cfg.toRow(obj)).select().single();
  if (error) throw new Error(describeDbError(error));
  const row = cfg.fromRow(data);
  STORE[key] = [...(STORE[key] || []), row];
  return row;
}

async function updateRow(key, id, obj) {
  const cfg = TABLES[key];
  const { data, error } = await sb.from(cfg.table).update(cfg.toRow(obj)).eq('id', id).select().single();
  if (error) throw new Error(describeDbError(error));
  const row = cfg.fromRow(data);
  STORE[key] = (STORE[key] || []).map(r => r.id === id ? row : r);
  return row;
}

async function deleteRow(key, id) {
  const cfg = TABLES[key];
  const { error } = await sb.from(cfg.table).delete().eq('id', id);
  if (error) throw new Error(describeDbError(error));
  STORE[key] = (STORE[key] || []).filter(r => r.id !== id);
}
