// ─── 투약 이력 기록(실적) ──────────────────────────────────────────────
function onLogDrugChange() {
  const sel = document.getElementById('ml-drug-sel');
  document.getElementById('ml-drug-custom').style.display = sel.value === '__custom__' ? '' : 'none';
  fillMlDoseFromDrug();
}
// 약품을 고르면 약품 마스터의 「표준 용량/방법」을 투여량 칸에 채운다.
// 사용자가 직접 적은 내용은 덮어쓰지 않는다 — 칸이 비었거나, 직전에 자동으로 채운 값
// 그대로일 때만 바꾼다(약품을 바꾸면 따라 바뀌고, 손댄 뒤에는 그대로 둔다).
let mlAutoDose = '';
function fillMlDoseFromDrug() {
  const sel = document.getElementById('ml-drug-sel');
  const el = document.getElementById('ml-dose-note');
  if (!sel || !el) return;
  const cur = el.value.trim();
  if (cur && cur !== mlAutoDose) return;
  const dose = (sel.selectedOptions[0]?.dataset.dose || '').trim();
  el.value = dose;
  mlAutoDose = dose;
}
function onLogVaccineChange() {
  const sel = document.getElementById('ml-vaccine-sel');
  document.getElementById('ml-vaccine-custom').style.display = sel.value === '__custom__' ? '' : 'none';
}

// ─── 부검사진 첨부 ──────────────────────────────────────────────────────
// modal-medlog는 두 진입점(openMedicationLogModal / openConsultLogModal)이 공유하므로
// 이 상태도 두 흐름이 함께 쓴다. 매번 모달을 열 때 반드시 resetMlPhotoState()로 비워야
// 이전에 열었던 다른 레코드의 사진이 새 모달에 남아있는 사고를 막을 수 있다.
//   existing: 이미 Storage에 저장된 사진. { path, removed, url(서명 URL, 비동기로 채움) }
//   newFiles: 이번에 새로 고른 파일(아직 업로드 안 됨). { file, previewUrl(로컬 blob URL) }
let mlPhotoState = { existing: [], newFiles: [] };

function resetMlPhotoState() {
  // 아직 업로드 안 한 로컬 미리보기 URL은 메모리 누수 방지를 위해 해제한다.
  mlPhotoState.newFiles.forEach(f => URL.revokeObjectURL(f.previewUrl));
  mlPhotoState = { existing: [], newFiles: [] };
}

function mlPhotoThumbHtml(innerHtml, onRemove) {
  return `<div style="position:relative;width:88px;height:88px">
    ${innerHtml}
    <button type="button" onclick="${onRemove}" title="삭제"
      style="position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:50%;border:none;background:var(--red);color:#fff;font-size:12px;line-height:20px;padding:0;cursor:pointer">✕</button>
  </div>`;
}

function renderMlPhotoGrid() {
  const grid = document.getElementById('ml-photo-grid');
  if (!grid) return;
  const existingHtml = mlPhotoState.existing.filter(p => !p.removed).map(p => {
    const img = p.url
      ? `<img src="${p.url}" style="width:88px;height:88px;object-fit:cover;border-radius:6px;border:1px solid var(--border)">`
      : `<div style="width:88px;height:88px;border-radius:6px;border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-size:11px;color:var(--text-secondary);text-align:center">불러오는 중...</div>`;
    return mlPhotoThumbHtml(img, `removeMlExistingPhoto('${p.path}')`);
  }).join('');
  const newHtml = mlPhotoState.newFiles.map((f, i) => {
    const img = `<img src="${f.previewUrl}" style="width:88px;height:88px;object-fit:cover;border-radius:6px;border:1px solid var(--border)">`;
    return mlPhotoThumbHtml(img, `removeMlNewPhoto(${i})`);
  }).join('');
  grid.innerHTML = existingHtml + newHtml;
}

// 파일 선택 즉시(업로드 전) 로컬 미리보기만 보여준다. 실제 업로드는 저장 시점에 한다.
function onMlPhotoInputChange(input) {
  Array.from(input.files || []).forEach(file => {
    mlPhotoState.newFiles.push({ file, previewUrl: URL.createObjectURL(file) });
  });
  input.value = ''; // 같은 파일을 다시 골라도 change가 또 발생하도록 초기화
  renderMlPhotoGrid();
}
function removeMlNewPhoto(index) {
  const removed = mlPhotoState.newFiles.splice(index, 1)[0];
  if (removed) URL.revokeObjectURL(removed.previewUrl);
  renderMlPhotoGrid();
}
// 기존(저장된) 사진은 바로 지우지 않고 "제거 표시"만 한다. 실제 Storage 삭제는
// 저장(saveMedicationLog) 성공 후에 한다 — 취소를 누르면 아무 일도 없어야 하므로.
function removeMlExistingPhoto(path) {
  const item = mlPhotoState.existing.find(p => p.path === path);
  if (item) item.removed = true;
  renderMlPhotoGrid();
}

// dashboard.js의 fetchDashboardWeather()와 같은 패턴: 모달은 먼저 동기로 열고,
// 서명 URL은 비동기로 받아온 뒤 사진 영역만 다시 그린다(모달을 여는 함수를 막지 않는다).
async function loadMlExistingPhotoUrls() {
  const targets = mlPhotoState.existing.filter(p => !p.url);
  if (!targets.length) return;
  await Promise.all(targets.map(async p => {
    try {
      const { data, error } = await sb.storage.from('necropsy-photos').createSignedUrl(p.path, 3600);
      if (!error && data) p.url = data.signedUrl;
    } catch (e) { /* 사진 한 장 실패는 무시 — 해당 칸만 "불러오는 중" 상태로 남는다 */ }
  }));
  renderMlPhotoGrid();
}

// Storage 경로에 안전하지 않은 문자(공백/한글/특수문자 등)가 있으면 업로드가 실패할 수
// 있어 파일명에서 영문/숫자/점/하이픈/언더스코어 외 문자는 전부 치환한다.
function sanitizeFileNameForStorage(name) {
  return (name || 'photo').replace(/[^A-Za-z0-9._-]/g, '_');
}

// ─── 질병 칸: 예전에 적은 질병을 칩으로 보여 주고 눌러서 고르게 한다 ─────────────────
// 진료기록·실제 투약 기록에 적었던 질병을 많이 쓴 순(같으면 최근에 쓴 순)으로 모은다.
// 칸이 비어 있으면 자주 쓴 것 8개, 글자를 치면 그 글자가 들어간 것만 보여 준다
// (띄어쓰기 무시, 초성 "ㄷㅈ" → 대장균증도 됨 — app.js의 farmSearchMatch).
// 칩은 늘 보이게 둔다 — 포커스가 있을 때만 띄우면 휴대폰에서 칩을 누르는 순간 칸이 포커스를 잃어 사라진다.
function mlDiseaseHistory() {
  const stat = new Map();
  load('medicationLogs').forEach(l => {
    const d = (l.disease || '').trim();
    if (!d) return;
    const s = stat.get(d) || { n: 0, last: '' };
    s.n++;
    if ((l.logDate || '') > s.last) s.last = l.logDate || '';
    stat.set(d, s);
  });
  return [...stat].sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last)).map(([d]) => d);
}
function renderMlDiseaseChips() {
  const box = document.getElementById('ml-disease-chips');
  if (!box) return;
  const typed = document.getElementById('ml-disease').value.trim();
  const all = mlDiseaseHistory();
  const note = t => `<div class="text-muted" style="font-size:11.5px;margin-top:5px">${t}</div>`;
  if (!all.length) { box.innerHTML = note('질병을 적어 저장하면 다음부터 여기에서 골라 쓸 수 있습니다'); return; }
  const list = typed ? all.filter(d => farmSearchMatch(d, typed)).slice(0, 12) : all.slice(0, 8);
  if (!list.length) { box.innerHTML = note('예전에 적은 질병 중 맞는 것이 없습니다 — 적은 그대로 저장됩니다'); return; }
  box.innerHTML = note(typed ? '맞는 질병 — 눌러서 고르기' : '예전에 적은 질병 — 눌러서 고르기 (초성 ㄷㅈ으로도 찾아요)') +
    `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:4px">${list.map(d => {
      const on = d === typed;
      return `<button type="button" data-v="${mlViewEsc(d)}" onclick="pickMlDisease(this.dataset.v)" style="border:1px solid ${on ? 'var(--accent)' : 'var(--border)'};background:${on ? 'var(--accent)' : 'var(--accent-light)'};color:${on ? '#fff' : 'var(--accent-dark)'};border-radius:14px;padding:5px 11px;font-size:12.5px;font-weight:600;font-family:inherit;cursor:pointer">${mlViewEsc(d)}</button>`;
    }).join('')}</div>`;
}
function pickMlDisease(v) {
  document.getElementById('ml-disease').value = v;
  renderMlDiseaseChips();
}

// batchId + programDay(해당 일령의 계획)를 프리필해 "실제 투약 기록" 모달을 연다.
// (입추 상세의 일자별 계획표에서 특정 일령의 "실제 투약 기록" 버튼으로 진입)
// 이 흐름은 항상 새로 생성만 한다(편집 없음). modal-medlog는 진료기록 편집과 모달을
// 공유하므로, 직전에 진료기록 편집을 열었다가 취소하고 여기로 넘어와도 그 편집 상태
// (editingId, 사진 미리보기)가 남지 않도록 매번 초기화한다.
function openMedicationLogModal(batchId, programDay) {
  editingId.medicationLog = null;
  resetMlPhotoState();

  const b = load('batches').find(x => x.id === batchId);
  const prog = b?.programId ? load('programs').find(p => p.id === b.programId) : null;
  const planDay = prog ? prog.days.find(d => d.day === programDay) : null;
  const firstDrug = planDay?.drugs?.[0] || null;
  const vaccine = planDay?.vaccine || null;

  document.getElementById('modal-medlog-title').textContent = '실제 투약 기록';
  document.getElementById('ml-farm-batch-row').style.display = 'none';
  document.getElementById('ml-batch-id').value = batchId;
  document.getElementById('ml-program-day').value = programDay || '';
  document.getElementById('ml-log-date').value = new Date().toISOString().slice(0,10);
  document.getElementById('ml-disease').value = '';
  renderMlDiseaseChips();

  document.getElementById('ml-drug-sel').innerHTML = getDrugOptions(firstDrug?.drugId || '');
  document.getElementById('ml-drug-custom').style.display = (firstDrug && !firstDrug.drugId) ? '' : 'none';
  document.getElementById('ml-drug-custom-input').value = (firstDrug && !firstDrug.drugId) ? firstDrug.name : '';

  document.getElementById('ml-vaccine-sel').innerHTML = getVaccineOptions(vaccine?.vaccineId || '');
  document.getElementById('ml-vaccine-custom').style.display = (vaccine && !vaccine.vaccineId) ? '' : 'none';
  document.getElementById('ml-vaccine-custom-input').value = (vaccine && !vaccine.vaccineId) ? vaccine.name : '';

  document.getElementById('ml-dose-note').value = '';
  mlAutoDose = '';
  fillMlDoseFromDrug();
  document.getElementById('ml-note').value = '';
  document.getElementById('ml-plan-summary').textContent = planDay
    ? `📋 계획: ${[dayDrugLabel(planDay), dayVaccineLabel(planDay), dayTestLabel(planDay)].filter(Boolean).join(' / ') || '(계획 없음)'}`
    : '📋 이 일령에 대한 계획이 없습니다. 직접 입력하세요.';
  document.getElementById('ml-photo-input').value = '';
  renderMlPhotoGrid();
  openModal('modal-medlog');
}

// 진료기록의 농장·입추. 입추를 고른 기록은 입추의 농장, 입추 없이 농장만 고른 기록은 farmId의 농장.
function mlLogBatchFarm(l) {
  const b = l.batchId ? load('batches').find(x => x.id === l.batchId) : null;
  const farmId = b?.farmId || l.farmId || null;
  return { b, farm: farmId ? load('farms').find(f => f.id === farmId) : null, farmId };
}

// 투약상담 및 처방 목록 페이지의 "+ 진료기록 추가"/"편집" 버튼 — 특정 배치/일령에
// 묶이지 않으므로 농장→입추를 직접 선택하게 한다. id가 없으면 새로 만들기, 있으면
// 그 진료기록을 불러와 채워넣는 편집 모드로 연다.
function openConsultLogModal(id) {
  editingId.medicationLog = id || null;
  resetMlPhotoState();

  document.getElementById('ml-farm-batch-row').style.display = '';
  document.getElementById('ml-batch-id').value = '';
  document.getElementById('ml-plan-summary').textContent = '';
  document.getElementById('ml-farm-sel').innerHTML = '<option value="">농장 선택</option>' + farmsByOwner().map(f => `<option value="${f.id}">${f.name} (${f.owner})</option>`).join('');

  if (id) {
    const log = load('medicationLogs').find(l => l.id === id);
    if (!log) { alert('진료기록을 찾을 수 없습니다.'); editingId.medicationLog = null; return; }
    const { farmId: logFarmId } = mlLogBatchFarm(log);

    document.getElementById('modal-medlog-title').textContent = '진료기록 편집';
    document.getElementById('ml-program-day').value = log.programDay || '';
    document.getElementById('ml-log-date').value = log.logDate || '';
    document.getElementById('ml-disease').value = log.disease || '';
    renderMlDiseaseChips();

    document.getElementById('ml-farm-sel').value = logFarmId || '';
    onConsultFarmSelChange();
    document.getElementById('ml-batch-sel').value = log.batchId || '';

    document.getElementById('ml-drug-sel').innerHTML = getDrugOptions(log.drugId || '');
    document.getElementById('ml-drug-custom').style.display = (log.drugName && !log.drugId) ? '' : 'none';
    document.getElementById('ml-drug-custom-input').value = (log.drugName && !log.drugId) ? log.drugName : '';

    document.getElementById('ml-vaccine-sel').innerHTML = getVaccineOptions(log.vaccineId || '');
    document.getElementById('ml-vaccine-custom').style.display = (log.vaccineName && !log.vaccineId) ? '' : 'none';
    document.getElementById('ml-vaccine-custom-input').value = (log.vaccineName && !log.vaccineId) ? log.vaccineName : '';

    document.getElementById('ml-dose-note').value = log.doseNote || '';
    mlAutoDose = '';
    document.getElementById('ml-note').value = log.note || '';

    mlPhotoState.existing = (log.necropsyPhotos || []).map(path => ({ path, removed: false, url: null }));
  } else {
    document.getElementById('modal-medlog-title').textContent = '진료기록 추가';
    document.getElementById('ml-batch-sel').innerHTML = '<option value="">입추 선택</option>';
    document.getElementById('ml-program-day').value = '';
    document.getElementById('ml-log-date').value = new Date().toISOString().slice(0,10);
    document.getElementById('ml-disease').value = '';
  renderMlDiseaseChips();

    document.getElementById('ml-drug-sel').innerHTML = getDrugOptions('');
    document.getElementById('ml-drug-custom').style.display = 'none';
    document.getElementById('ml-drug-custom-input').value = '';
    document.getElementById('ml-vaccine-sel').innerHTML = getVaccineOptions('');
    document.getElementById('ml-vaccine-custom').style.display = 'none';
    document.getElementById('ml-vaccine-custom-input').value = '';
    document.getElementById('ml-dose-note').value = '';
    mlAutoDose = '';
    document.getElementById('ml-note').value = '';
  }

  document.getElementById('ml-photo-input').value = '';
  renderMlPhotoGrid();
  openModal('modal-medlog');
  if (mlPhotoState.existing.length) loadMlExistingPhotoUrls();
  updateMlDayAgeInfo();
}

// 상담 일자 기준으로 그 입추의 일령을 계산한다. computeDayAge()는 항상 "오늘"을 기준으로
// 계산하지만, 상담일자는 과거 날짜를 골라 기록할 수도 있으므로 "선택한 날짜" 기준으로
// 따로 계산해야 한다.
function dayAgeOnDate(placementDate, dateStr) {
  if (!placementDate || !dateStr) return null;
  const [py, pm, pd] = placementDate.split('-').map(Number);
  const [dy, dm, dd] = dateStr.split('-').map(Number);
  return Math.floor((Date.UTC(dy, dm - 1, dd) - Date.UTC(py, pm - 1, pd)) / 86400000) + 1;
}
// 농장→입추→상담일자를 고를 때마다(순서 무관) 해당 일령을 자동으로 보여준다.
function updateMlDayAgeInfo() {
  const info = document.getElementById('ml-day-age-info');
  if (!info) return;
  const batchId = document.getElementById('ml-batch-sel')?.value;
  const dateStr = document.getElementById('ml-log-date')?.value;
  const batch = batchId ? load('batches').find(b => b.id === batchId) : null;
  if (!batch) {
    info.textContent = document.getElementById('ml-farm-sel')?.value ? '입추를 고르지 않으면 일령 없이 농장 기준으로 저장됩니다' : '';
    return;
  }
  if (!dateStr) { info.textContent = ''; return; }
  const age = dayAgeOnDate(batch.placementDate, dateStr);
  info.textContent = age == null ? '' : age < 1 ? '입추 예정일 이전입니다' : `🐣 해당 일령: ${age}일령`;
}

function onConsultFarmSelChange() {
  const farmId = document.getElementById('ml-farm-sel').value;
  const batches = load('batches').filter(b => b.farmId === farmId);
  const sel = document.getElementById('ml-batch-sel');
  sel.innerHTML = '<option value="">입추 선택</option>' + batches.map(b => {
    const displayStatus = computeBatchDisplayStatus(b);
    const suffix = b.status === 'completed' ? ' (완료)' : (displayStatus.label === '출하완료' ? ' (출하완료)' : '');
    return `<option value="${b.id}">${b.house ? b.house+' · ' : ''}${b.placementDate}${suffix}</option>`;
  }).join('');
  updateMlDayAgeInfo();
}

async function saveMedicationLog() {
  const standalone = document.getElementById('ml-farm-batch-row').style.display !== 'none';
  const batchId = standalone ? document.getElementById('ml-batch-sel').value : document.getElementById('ml-batch-id').value;
  // 진료기록(standalone)은 입추를 고르지 않아도 농장만 있으면 저장한다.
  const farmSelId = standalone ? document.getElementById('ml-farm-sel').value : '';
  const programDay = document.getElementById('ml-program-day').value;
  const logDate = document.getElementById('ml-log-date').value;
  if (standalone ? (!farmSelId || !logDate) : (!batchId || !logDate)) { alert(standalone ? '농장과 상담 일자는 필수입니다.' : '날짜는 필수입니다.'); return; }

  // 구글 드라이브 인증 요청은 이 클릭 이벤트 핸들러 안에서 가능한 한 일찍(아직 아무
  // await도 거치지 않은 지금) 시작해야 한다. 아래 Supabase 업로드 등 여러 await를 거친
  // 뒤에 요청하면 브라우저가 "사용자 동작과 무관한 요청"으로 보고 동의 팝업을 조용히
  // 차단한다 — 오류도 없이 그냥 드라이브에 아무것도 안 올라가는 상태가 된다.
  // 여기서는 시작만 해두고(모달을 막지 않음), 실제 업로드 시점에 이 promise를 기다린다.
  let driveTokenPromise = null;
  if (googleDriveEnabled() && mlPhotoState.newFiles.length) {
    driveTokenPromise = getGDriveAccessToken().catch(e => {
      console.warn('구글 드라이브 인증 실패(부검사진은 Supabase에는 정상 저장됨):', e);
      return null;
    });
  }

  const dsel = document.getElementById('ml-drug-sel');
  let drugId = null, drugName = '';
  if (dsel.value === '__custom__') drugName = document.getElementById('ml-drug-custom-input').value.trim();
  else if (dsel.value) { drugId = dsel.value; drugName = dsel.options[dsel.selectedIndex].dataset.name || ''; }

  const vsel = document.getElementById('ml-vaccine-sel');
  let vaccineId = null, vaccineName = '';
  if (vsel.value === '__custom__') vaccineName = document.getElementById('ml-vaccine-custom-input').value.trim();
  else if (vsel.value) { vaccineId = vsel.value; vaccineName = vsel.options[vsel.selectedIndex].dataset.name || ''; }

  const disease = document.getElementById('ml-disease').value.trim();
  const note = document.getElementById('ml-note').value.trim();
  if (!drugName && !vaccineName && !disease && !note) { alert('질병, 내용, 약품, 백신 중 최소 하나는 입력해야 합니다.'); return; }

  // 새로 선택된 사진을 먼저 업로드한다. 하나라도 실패하면 저장 자체를 중단해서
  // "사진 일부만 저장되고 로그는 저장 안 됨" 같은 어중간한 상태를 피한다.
  const uploadedPaths = [];
  for (let i = 0; i < mlPhotoState.newFiles.length; i++) {
    const file = mlPhotoState.newFiles[i].file;
    const path = `${batchId || 'farm-' + farmSelId}/${Date.now()}_${i}_${sanitizeFileNameForStorage(file.name)}`;
    const { error } = await sb.storage.from('necropsy-photos').upload(path, file);
    if (error) { alert('부검사진 업로드 실패: ' + error.message); return; }
    uploadedPaths.push(path);
  }
  const keptExistingPaths = mlPhotoState.existing.filter(p => !p.removed).map(p => p.path);
  const removedExistingPaths = mlPhotoState.existing.filter(p => p.removed).map(p => p.path);

  const data = {
    batchId: batchId || null, farmId: batchId ? null : farmSelId, logDate, programDay: programDay ? Number(programDay) : null,
    drugId, drugName: drugName || null, vaccineId, vaccineName: vaccineName || null,
    doseNote: document.getElementById('ml-dose-note').value.trim(),
    disease: disease || null, note,
    administeredByEmail: await currentUserEmail(),
    necropsyPhotos: [...keptExistingPaths, ...uploadedPaths],
  };
  try {
    if (editingId.medicationLog) await updateRow('medicationLogs', editingId.medicationLog, data);
    else await insertRow('medicationLogs', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }

  // 제거 표시된 기존 사진은 로그 저장이 성공한 뒤에 실제로 지운다(저장 실패 시 남겨둬야
  // 사용자가 다시 시도할 때 사진이 사라져 있지 않다).
  if (removedExistingPaths.length) {
    try { await sb.storage.from('necropsy-photos').remove(removedExistingPaths); }
    catch (e) { /* Storage 정리 실패는 로그 저장 자체를 막지 않는다 */ }
  }

  // 새로 첨부한 사진은 구글 드라이브(농장명 폴더)에도 한 부 더 남긴다(js/googleDrive.js).
  // 원본은 이미 Supabase Storage에 저장됐으니, 여기서 실패해도 조용히 넘어간다.
  if (mlPhotoState.newFiles.length) {
    const { farm } = mlLogBatchFarm({ batchId, farmId: farmSelId });
    backupPhotosToGoogleDrive(mlPhotoState.newFiles.map(f => f.file), farm?.name, logDate, driveTokenPromise);
  }

  editingId.medicationLog = null;
  closeModal('modal-medlog');
  if (document.getElementById('page-batch-detail')?.classList.contains('active')) renderBatchDetail();
  if (document.getElementById('page-medconsult')?.classList.contains('active')) renderConsultLogPage();
}

// 계획된 날인데 판단해서 투약하지 않은 경우를 기록으로 남긴다.
// "아직 기록 안 함(미기록)"과 "안 하기로 하고 넘어감(미투약)"은 다른 상태이므로,
// 빈칸으로 두지 않고 명시적으로 저장해야 나중에 왜 건너뛰었는지 알 수 있다.
async function recordNotAdministered(batchId, programDay) {
  const reason = prompt(`${programDay}일령 계획을 투약하지 않은 사유를 적어주세요.\n(비워두면 "미투약"으로만 기록됩니다)`);
  if (reason === null) return; // 취소
  const data = {
    batchId, logDate: new Date().toISOString().slice(0, 10),
    programDay: Number(programDay),
    drugId: null, drugName: null, vaccineId: null, vaccineName: null,
    doseNote: null, disease: null,
    // note는 비워둘 수 없다 — medication_logs_has_content 제약이 약품/백신/질병/메모 중
    // 하나는 있어야 통과시키는데, 미투약 기록은 앞의 셋이 모두 비기 때문이다.
    note: reason.trim() || '미투약',
    administered: false,
    administeredByEmail: await currentUserEmail(),
    necropsyPhotos: [],
  };
  try { await insertRow('medicationLogs', data); }
  catch (e) { alert('미투약 기록 저장 실패: ' + e.message); return; }
  if (document.getElementById('page-batch-detail')?.classList.contains('active')) renderBatchDetail();
  if (document.getElementById('page-schedule')?.classList.contains('active')) renderScheduleView();
}

async function deleteMedicationLog(id) {
  if (!confirm('이 진료기록을 삭제하시겠습니까?')) return;
  const log = load('medicationLogs').find(l => l.id === id);
  try { await deleteRow('medicationLogs', id); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  // 레코드가 지워진 뒤 남은 부검사진 파일(고아 파일)이 Storage에 쌓이지 않도록 함께 지운다.
  if (log?.necropsyPhotos?.length) {
    try { await sb.storage.from('necropsy-photos').remove(log.necropsyPhotos); }
    catch (e) { /* Storage 정리 실패는 레코드 삭제 자체를 막지 않는다 */ }
  }
  if (document.getElementById('page-batch-detail')?.classList.contains('active')) renderBatchDetail();
  if (document.getElementById('page-medconsult')?.classList.contains('active')) renderConsultLogPage();
}

// ─── 투약상담 및 처방 목록 페이지 (필터: 농장/입추) ────────────────────────
function populateConsultFilters() {
  const farmSel = document.getElementById('mc-farm-filter');
  const cur = farmSel.value;
  farmSel.innerHTML = '<option value="">전체 농장</option>' + farmsByOwner().map(f => `<option value="${f.id}"${f.id===cur?' selected':''}>${f.name} (${f.owner})</option>`).join('');
  renderConsultFilterBatches();
  renderConsultLogPage();
}
function renderConsultFilterBatches() {
  const farmId = document.getElementById('mc-farm-filter').value || '';
  const batches = load('batches').filter(b => !farmId || b.farmId === farmId);
  const farms = load('farms');
  const sel = document.getElementById('mc-batch-filter');
  sel.innerHTML = '<option value="">전체 입추</option>' + batches.map(b => {
    const farm = farms.find(f => f.id === b.farmId);
    return `<option value="${b.id}">${farm?.name||''} · ${b.house?b.house+' · ':''}${b.placementDate}</option>`;
  }).join('');
}
function onConsultFarmFilterChange() {
  renderConsultFilterBatches();
  renderConsultLogPage();
}
// medication_logs 한 테이블에 두 종류가 함께 쌓인다:
//  - 진료기록: 이 화면의 "+ 진료기록 추가"로 만든 것. 특정 계획일에 묶이지 않아 programDay가 없다.
//  - 실제 투약 기록: 입추 상세의 일자별 계획표에서 "실제 투약 기록" 버튼으로 만든 것.
//    항상 그 계획일(programDay)을 달고 저장된다.
// 이 목록은 진료기록만 보여준다(계획 실적은 입추 상세의 일자별 표에서 확인).
function isConsultLog(l) {
  return l.programDay == null;
}

// 행을 누르면 상세 보기 창이 열리고, 거기서 편집·삭제한다(버튼이 표 우측 끝에 있으면
// 칸이 많아 스크롤해야 눌리기 때문에 행 클릭 -> 상세 창 방식으로 바꿨다).
let mcViewedLogId = null;

function renderConsultLogPage() {
  const farmId = document.getElementById('mc-farm-filter')?.value || '';
  const batchId = document.getElementById('mc-batch-filter')?.value || '';
  let logs = load('medicationLogs').filter(isConsultLog);
  if (batchId) {
    logs = logs.filter(l => l.batchId === batchId);
  } else if (farmId) {
    logs = logs.filter(l => mlLogBatchFarm(l).farmId === farmId);
  }
  // 최근 상담일이 위로 오게 한다. 저장소는 등록 순(오래된 것 먼저)이라 먼저 뒤집은 뒤
  // 안정 정렬하면 같은 날짜 안에서도 나중에 등록한 것이 위로 온다.
  logs = logs.reverse().sort((a, b) => (b.logDate || '').localeCompare(a.logDate || ''));
  // 검색칸: 농장명·농장주·질병·내용·투약내용(초성 ㅎㅂ·섞어 쓴 행ㅂ 가능 — app.js의 searchMatchAny).
  const q = (document.getElementById('mc-search')?.value || '').trim();
  const hadAny = logs.length;
  if (q) logs = logs.filter(l => {
    const { farm } = mlLogBatchFarm(l);
    return searchMatchAny([farm?.name, farm?.owner, l.disease, l.note, l.drugName, l.vaccineName, l.doseNote], q);
  });

  const tbody = document.getElementById('medconsult-tbody');
  const empty = document.getElementById('medconsult-empty');
  const msg = document.getElementById('medconsult-empty-msg');
  if (msg) msg.textContent = q && hadAny ? '검색어에 맞는 진료기록이 없습니다.' : '기록된 진료기록이 없습니다.';
  if (!logs.length) { tbody.innerHTML=''; empty.style.display=''; return; }
  empty.style.display='none';
  tbody.innerHTML = logs.map(l => {
    const { b, farm } = mlLogBatchFarm(l);
    const medParts = [l.drugName, l.vaccineName, l.doseNote].filter(Boolean);
    const photoCount = l.necropsyPhotos?.length || 0;
    // 진료기록은 특정 계획일에 묶이지 않아 일령이 저장돼 있지 않다.
    // 입추일과 상담일자로 그날의 일령을 계산해 채운다(둘 중 하나라도 없으면 '-').
    const age = b?.placementDate ? dayAgeOnDate(b.placementDate, l.logDate) : null;
    const ageLabel = age == null ? '-' : age < 1 ? '입추 전' : `${age}일령`;
    return `<tr onclick="viewConsultLog('${l.id}')" style="cursor:pointer">
      <td>${l.logDate}</td>
      <td>${farm?.name || '-'}</td>
      <td style="color:var(--text-secondary)">${b ? (b.house || '-') : '입추 미지정'}</td>
      <td>${ageLabel}</td>
      <td>${l.disease||'-'}</td>
      <td style="color:var(--text-secondary)">${l.note||'-'}</td>
      <td>${medParts.length ? medParts.join(' / ') : '-'}</td>
      <td>${photoCount ? `📷 ${photoCount}장` : '-'}</td>
    </tr>`;
  }).join('');
}

function mlViewField(label, valueHtml) {
  return `<div style="display:flex;gap:12px;padding:8px 0;border-bottom:1px solid var(--border)">
    <div style="flex:0 0 90px;color:var(--text-secondary);font-size:13px">${label}</div>
    <div style="flex:1;white-space:pre-wrap;word-break:break-word">${valueHtml || '-'}</div>
  </div>`;
}

const mlViewEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function viewConsultLog(id) {
  const l = load('medicationLogs').find(x => x.id === id);
  if (!l) { alert('진료기록을 찾을 수 없습니다.'); return; }
  mcViewedLogId = id;
  const { b, farm } = mlLogBatchFarm(l);
  const age = b?.placementDate ? dayAgeOnDate(b.placementDate, l.logDate) : null;
  const ageLabel = age == null ? '' : age < 1 ? '입추 전' : `${age}일령`;
  const meds = [l.drugName, l.vaccineName].filter(Boolean).map(mlViewEsc).join(' / ');
  const photos = l.necropsyPhotos || [];
  const ph = '<div class="text-muted" style="width:120px;height:120px;display:flex;align-items:center;justify-content:center;border:1px solid var(--border);border-radius:6px;font-size:12px">불러오는 중...</div>';
  document.getElementById('consult-view-body').innerHTML =
    mlViewField('상담일자', mlViewEsc(l.logDate)) +
    mlViewField('농장', mlViewEsc(farm ? `${farm.name} (${farm.owner})` : '')) +
    mlViewField('입추(동)', b ? mlViewEsc([b.house, b.placementDate ? `입추 ${b.placementDate}` : '', ageLabel].filter(Boolean).join(' · ')) : '<span class="text-muted">입추 미지정(농장 기준 기록)</span>') +
    mlViewField('질병', mlViewEsc(l.disease)) +
    mlViewField('투약/백신', meds) +
    mlViewField('투여량/메모', mlViewEsc(l.doseNote)) +
    mlViewField('내용', mlViewEsc(l.note)) +
    mlViewField('부검사진', photos.length ? `<div id="consult-view-photos" style="display:flex;flex-wrap:wrap;gap:8px">${photos.map(() => ph).join('')}</div>` : '');
  openModal('modal-consult-view');
  if (photos.length) loadConsultViewPhotos(id, photos);
}

// 서명 URL은 만료되므로 저장하지 않고 열 때마다 새로 받는다(편집 창과 같은 방식).
async function loadConsultViewPhotos(id, paths) {
  const urls = await Promise.all(paths.map(async path => {
    try {
      const { data, error } = await sb.storage.from('necropsy-photos').createSignedUrl(path, 3600);
      return !error && data ? data.signedUrl : null;
    } catch (e) { return null; }
  }));
  const box = document.getElementById('consult-view-photos');
  if (!box || mcViewedLogId !== id) return; // 그사이 창을 닫았거나 다른 기록을 연 경우
  box.innerHTML = urls.map(u => u
    ? `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" style="width:120px;height:120px;object-fit:cover;border-radius:6px;border:1px solid var(--border)"></a>`
    : '<div class="text-muted" style="width:120px;height:120px;display:flex;align-items:center;justify-content:center;border:1px solid var(--border);border-radius:6px;font-size:12px">불러오기 실패</div>').join('');
}

function editViewedConsultLog() {
  if (!mcViewedLogId) return;
  const id = mcViewedLogId;
  closeModal('modal-consult-view');
  openConsultLogModal(id);
}

async function deleteViewedConsultLog() {
  if (!mcViewedLogId) return;
  const id = mcViewedLogId;
  await deleteMedicationLog(id); // 확인창은 안에서 띄우고, 취소하면 아무 일도 하지 않는다
  if (!load('medicationLogs').some(l => l.id === id)) { mcViewedLogId = null; closeModal('modal-consult-view'); }
}
