// ─── 공수의 보고서 ───────────────────────────────────────────────────────────
// 원본: 매달 만들던 "OOOO_공수의보고서.xlsx" 워크북(입력대장 시트에 하루 한 줄씩
// 방문 기록을 적으면 여비청구서/활동수당청구서/근무상황보고서/예찰내역/예찰일지/
// 출장일지가 전부 그 시트를 참조해 자동으로 채워지던 구조)를 이 앱으로 옮긴 것.
//
// 엑셀 "입력대장" 시트가 하던 일을 vet_report_entries 테이블 + 이 화면(메뉴 이름도 "입력대장")이
// 대신한다. 원본은 "기간 시작일 + 비고란의 1~30 일련번호"로 날짜를 계산했는데,
// 그 방식은 일련번호가 하나라도 밀리면 그 아래 날짜가 전부 틀어진다. 여기서는
// 방문일을 날짜로 직접 받아 그 문제 자체가 없다. 나머지 5개 화면은 모두 이
// 테이블을 "선택한 년월" 기준으로 걸러 읽기만 하는 보고서/인쇄 화면이다.
//
// 청구서에 들어가는 공수의 개인정보(주민등록번호·계좌번호 포함)는 vet_office_info
// 표(로그인한 사용자만 읽는 단일 행)에서 가져온다. 처방전의 RX_CLINIC처럼 js
// 소스에 두면 이 저장소가 퍼블릭이라 그대로 공개 배포되기 때문이다.

function vetOfficeInfo() { return load('vetOfficeInfo')[0] || {}; }
function vetDefaultYm() { return new Date().toISOString().slice(0, 7); }
function vetMonthLabel(ym) {
  const [y, m] = (ym || '').split('-');
  return y && m ? `${y}년 ${Number(m)}월` : '';
}
// 입력대장 기록에 들어 있는 농장명·농장주·주소·축종·사육두수는 저장(엑셀 업로드) 때 복사해 둔 값이다.
// 그래서 나중에 농장 등록/관리에서 농장을 고쳐도 기록마다 다시 저장하기 전에는 보고서에 옛 값이 찍혔다.
// 화면·인쇄는 vetEntryView()로 "지금의 농장 등록 정보"를 덧씌워 읽는다:
//  · farmId가 있으면 그 농장, 없으면(엑셀 업로드 때 농장을 못 찾은 기록) 농장주(+주소)로 한 곳만 맞을 때 그 농장.
//  · 농장 쪽 값이 비어 있으면 기록에 남은 값을 그대로 쓴다. 맞는 농장이 없으면 기록 그대로.
// 농장을 저장하면 vetSyncEntriesForFarm()이 DB의 복사본도 같은 값으로 맞춰 둔다(백업·다른 화면도 같은 값을 보도록).
const vetNormKey = v => String(v ?? '').replace(/\s+/g, '');
function vetFarmsByOwner(owner, address, farms = load('farms')) {
  if (!vetNormKey(owner)) return [];
  let owned = farms.filter(f => vetNormKey(f.owner) === vetNormKey(owner));
  if (owned.length > 1 && vetNormKey(address)) {
    const byAddr = owned.filter(f => vetNormKey(f.address) === vetNormKey(address));
    if (byAddr.length) owned = byAddr;
  }
  return owned;
}
function vetFarmForEntry(e, farms = load('farms')) {
  if (e.farmId) { const f = farms.find(x => x.id === e.farmId); if (f) return f; }
  const owned = vetFarmsByOwner(e.owner, e.address, farms);
  return owned.length === 1 ? owned[0] : null;
}
function vetEntryView(e, farms = load('farms')) {
  const f = vetFarmForEntry(e, farms);
  if (!f) return e;
  const pick = (v, old) => (v != null && v !== '' ? v : old);
  return {
    ...e, farmId: f.id, farmName: pick(f.name, e.farmName), owner: pick(f.owner, e.owner),
    address: pick(f.address, e.address), species: pick(f.type, e.species), scale: pick(f.count, e.scale),
  };
}
async function vetSyncEntriesForFarm(farmId) {
  const farms = load('farms');
  const same = (a, b) => String(a ?? '') === String(b ?? '');
  const stale = load('vetReportEntries').map(e => [e, vetEntryView(e, farms)])
    .filter(([e, v]) => v.farmId === farmId &&
      ['farmId', 'farmName', 'owner', 'address', 'species', 'scale'].some(k => !same(e[k], v[k])));
  let failed = 0;
  for (const [e, v] of stale) {
    try { await updateRow('vetReportEntries', e.id, v); }
    catch (err) { failed++; console.warn('[farm-pro] 입력대장 농장정보 맞추기 실패(화면은 새 값으로 보임):', err); }
  }
  return { updated: stale.length - failed, failed };
}
function vetEntriesForYm(ym) {
  const farms = load('farms');
  return load('vetReportEntries')
    .filter(e => (e.visitDate || '').slice(0, 7) === ym)
    .map(e => vetEntryView(e, farms))
    .sort((a, b) => a.visitDate.localeCompare(b.visitDate));
}
// count = 방문 건수(농가수), days = 방문한 날짜 수(하루에 여러 농가를 가도 1일) — 여비·출장일수는 days로 센다.
function vetMonthStats(ym) {
  const list = vetEntriesForYm(ym);
  const days = new Set(list.map(e => e.visitDate)).size;
  return { list, count: list.length, days, scaleSum: list.reduce((s, e) => s + (Number(e.scale) || 0), 0) };
}

// 근무상황보고서의 예찰 농가수·비고(수수)용 — 입력대장의 그달 기록을 "농가 단위"로 묶어 센다.
// 같은 농가를 여러 번 방문해도 농가수 1, 사육두수도 한 번만 더한다(그 농가의 가장 최근 방문 기록의 두수).
// 농가 구분: 농장을 골라 넣은 기록은 farmId, 엑셀로 올려 farmId가 없는 기록은 농장명·농장주·주소로 묶는다.
// 기록에 사육두수가 비어 있으면 농장 등록/관리의 입추수수로 대신하고(fromFarm), 그것도 없으면 missing으로 센다.
function vetMonthFarmStats(ym) {
  const byFarm = new Map();
  vetEntriesForYm(ym).forEach(e => {   // 방문일 오름차순 → 나중 기록이 덮어써 최근 값이 남는다
    const key = e.farmId || `${e.farmName || ''}|${e.owner || ''}|${e.address || ''}`;
    const prev = byFarm.get(key);
    const scale = e.scale != null && e.scale !== '' ? Number(e.scale) : null;
    byFarm.set(key, { farmId: e.farmId, scale: scale != null ? scale : (prev ? prev.scale : null) });
  });
  const farms = load('farms');
  let scaleSum = 0, fromFarm = 0, missing = 0;
  byFarm.forEach(f => {
    if (f.scale != null && Number.isFinite(f.scale)) { scaleSum += f.scale; return; }
    const reg = f.farmId ? farms.find(x => x.id === f.farmId) : null;
    const n = reg ? Number(reg.count) : NaN;
    if (reg && reg.count != null && reg.count !== '' && Number.isFinite(n)) { scaleSum += n; fromFarm++; }
    else missing++;
  });
  return { farms: byFarm.size, scaleSum, fromFarm, missing };
}

// ─── ⚙ 사무실 정보(민감정보) ─────────────────────────────────────────────────
function openVetOfficeInfoModal() {
  const o = vetOfficeInfo();
  document.getElementById('voi-clinic-name').value = o.clinicName || '';
  document.getElementById('voi-vet-name').value = o.vetName || '';
  document.getElementById('voi-license-no').value = o.licenseNo || '';
  document.getElementById('voi-address').value = o.address || '';
  document.getElementById('voi-resident-no').value = o.residentNo || '';
  document.getElementById('voi-bank-name').value = o.bankName || '';
  document.getElementById('voi-bank-account').value = o.bankAccount || '';
  document.getElementById('voi-travel-fee').value = o.travelFeePerVisit ?? 20000;
  document.getElementById('voi-activity-allowance').value = VET_ACTIVITY_ALLOWANCE.toLocaleString(); // 고정 금액(읽기 전용)
  openModal('modal-vet-office-info');
}

async function saveVetOfficeInfo() {
  const val = id => document.getElementById(id).value.trim();
  const numVal = id => { const v = document.getElementById(id).value; return v === '' ? null : Number(v); };
  const data = {
    clinicName: val('voi-clinic-name'), vetName: val('voi-vet-name'), licenseNo: val('voi-license-no'),
    address: val('voi-address'), residentNo: val('voi-resident-no'),
    bankName: val('voi-bank-name'), bankAccount: val('voi-bank-account'),
    travelFeePerVisit: numVal('voi-travel-fee') ?? 20000,
    monthlyActivityAllowance: VET_ACTIVITY_ALLOWANCE,
  };
  try {
    if (vetOfficeInfo().id != null) await updateRow('vetOfficeInfo', true, data);
    else await insertRow('vetOfficeInfo', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  closeModal('modal-vet-office-info');
  alert('사무실 정보를 저장했습니다.');
}

// ─── 입력대장 (= 입력대장) — 방문 기록 등록/편집/삭제 ─────────────────
let vetEntrySelectedIds = new Set();

function toggleVetEntrySelectAll(checked) {
  const ids = vetEntriesForYm(document.getElementById('vetentry-month').value).map(e => e.id);
  vetEntrySelectedIds = checked ? new Set(ids) : new Set();
  renderVetEntries();
}
function toggleVetEntrySelect(id, checked) {
  if (checked) vetEntrySelectedIds.add(id); else vetEntrySelectedIds.delete(id);
  renderVetEntries();
}

function renderVetEntries() {
  const monthEl = document.getElementById('vetentry-month');
  if (!monthEl.value) monthEl.value = vetDefaultYm();
  const q = document.getElementById('vetentry-search')?.value || '';
  const list = vetEntriesForYm(monthEl.value).filter(e =>
    searchMatchAny([e.farmName, e.owner], q)
  );
  const liveIds = new Set(load('vetReportEntries').map(e => e.id));
  vetEntrySelectedIds.forEach(id => { if (!liveIds.has(id)) vetEntrySelectedIds.delete(id); });

  const editBtn = document.getElementById('vetentry-edit-btn');
  const deleteBtn = document.getElementById('vetentry-delete-btn');
  if (editBtn) editBtn.disabled = vetEntrySelectedIds.size !== 1;
  if (deleteBtn) deleteBtn.disabled = vetEntrySelectedIds.size === 0;

  const tbody = document.getElementById('vetentry-tbody');
  const empty = document.getElementById('vetentry-empty');
  const checkAll = document.getElementById('vetentry-check-all');
  if (!list.length) {
    tbody.innerHTML = ''; empty.style.display = '';
    if (checkAll) checkAll.checked = false;
    return;
  }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(e => vetEntrySelectedIds.has(e.id));
  // 줄을 누르면 바로 편집 화면을 연다(row-click = 손가락 커서). 체크박스 칸은 클릭이 줄로
  // 번지지 않게 막아서, 삭제할 건을 체크할 때 편집창이 열리지 않게 한다.
  tbody.innerHTML = list.map(e => `
    <tr class="row-click" onclick="openVetEntryModal('${e.id}')">
      <td style="text-align:center" onclick="event.stopPropagation()"><input type="checkbox" ${vetEntrySelectedIds.has(e.id) ? 'checked' : ''} onchange="toggleVetEntrySelect('${e.id}', this.checked)"></td>
      <td>${e.visitDate}</td>
      <td><strong>${e.owner || '-'}</strong></td>
      <td>${e.farmName || '(삭제된 농장)'}</td>
      <td>${e.address || '-'}</td>
      <td>${e.species || '-'}</td>
      <td>${e.scale != null ? Number(e.scale).toLocaleString() : '-'}</td>
      <td>${e.content || '-'}</td>
    </tr>`).join('');
}

function editSelectedVetEntry() {
  if (vetEntrySelectedIds.size !== 1) return;
  openVetEntryModal([...vetEntrySelectedIds][0]);
}

async function deleteSelectedVetEntries() {
  if (!vetEntrySelectedIds.size) return;
  if (!confirm(`선택한 방문 기록 ${vetEntrySelectedIds.size}건을 삭제하시겠습니까?`)) return;
  const photoPaths = load('vetReportEntries').filter(e => vetEntrySelectedIds.has(e.id)).flatMap(e => e.photos || []);
  try {
    for (const id of vetEntrySelectedIds) await deleteRow('vetReportEntries', id);
  } catch (e) { alert('삭제 실패: ' + e.message); return; }
  // 기록이 지워지면 거기 딸린 관련자료 사진도 저장소에서 치운다(실패해도 기록 삭제는 이미 끝났으므로 조용히 넘어간다).
  // 일괄 올리기로 여러 날이 같은 사진을 함께 쓰는 경우가 있어, 남은 기록이 아직 쓰는 파일은 지우지 않는다.
  const stillUsed = new Set(load('vetReportEntries').flatMap(e => e.photos || []));
  const orphan = [...new Set(photoPaths)].filter(p => !stillUsed.has(p));
  if (orphan.length) { try { await sb.storage.from(VY_BUCKET).remove(orphan); } catch (e) { /* 남은 파일은 무해 */ } }
  vetEntrySelectedIds.clear();
  renderVetEntries();
}

// 입력대장 서식의 "(자동)" 칸 — 주소·축종·사육두수는 농장 등록 정보에서 자동으로 채워지고 직접 고치지 않는다.
function populateVetEntryFarms(selectedId) {
  const sel = document.getElementById('vetentry-farm');
  sel.innerHTML = '<option value="">농장주 선택</option>' + farmsByOwner().map(f =>
    `<option value="${f.id}"${f.id === selectedId ? ' selected' : ''}>${f.owner || '-'} — ${f.name || ''}</option>`).join('');
}

function onVetEntryFarmChange() {
  const farm = load('farms').find(f => f.id === document.getElementById('vetentry-farm').value);
  document.getElementById('vetentry-address').value = farm?.address || '';
  document.getElementById('vetentry-species').value = farm?.type || '';
  document.getElementById('vetentry-scale').value = farm?.count ? Number(farm.count).toLocaleString() : '';
}

// 예찰내용: 자주 쓰는 세 가지 중에서 고르거나 "직접입력"으로 적는다.
const VET_CONTENT_PRESETS = ['질병예찰 - 정상', 'AI진단키트 검사 -음성', '정기검사 샘플링 및 시험소의뢰'];

function onVetContentSelChange() {
  const custom = document.getElementById('vetentry-content-sel').value === '__custom__';
  const input = document.getElementById('vetentry-content');
  input.style.display = custom ? '' : 'none';
  if (custom) input.focus();
}

function vetEntryContentValue() {
  const sel = document.getElementById('vetentry-content-sel').value;
  return sel === '__custom__' ? document.getElementById('vetentry-content').value.trim() : sel;
}

function openVetEntryModal(id) {
  editingId.vetReportEntry = id || null;
  const e = id ? load('vetReportEntries').find(x => x.id === id) : null;
  document.getElementById('modal-vet-entry-title').textContent = id ? '방문 기록 편집' : '방문 기록 추가';
  document.getElementById('vetentry-date').value = e?.visitDate || new Date().toISOString().slice(0, 10);
  populateVetEntryFarms(e ? (vetEntryView(e).farmId || '') : '');
  const content = e ? (e.content || '') : VET_CONTENT_PRESETS[0];
  const preset = VET_CONTENT_PRESETS.includes(content);
  document.getElementById('vetentry-content-sel').value = preset ? content : '__custom__';
  document.getElementById('vetentry-content').value = preset ? '' : content;
  onVetContentSelChange();
  onVetEntryFarmChange();
  openModal('modal-vet-entry');
}

async function saveVetEntry() {
  const visitDate = document.getElementById('vetentry-date').value;
  const farmId = document.getElementById('vetentry-farm').value;
  if (!visitDate || !farmId) { alert('방문일과 축주명(농장주)은 필수입니다.'); return; }
  const farm = load('farms').find(f => f.id === farmId);
  const data = {
    visitDate, farmId, farmName: farm.name, owner: farm.owner,
    address: farm.address, species: farm.type, scale: farm.count,
    content: vetEntryContentValue(),
    createdByEmail: await currentUserEmail(),
  };
  try {
    if (editingId.vetReportEntry) await updateRow('vetReportEntries', editingId.vetReportEntry, data);
    else await insertRow('vetReportEntries', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  editingId.vetReportEntry = null;
  closeModal('modal-vet-entry');
  renderVetEntries();
}

// ─── 입력대장: 입력대장 엑셀 업로드 ─────────────────────────────────
// 형식은 「공수의 예찰 입력 대장」 시트(번호·방문일(자동)·축주명(농장주)·주소(자동조회)·
// 축종(자동)·사육두수(자동)·예찰내용·비고(일련번호))와 같다. 열 이름으로 찾기 때문에 열 순서가
// 달라도 된다. (자동) 칸은 파일 값이 아니라 농장 등록 정보로 채운다 — 축주명으로 농장을 못 찾을
// 때만 파일에 적힌 값을 쓴다. 방문일이 비어 있으면 원본처럼 "기간 시작일 + 일련번호 - 1"로 계산한다.
const VET_IMP_ALIASES = {
  visitDate: ['방문일(자동)', '방문일', '방문날짜', '날짜', '날자'],
  owner: ['축주명(농장주)', '축주명', '농장주', '대표자'],
  address: ['주소(자동조회)', '주소'],
  species: ['축종(자동)', '축종'],
  scale: ['사육두수(자동)', '사육두수', '사육규모'],
  content: ['예찰내용', '예찰결과', '내용'],
  serial: ['비고(일련번호)', '일련번호', '비고'],
};
const vetImpNorm = v => String(v ?? '').replace(/\s+/g, '');

function vetXlDate(v) {
  if (v == null || v === '' || v === '-') return null;
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (v instanceof Date && !isNaN(v)) return ymd(new Date(v.getTime() + 12 * 3600 * 1000));
  if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return p ? `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}` : null; }
  const m = String(v).trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}

function vetImpHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, 12); r++) {
    const cells = (rows[r] || []).map(vetImpNorm);
    const col = {};
    for (const [key, names] of Object.entries(VET_IMP_ALIASES)) {
      const i = cells.findIndex(c => names.map(vetImpNorm).includes(c));
      if (i >= 0) col[key] = i;
    }
    if (col.owner != null && (col.visitDate != null || col.serial != null)) return { row: r, col };
  }
  return null;
}

// "기간" 라벨 오른쪽의 시작일(원본 B2)
function vetImpPeriodStart(rows) {
  for (let r = 0; r < Math.min(rows.length, 6); r++) {
    const i = (rows[r] || []).findIndex(c => vetImpNorm(c) === '기간');
    if (i >= 0) for (let k = i + 1; k < (rows[r] || []).length; k++) { const d = vetXlDate(rows[r][k]); if (d) return d; }
  }
  return null;
}

function vetImpAddDays(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00'); d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function vetParseLedger(rows) {
  const head = vetImpHeader(rows);
  if (!head) return null;
  const start = vetImpPeriodStart(rows);
  const farms = load('farms');
  const existing = load('vetReportEntries');
  const clean = v => { const t = String(v ?? '').trim(); return t === '-' ? '' : t; };
  const out = [];
  for (let r = head.row + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const get = k => (head.col[k] == null ? null : row[head.col[k]]);
    const owner = clean(get('owner'));
    if (!owner) continue; // 빈 줄·합계 줄
    const serial = Number(get('serial'));
    const visitDate = vetXlDate(get('visitDate')) || (start && Number.isInteger(serial) && serial >= 1 ? vetImpAddDays(start, serial - 1) : null);
    const fileAddr = clean(get('address'));
    const owned = vetFarmsByOwner(owner, fileAddr, farms);
    const farm = owned.length === 1 ? owned[0] : null;
    const scaleRaw = clean(get('scale')).replace(/,/g, '');
    const draft = {
      visitDate, farmId: farm?.id || null,
      farmName: farm?.name || '', owner,
      address: farm ? (farm.address || '') : fileAddr,
      species: farm ? (farm.type || '') : clean(get('species')),
      scale: farm ? (farm.count ?? null) : (scaleRaw !== '' && !isNaN(Number(scaleRaw)) ? Number(scaleRaw) : null),
      content: clean(get('content')),
    };
    const issues = [];
    if (!visitDate) issues.push('방문일 없음');
    const invalid = !visitDate;
    if (!invalid && owned.length > 1) issues.push(`같은 농장주 ${owned.length}곳 — 농장을 정할 수 없어 파일 값으로 등록`);
    else if (!invalid && !farm) issues.push('농장 목록에 없음 — 파일에 적힌 값으로 등록');
    const dup = !invalid && existing.some(e => e.visitDate === visitDate &&
      (vetNormKey(e.owner) === vetNormKey(owner) || (farm && vetEntryView(e, farms).farmId === farm.id)));
    if (dup) issues.push('이미 등록됨');
    out.push({ draft, issues, invalid, dup, include: !invalid && !dup, sheetRow: r + 1 });
  }
  return out;
}

let vetImpWb = null, vetImpRows = [];

async function onVetEntryFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try { vetImpWb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true }); }
  catch (err) { alert('엑셀 파일을 읽지 못했습니다: ' + err.message); return; }
  const sheetRows = n => XLSX.utils.sheet_to_json(vetImpWb.Sheets[n], { header: 1, raw: true, defval: null });
  const usable = vetImpWb.SheetNames.filter(n => vetImpHeader(sheetRows(n)));
  if (!usable.length) {
    alert('입력대장을 찾지 못했습니다.\n머리글 행에 "축주명(농장주)"과 "방문일(또는 비고(일련번호))" 열이 있는 시트가 필요합니다. "양식 다운로드"로 받은 양식을 사용해주세요.');
    return;
  }
  const sel = document.getElementById('vetimp-sheet');
  sel.innerHTML = usable.map(n => `<option value="${n}">${n}</option>`).join('');
  document.getElementById('vetimp-file-name').textContent = file.name;
  loadVetImportSheet();
  openModal('modal-vet-import');
}

function loadVetImportSheet() {
  const name = document.getElementById('vetimp-sheet').value;
  vetImpRows = vetParseLedger(XLSX.utils.sheet_to_json(vetImpWb.Sheets[name], { header: 1, raw: true, defval: null })) || [];
  renderVetImportPreview();
}

function toggleVetImportRow(i, checked) { vetImpRows[i].include = checked; renderVetImportPreview(); }
function toggleVetImportAll(checked) { vetImpRows.forEach(r => { if (!r.invalid) r.include = checked; }); renderVetImportPreview(); }

function renderVetImportPreview() {
  const n = vetImpRows.filter(r => r.include).length;
  document.getElementById('vetimp-count').textContent = `${vetImpRows.length}줄 중 ${n}건을 등록합니다` + (vetImpRows.some(r => r.dup) ? ' (이미 등록된 건은 기본으로 제외)' : '');
  const btn = document.getElementById('vetimp-issue-btn');
  btn.disabled = n === 0;
  btn.textContent = n ? `${n}건 등록` : '등록';
  document.getElementById('vetimp-check-all').checked = vetImpRows.length > 0 && vetImpRows.filter(r => !r.invalid).every(r => r.include);
  document.getElementById('vetimp-tbody').innerHTML = vetImpRows.map((r, i) => {
    const d = r.draft;
    return `<tr${r.invalid ? ' style="opacity:.5"' : ''}>
      <td style="text-align:center"><input type="checkbox" ${r.include ? 'checked' : ''} ${r.invalid ? 'disabled' : ''} onchange="toggleVetImportRow(${i}, this.checked)"></td>
      <td>${r.sheetRow}</td><td>${d.visitDate || '-'}</td>
      <td><strong>${d.owner}</strong>${d.farmName ? `<div style="font-size:11px;color:var(--text-secondary)">${d.farmName}</div>` : ''}</td>
      <td>${d.address || '-'}</td><td>${d.species || '-'}</td><td>${d.scale != null ? Number(d.scale).toLocaleString() : '-'}</td>
      <td>${d.content || '-'}</td>
      <td style="font-size:11px;color:${r.invalid ? 'var(--red)' : 'var(--text-secondary)'}">${r.issues.join(' · ') || '정상'}</td>
    </tr>`;
  }).join('');
}

async function saveVetImport() {
  const rows = vetImpRows.filter(r => r.include);
  if (!rows.length) return;
  if (!confirm(`방문 기록 ${rows.length}건을 등록합니다. 계속하시겠습니까?`)) return;
  const btn = document.getElementById('vetimp-issue-btn');
  const email = await currentUserEmail();
  btn.disabled = true;
  let done = 0;
  try {
    for (const r of rows) {
      btn.textContent = `등록 중... ${done + 1}/${rows.length}`;
      await insertRow('vetReportEntries', { ...r.draft, createdByEmail: email });
      done++;
    }
  } catch (e) {
    alert(`${done}건 등록 후 중단되었습니다: ${e.message}\n이미 등록된 건은 목록에 남아 있으니 다시 올리기 전에 확인하세요.`);
    renderVetEntries(); btn.disabled = false; return;
  }
  closeModal('modal-vet-import');
  renderVetEntries();
  alert(`${done}건을 등록했습니다.`);
}

function downloadVetEntryTemplate() {
  const header = ['번호', '방문일(자동)', '축주명(농장주)', '주소(자동조회)', '축종(자동)', '사육두수(자동)', '예찰내용'];
  const aoa = [['공수의 예찰 입력 대장'], header, ...Array.from({ length: 30 }, (_, i) => [i + 1, '', '', '', '', '', ''])];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }];
  ws['!cols'] = [{ wch: 6 }, { wch: 12 }, { wch: 16 }, { wch: 28 }, { wch: 10 }, { wch: 12 }, { wch: 32 }];
  const guide = XLSX.utils.aoa_to_sheet([
    ['입력대장 업로드 양식 작성 방법'], [''],
    ['· 한 줄이 하루 한 건의 농장 방문입니다. 머리글(2번째 줄)은 지우거나 바꾸지 마세요.'],
    ['· 방문일(2026-09-01 형식)과 축주명(농장주)과 예찰내용만 적으면 됩니다.'],
    ['· 주소·축종·사육두수는 비워두세요 — 축주명(농장주)으로 농장 등록 정보에서 자동으로 채워집니다.'],
    ['· 예찰내용 예: 질병예찰 - 정상 / AI진단키트 검사 -음성 / 정기검사 샘플링 및 시험소의뢰'],
    ['· 같은 방문일·같은 농장주가 이미 등록돼 있으면 기본으로 제외됩니다.'],
  ]);
  guide['!cols'] = [{ wch: 100 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '입력대장');
  XLSX.utils.book_append_sheet(wb, guide, '작성방법');
  XLSX.writeFile(wb, '입력대장_양식.xlsx');
}

// ─── 근무상황보고서 ─────────────────────────────────────────────────────────
// 첨부 「근무상황보고.xlsx」의 칸 배치를 그대로 옮긴 서식. 비고(수수)·예찰 횟수·예찰 농가수는 그달
// 입력대장에서 온다(예찰 횟수 = 예찰 농가수 = 그달 방문일수,
// 비고(수수) = 그 농가들의 사육두수 합계 — 같은 농가는 한 번만, vetMonthFarmStats).
// "2. 예방주사 및 채혈내역"·"3. 동물질병예찰 실적"은 이 앱에 그 수치를 따로 기록하는 화면이 없어
// 원본과 같이 "-"로 찍는다. "4. 기타실적"의 추진실적은 원본에 적혀 있던 내용을 기본 선택지로 두고,
// 직접 입력한 내용은 인쇄할 때 vet_office_info.work_etc_options에 저장돼 다음부터 선택지에 나온다.
// 원본 인쇄는 99%·가로 가운데 정렬이라 열 너비·줄 높이·글자 크기에 WR_SCALE을 곱했다.
const WR_COL_CHARS = [12.75, 10.75, 11.62, 15.5, 8.5, 10.75, 8.5];
const WR_SCALE = 0.99;
// 첨부 PDF(공수의보고서-근무상황보고서.pdf)처럼 표 가로폭을 넓힌다: PDF의 표 폭 493pt ÷ 원본 환산 폭 407pt.
// 글자 크기·줄 높이는 그대로 두고 열 너비에만 곱한다(업무명 칸이 넓어져 "산란성계 살충제검사 샘플링"이 한 줄에 들어가 두 줄로 나온다).
const WR_WIDTH_SCALE = 1.21;
const WR_DEFAULT_ROW_PT = 13.5;
const WR_FONTS = [
  '"GulimChe","굴림체","Gulim","Malgun Gothic",sans-serif',
  '"HY헤드라인M","HYHeadLine-Medium","Malgun Gothic",sans-serif',
  '"HYMyeongJo","휴먼명조","Batang","바탕",serif',
  '"경기천년바탕","Batang","바탕",serif',
];
// [높이pt, [[열 수, 행 수, 글, 테두리(lrtb), 가로(c/l/r), 세로(m/b), 글자크기, 굵게, 글꼴번호]...]]  ({…}는 채워 넣는 자리)
const WR_ROWS = [
  [14.25,[[1,1,"[붙임 1-1]","","l","m",12.0,1,3],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","r","m",10.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [25.5,[[7,1,"공수의 근무상황 보고(산업동물)","","c","m",20.0,0,1]]],
  [15.0,[[7,1,"(공수의 → 시군)","","c","m",12.0,1,2]]],
  [12.0,[[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","l","m",10.0,0,0],[1,1,"","","","m",10.0,0,0],[1,1,"","","","m",10.0,0,0]]],
  [null,[[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","l","m",10.0,0,0],[2,1,"","","c","m",10.0,0,0]]],
  [14.25,[[7,1,"1. 공수의 근무상황","","l","m",12.0,1,0]]],
  [20.1,[[3,1,"공 수 의","lrtb","c","m",10.0,0,0],[1,2,"담 당 지 역","lrtb","c","m",10.0,0,0],[2,1,"예찰내역","lrtb","c","m",10.0,0,0],[1,2,"비 고\n(수수)","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"동물병원","lrtb","c","m",10.0,0,0],[1,1,"성 명","lrtb","c","m",10.0,0,0],[1,1,"면허번호","lrtb","c","m",10.0,0,0],[1,1,"예찰 횟수","lrtb","c","m",9.0,0,0],[1,1,"예찰 농가수","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"{clinic}","lrtb","c","m",10.0,0,0],[1,1,"{vet}","lrtb","c","m",10.0,0,0],[1,1,"{license}","lrtb","c","m",10.0,0,0],[1,1,"경기 파주","lrtb","c","m",10.0,0,0],[1,1,"{count}","lrtb","c","m",9.0,0,0],[1,1,"{farms}","lrtb","c","m",10.0,0,0],[1,1,"{scale}","lrtb","c","m",10.0,0,0]]],
  [null,[[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [14.25,[[5,1,"2. 예방주사 및 채혈내역","","l","m",12.0,1,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [20.1,[[3,1,"예 방 주 사","lrtb","c","m",10.0,0,0],[3,1,"혈 청 검 사 용 채 혈 내 역","lrtb","c","m",10.0,0,0],[1,2,"비 고","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"병 류 별","lrtb","c","m",10.0,0,0],[1,1,"금월실적","lrtb","c","m",10.0,0,0],[1,1,"누 계","lrtb","c","m",10.0,0,0],[1,1,"종류","lrtb","c","m",10.0,0,0],[1,1,"금월실적","lrtb","c","m",10.0,0,0],[1,1,"누 계","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"구 제 역","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"두","lrtb","r","m",10.0,0,0],[1,1,"브 루 셀 라 병","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"두","lrtb","r","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"광 견 병","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"두","lrtb","r","m",10.0,0,0],[1,1,"우 결 핵","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"두","lrtb","r","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"탄저.기종저","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"두","lrtb","r","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","r","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"돼지열병","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"두","lrtb","r","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","r","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0]]],
  [20.1,[[1,1,"기    타","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"두","lrtb","r","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","c","m",10.0,0,0]]],
  [null,[[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [14.25,[[5,1,"3. 동물질병예찰 실적","","l","m",12.0,1,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [21.0,[[1,2,"지역별","lrtb","c","m",10.0,0,0],[2,1,"신고내역","lrtb","c","m",10.0,0,0],[3,2,"조치내역","lrtb","c","m",10.0,0,0],[1,2,"비 고","lrtb","c","m",10.0,0,0]]],
  [28.5,[[1,1,"일시","lrtb","c","m",10.0,0,0],[1,1,"신고자(Tel.)","lrtb","c","m",10.0,0,0]]],
  [27.0,[[1,1,"계","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[1,1,"-","lrtb","c","m",10.0,0,0],[3,1,"-","lrtb","c","m",12.0,0,0],[1,1,"","lrtb","c","m",8.0,0,0]]],
  [23.25,[[7,1,"동물 질병예찰 종합소견(발생동향 및 농가지도사항 등)","lrtb","c","m",10.0,0,0]]],
  [14.25,[[7,1,"","lrtb","c","m",10.0,0,0]]],
  [18.75,[[7,1,"","lrtb","l","m",10.0,0,0]]],
  [null,[[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [14.25,[[5,1,"4. 기타실적","","l","m",12.0,1,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [20.1,[[2,1,"업무명","lrtb","c","m",10.0,0,0],[4,1,"추진실적","lrtb","c","m",10.0,0,0],[1,1,"비고","lrtb","c","m",10.0,0,0]]],
  [20.1,[[2,1,"출하이동승인서 발급","lrtb","c","m",10.0,0,0],[4,1,"{etc0}","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","","m",10.0,0,0]]],
  [20.1,[[2,1,"기립불능우확인서 발급","lrtb","c","m",10.0,0,0],[4,1,"{etc1}","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","","m",10.0,0,0]]],
  [20.1,[[2,1,"AI 시료채취 및 의뢰","lrtb","c","m",10.0,0,0],[4,1,"{etc2}","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","","m",10.0,0,0]]],
  [37.9,[[2,1,"산란성계 살충제검사 샘플링\n및 검사의뢰","lrtb","c","m",10.0,0,0],[4,1,"{etc3}","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","","m",10.0,0,0]]],
  [45.6,[[2,1,"역학관련","lrtb","c","m",10.0,0,0],[4,1,"{etc4}","lrtb","c","m",10.0,0,0],[1,1,"","lrtb","","m",10.0,0,0]]],
  [null,[[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0],[1,1,"","","","b",11.0,0,0]]],
  [20.25,[[7,1,"▣ 제출자                       대한동물병원            최동명 수의사       (서명) ","","l","m",14.0,0,1]]]
];

// 업무명 5개와 원본에 적혀 있던 추진실적(기본 선택지). ''는 "비워두기".
const VET_WORK_ETC_ITEMS = [
  { name: '출하이동승인서 발급', defaults: ['매주 목요일 소래축산 관련 농장 이동승인서 발급', '-'] },
  { name: '기립불능우확인서 발급', defaults: ['-'] },
  { name: 'AI 시료채취 및 의뢰', defaults: ['AI정기검사, 육계 이동승인서 및 샘플채취', '-'] },
  { name: '산란성계 살충제검사 샘플링 및 검사의뢰', defaults: ['이장수', '-'] },
  { name: '역학관련', defaults: ['', '-'] },
];
let vetWorkEtcLists = [];   // 항목별 선택지(기본 + 저장된 것) — select의 option 번호가 이 배열의 위치다
let vetWorkEtcBuilt = false;

function vetWorkEtcSaved(i) { return ((vetOfficeInfo().workEtcOptions || {})[i] || []).filter(t => typeof t === 'string'); }

function renderVetWorkEtc(selected) {
  const wrap = document.getElementById('vetwork-etc-wrap');
  if (!wrap) return;
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  vetWorkEtcLists = VET_WORK_ETC_ITEMS.map((it, i) => {
    const list = [...it.defaults];
    vetWorkEtcSaved(i).forEach(t => { if (!list.includes(t)) list.push(t); });
    return list;
  });
  wrap.innerHTML = VET_WORK_ETC_ITEMS.map((it, i) => {
    const list = vetWorkEtcLists[i];
    const want = selected && selected[i] != null ? list.indexOf(selected[i]) : 0;
    return `<div class="form-group"><label>${esc(it.name)}</label>
      <div class="flex-gap">
        <select id="vetwork-etc-sel-${i}" onchange="onVetWorkEtcChange(${i})" style="flex:1">
          ${list.map((t, k) => `<option value="${k}"${k === want ? ' selected' : ''}>${t === '' ? '(비워두기)' : esc(t)}${k >= it.defaults.length ? '  · 저장됨' : ''}</option>`).join('')}
          <option value="c"${want < 0 ? ' selected' : ''}>직접입력</option>
        </select>
        <button type="button" class="btn btn-outline btn-sm" id="vetwork-etc-del-${i}" onclick="deleteVetWorkEtcSaved(${i})" style="display:none">저장된 항목 삭제</button>
      </div>
      <div class="flex-gap" id="vetwork-etc-custom-${i}" style="display:none;margin-top:6px">
        <input id="vetwork-etc-${i}" value="${want < 0 ? esc(selected[i]) : ''}" placeholder="추진실적을 직접 입력하고 저장을 누르세요 (Enter)" style="flex:1"
          onkeydown="if(event.key==='Enter'&&!event.isComposing){event.preventDefault();saveVetWorkEtcCustom(${i});}">
        <button type="button" class="btn btn-primary btn-sm" onclick="saveVetWorkEtcCustom(${i})">💾 저장</button>
      </div>
    </div>`;
  }).join('');
  VET_WORK_ETC_ITEMS.forEach((_, i) => onVetWorkEtcChange(i));
  vetWorkEtcBuilt = true;
}

function onVetWorkEtcChange(i) {
  const v = document.getElementById(`vetwork-etc-sel-${i}`).value;
  document.getElementById(`vetwork-etc-custom-${i}`).style.display = v === 'c' ? '' : 'none';
  document.getElementById(`vetwork-etc-del-${i}`).style.display = v !== 'c' && Number(v) >= VET_WORK_ETC_ITEMS[i].defaults.length ? '' : 'none';
  if (v === 'c') document.getElementById(`vetwork-etc-${i}`).focus();
}

function vetWorkEtcValues() {
  return VET_WORK_ETC_ITEMS.map((_, i) => {
    const v = document.getElementById(`vetwork-etc-sel-${i}`)?.value;
    return v === 'c' ? document.getElementById(`vetwork-etc-${i}`).value.trim() : (vetWorkEtcLists[i]?.[Number(v)] ?? '');
  });
}

async function saveVetWorkEtcOptions(options) {
  const o = vetOfficeInfo();
  const data = { ...o, workEtcOptions: options };
  if (o.id != null) await updateRow('vetOfficeInfo', true, data); else await insertRow('vetOfficeInfo', data);
}

// 직접입력 칸의 내용을 그 항목의 선택지로 저장하고 바로 선택해 둔다(인쇄하지 않아도 저장된다).
async function saveVetWorkEtcCustom(i) {
  const input = document.getElementById(`vetwork-etc-${i}`);
  const t = input.value.trim();
  if (!t) { alert('추진실적을 입력하세요.'); input.focus(); return; }
  const keep = vetWorkEtcValues(); keep[i] = t;   // 다른 항목에 고르거나 적어 둔 것은 그대로 둔다
  if (!vetWorkEtcLists[i].includes(t)) {
    const options = { ...(vetOfficeInfo().workEtcOptions || {}) };
    options[i] = [...vetWorkEtcSaved(i), t];
    try { await saveVetWorkEtcOptions(options); } catch (e) { alert('저장 실패: ' + e.message); return; }
  }
  renderVetWorkEtc(keep);
}

async function deleteVetWorkEtcSaved(i) {
  const idx = Number(document.getElementById(`vetwork-etc-sel-${i}`).value);
  const text = vetWorkEtcLists[i]?.[idx];
  if (text == null || idx < VET_WORK_ETC_ITEMS[i].defaults.length) return;
  if (!confirm(`저장된 항목을 삭제할까요?\n\n${text}`)) return;
  const options = { ...(vetOfficeInfo().workEtcOptions || {}) };
  options[i] = vetWorkEtcSaved(i).filter(t => t !== text);
  try { await saveVetWorkEtcOptions(options); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  const keep = vetWorkEtcValues(); keep[i] = VET_WORK_ETC_ITEMS[i].defaults[0];
  renderVetWorkEtc(keep);
}

let vetWorkEtcYm = null;   // 기타실적 선택을 마지막으로 그려 둔 년월

function renderVetWorkReportSummary() {
  const monthEl = document.getElementById('vetwork-month');
  if (!monthEl.value) monthEl.value = vetDefaultYm();
  // 달을 바꾸면 그 달에 저장해 둔 4. 기타실적 선택을 되살린다(저장본이 없으면 기본 선택).
  const ymNow = monthEl.value;
  if (!vetWorkEtcBuilt || vetWorkEtcYm !== ymNow) {
    renderVetWorkEtc(vetSavedFor(ymNow, 'work')?.meta?.etc);
    vetWorkEtcYm = ymNow;
  }
  const { count, days } = vetMonthStats(monthEl.value);
  const fs = vetMonthFarmStats(monthEl.value);
  document.getElementById('vetwork-summary').textContent =
    `${vetMonthLabel(monthEl.value)} 예찰 횟수·농가수 ${days}(방문일수 ${days}일, 방문 ${count}건, 서로 다른 농가 ${fs.farms}곳) · 비고(수수) ${fs.scaleSum.toLocaleString()}` +
    (fs.fromFarm ? ` (사육두수 빈 기록 ${fs.fromFarm}농가는 농장 정보의 입추수수로 계산)` : '') +
    (fs.missing ? ` · ⚠️ 사육두수 없는 농가 ${fs.missing}곳` : '') + ' — 입력대장에서 농가별로 합산합니다.';
  renderVetSavedPanel('work', ymNow);
}

function buildVetWorkReportHtml(ym, etc) {
  const S = WR_SCALE;
  const o = vetOfficeInfo();
  // 예찰 횟수와 예찰 농가수는 둘 다 그달 방문일수(입력대장에서 방문이 있었던 날짜 수 — 여비청구서의 근무일수와 같은 값)로
  // 찍는다(사용자 요청). 서로 다른 농가 수로 하면 같은 농가를 여러 번 간 달에 방문일수보다 작게 나온다(10월 30일 → 22로 나왔던 문제).
  const { days } = vetMonthStats(ym);
  const fs = vetMonthFarmStats(ym);
  const widths = WR_COL_CHARS.map(c => Math.round(c * 7 * S * WR_WIDTH_SCALE));
  const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const fill = {
    '{clinic}': o.clinicName || '대한동물병원', '{vet}': o.vetName || '최동명', '{license}': o.licenseNo || '8433',
    '{count}': `${days} 건 방문`, '{farms}': `${days} 농가`, '{scale}': fs.scaleSum.toLocaleString(),
  };
  etc.forEach((t, i) => { fill[`{etc${i}}`] = t; });
  const align = { c: 'center', l: 'left', r: 'right' };
  const stampSize = 151; // 4cm(원본 도장 크기). 가운데를 (서명)에 맞춰 얹는다
  const trs = WR_ROWS.map(([h, cells]) => {
    const tds = cells.map(([span, rspan, text, bd, ha, va, sz, bold, font]) => {
      const style = [
        bd.includes('l') ? 'border-left:0.75pt solid #000' : '', bd.includes('r') ? 'border-right:0.75pt solid #000' : '',
        bd.includes('t') ? 'border-top:0.75pt solid #000' : '', bd.includes('b') ? 'border-bottom:0.75pt solid #000' : '',
        `text-align:${align[ha] || 'left'}`, `vertical-align:${va === 'm' ? 'middle' : 'bottom'}`,
        `font-size:${(sz * S).toFixed(2)}pt`, bold ? 'font-weight:700' : '', `font-family:${WR_FONTS[font]}`,
        text === '{scale}' ? 'white-space:nowrap' : '',
        text.startsWith('▣ 제출자') ? 'white-space:pre' : '', // 이름 사이 띄어쓰기를 그대로 살려 첨부 PDF처럼 벌려 찍는다
      ].filter(Boolean).join(';');
      // 제출자 줄: "(서명)" 글자 위에 도장을 얹는다(글자가 도장 뒤로 가도록 도장 이미지를 글자 칸 안에서 가운데 정렬).
      const inner = esc(fill[text] !== undefined ? fill[text] : text)
        .replace('(서명)', `<span class="vw-sign">(서명)<img class="vw-stamp" src="img/vet-stamp-blue.png" alt="" style="width:${stampSize}px;height:${stampSize}px"></span>`);
      return `<td${span > 1 ? ` colspan="${span}"` : ''}${rspan > 1 ? ` rowspan="${rspan}"` : ''} style="${style}">${inner}</td>`;
    }).join('');
    return `<tr style="height:${((h || WR_DEFAULT_ROW_PT) * S).toFixed(2)}pt">${tds}</tr>`;
  }).join('');
  return `
  <div class="print-page vw-page">
    <div class="vw-sheet" style="width:${widths.reduce((t, w) => t + w, 0)}px">
      <table class="vw-table"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join('')}</colgroup>${trs}</table>
    </div>
  </div>`;
}

async function printVetWorkReport() {
  const ym = document.getElementById('vetwork-month').value || vetDefaultYm();
  const etc = vetWorkEtcValues();
  // 직접 입력한 새 내용은 저장해 두고 다음에 선택지로 보여준다(저장이 실패해도 인쇄는 계속한다).
  const options = { ...(vetOfficeInfo().workEtcOptions || {}) };
  let changed = false;
  etc.forEach((t, i) => {
    if (t === '' || vetWorkEtcLists[i].includes(t)) return;
    options[i] = [...vetWorkEtcSaved(i), t];
    changed = true;
  });
  if (changed) {
    try { await saveVetWorkEtcOptions(options); renderVetWorkEtc(etc); }
    catch (e) { alert('직접 입력한 내용을 저장하지 못했습니다(인쇄는 계속합니다).\n' + e.message); }
  }
  const html = buildVetWorkReportHtml(ym, etc);
  document.getElementById('print-area').innerHTML = html;
  await vetSaveReport(ym, 'work', html, { etc });
  setTimeout(() => window.print(), 200);
}

// ─── 여비청구서 / 활동수당 청구서 ───────────────────────────────────────────
// 활동수당은 매달 1,300,000원으로 고정(사용자 요청). 사무실 정보의 「월 활동수당」 값과 상관없이 이 금액을 쓰고,
// 그 입력칸은 읽기 전용으로 이 금액만 보여준다(저장할 때도 이 금액으로 맞춰 DB 값이 따로 놀지 않게).
const VET_ACTIVITY_ALLOWANCE = 1300000;

function renderVetInvoiceSummary() {
  const monthEl = document.getElementById('vetinvoice-month');
  if (!monthEl.value) monthEl.value = vetDefaultYm();
  const o = vetOfficeInfo();
  const { count, days } = vetMonthStats(monthEl.value);
  const fee = o.travelFeePerVisit || 20000;
  document.getElementById('vetinvoice-summary').textContent =
    `${vetMonthLabel(monthEl.value)} 방문 ${count}건(${days}일) · 여비 ${(days * fee).toLocaleString()}원 (근무일수 ${days}일 × ${fee.toLocaleString()}원)` +
    ` · 활동수당 ${VET_ACTIVITY_ALLOWANCE.toLocaleString()}원(고정)` +
    (o.vetName && o.residentNo && o.bankAccount ? '' : ' · ⚠️ 성명·주민등록번호·계좌번호가 사무실 정보에 없습니다(상단 ⚙️ 사무실 정보에서 입력)');
}

function vetMonthEndLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return `${y}년 ${m}월 ${lastDay}일`;
}

// 첨부된 「청구서.xlsx」(시트 "청구서(여비)"·"청구서 (활동수당)")의 칸 배치를 그대로 옮긴 서식.
// 열 너비(엑셀 글자수 × 7px)와 줄 높이(pt)를 원본 그대로 두고, 도장 그림은 원본의 앵커
// (E열 왼쪽에서 441960EMU, 14행 위에서 45720EMU, 4cm 정사각형) 위치에 얹는다.
// 두 서식은 제목·건명·금액·월 문구만 다르다. 월만 고르면 방문 건수로 여비가 계산된다.
const VI_COL_CHARS = {
  travel: [8.6, 14.6, 8.6, 13.8, 9.4, 16.0, 8.8],
  activity: [8.6, 16.6, 8.6, 12.0, 9.8, 14.6, 7.8],
};
const VI_ROW_PT = [27, 18.75, 18.75, 14.25, 14.25, 55.5, 57.75, 82.5, 14.25, 14.25, 14.25, 14.25, 14.25, 20.25, 20.25, 20.25, 20.25, 14.25, 14.25, 14.25, 22.5];
const VI_EMU_PX = 1 / 9525;

function viResidentNo(rn) {
  const s = String(rn || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{6})-?(\d+)$/);
  return m ? `${m[1]}<br>-${m[2]}` : s;
}

function buildVetInvoiceHtml(kind, ym) {
  const o = vetOfficeInfo();
  const { days } = vetMonthStats(ym);
  const isTravel = kind === 'travel';
  const widths = VI_COL_CHARS[kind].map(c => Math.round(c * 7));
  // 여비 = 근무일수(그달 방문한 날짜 수, 하루 여러 건은 1일) × 1일 여비(사무실 정보, 기본 20,000원)
  const amount = isTravel ? days * (o.travelFeePerVisit || 20000) : VET_ACTIVITY_ALLOWANCE;
  const month = Number(ym.split('-')[1]);
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
  const spaced = (o.vetName || '').split('').join('&nbsp;&nbsp;');

  const tr = (i, cells) => `<tr style="height:${VI_ROW_PT[i - 1]}pt">${cells}</tr>`;
  const blank = i => tr(i, '<td colspan="7"></td>');

  const rows = [
    tr(1, '<td colspan="7" class="vi-title">' + (isTravel ? '공수의 여비 청구서' : '공수의 활동수당 청구서') + '</td>'),
    blank(2), blank(3),
    tr(4, `<td class="vi-r">${month}월</td><td colspan="6">분 공수의 ${isTravel ? '여비를' : '활동수당을'} 아래와 같이 청구합니다.</td>`),
    blank(5),
    tr(6, '<td class="vi-b vi-c" rowspan="2">건명</td><td class="vi-b vi-c" colspan="3">청구인</td><td class="vi-b vi-c" rowspan="2">청구금액</td><td class="vi-b vi-c" rowspan="2">계좌번호</td><td class="vi-b vi-c" rowspan="2">비 고</td>'),
    tr(7, '<td class="vi-b vi-c">주 소</td><td class="vi-b vi-c">성 명</td><td class="vi-b vi-c">주민등록번호</td>'),
    tr(8, `<td class="vi-b vi-c">${isTravel ? '공수의<br>여비' : '공수의<br>활동<br>수당'}</td>` +
      `<td class="vi-b vi-c">${esc(o.address)}</td><td class="vi-b vi-c">${esc(o.vetName)}</td>` +
      `<td class="vi-b vi-c">${viResidentNo(o.residentNo)}</td><td class="vi-b vi-c">${amount.toLocaleString()}</td>` +
      `<td class="vi-b vi-c">${esc(o.bankName)}<br>${esc(o.bankAccount)}</td><td class="vi-b"></td>`),
    blank(9), blank(10), blank(11), blank(12), blank(13),
    tr(14, `<td colspan="2"></td><td colspan="4" class="vi-c vi-big">${vetMonthEndLabel(ym)}</td><td></td>`),
    blank(15),
    tr(16, `<td colspan="2"></td><td class="vi-big">청구인</td><td colspan="2" class="vi-c vi-big">${spaced}</td><td>(인)</td><td></td>`),
    blank(17), blank(18), blank(19), blank(20),
    tr(21, '<td colspan="2" class="vi-c vi-sign">파주시장</td><td colspan="5"></td>'),
  ].join('');

  const stampLeft = widths.slice(0, 4).reduce((s, w) => s + w, 0) + 441960 * VI_EMU_PX;
  const stampTop = VI_ROW_PT.slice(0, 13).reduce((s, h) => s + h, 0) * 96 / 72 + 45720 * VI_EMU_PX;
  const stampSize = 1440180 * VI_EMU_PX;
  return `
  <div class="print-page vi-page">
    <div class="vi-sheet" style="width:${widths.reduce((s, w) => s + w, 0)}px">
      <table class="vi-table"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join('')}</colgroup>${rows}</table>
      <img class="vi-stamp" src="img/vet-stamp-blue.png" alt="" style="left:${stampLeft.toFixed(1)}px;top:${stampTop.toFixed(1)}px;width:${stampSize.toFixed(1)}px;height:${stampSize.toFixed(1)}px">
    </div>
  </div>`;
}

// kind: 'travel' | 'activity' | 'both'(두 장을 한 번에)
function printVetInvoice(kind) {
  const ym = document.getElementById('vetinvoice-month').value || vetDefaultYm();
  const kinds = kind === 'both' ? ['travel', 'activity'] : [kind];
  if (kinds.includes('travel') && !vetMonthStats(ym).count) {
    alert('선택한 달에 방문 기록이 없어 여비를 계산할 수 없습니다. 입력대장에서 방문 기록을 먼저 등록해주세요.');
    return;
  }
  document.getElementById('print-area').innerHTML = kinds.map(k => buildVetInvoiceHtml(k, ym)).join('');
  setTimeout(() => window.print(), 200);
}

// ─── 예찰내역 ───────────────────────────────────────────────────────────────
// 첨부 「예찰내역.xlsx」(시트 예찰내역1·예찰내역2)의 칸 배치를 그대로 옮긴 서식. 원본은 한 달을
// 1~15일(상반기)·16일~말일(하반기) 두 장으로 나눠 내므로 똑같이 나눈다. 한 장은 15줄 고정이고
// (남는 줄은 빈 칸으로 둔다), 한쪽에 15건이 넘으면 이어서 다음 장에 찍는다. 내용은 모두 일자별
// 근무내용에서 온다 — 번호는 쪽 안에서 1부터, 축주명은 축주(농장주), 비고 칸은 비워 둔다(손으로 적을 수 있게).
// 원본 인쇄는 "너비에 맞춤(약 77%)"이라 열 너비·줄 높이·글자 크기에 같은 배율(VP_SCALE)을 곱해 옮겼다.
const VP_COL_CHARS = [[6, 16, 28, 14, 10, 37.57, 10], [6, 16, 28, 14, 10, 32, 10]];
const VP_SCALE = 0.774;
const VP_PAGE_ROWS = 15;

function vetPatrolHalves(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const list = vetEntriesForYm(ym);
  const pad = n => String(n).padStart(2, '0');
  return [
    { label: '상반기', from: 1, to: 15, entries: list.filter(e => Number(e.visitDate.slice(8, 10)) <= 15) },
    { label: '하반기', from: 16, to: last, entries: list.filter(e => Number(e.visitDate.slice(8, 10)) >= 16) },
  ].map((h, idx) => ({ ...h, idx, start: `${y}-${pad(m)}-${pad(h.from)}`, end: `${y}-${pad(m)}-${pad(h.to)}`, days: h.to - h.from + 1 }));
}

function renderVetPatrolSummary() {
  const monthEl = document.getElementById('vetpatrol-month');
  if (!monthEl.value) monthEl.value = vetDefaultYm();
  const halves = vetPatrolHalves(monthEl.value);
  const pages = halves.reduce((s, h) => s + (h.entries.length ? Math.ceil(h.entries.length / VP_PAGE_ROWS) : 0), 0);
  document.getElementById('vetpatrol-summary').textContent =
    `${vetMonthLabel(monthEl.value)} — 상반기(1~15일) ${halves[0].entries.length}건 · 하반기(16일~) ${halves[1].entries.length}건 → 모두 ${pages}쪽으로 인쇄됩니다. 내용은 입력대장에서 가져옵니다.`;
  renderVetSavedPanel('patrol', monthEl.value);
}

function buildVetPatrolPageHtml(half, chunk, startNo) {
  const S = VP_SCALE;
  const widths = VP_COL_CHARS[half.idx].map(c => Math.round(c * 7 * S));
  const pt = v => (v * S).toFixed(2) + 'pt';
  const n = v => (v == null || v === '' ? '' : Number(v).toLocaleString());
  const scaleSum = chunk.reduce((t, e) => t + (Number(e.scale) || 0), 0);
  const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const dataRows = Array.from({ length: VP_PAGE_ROWS }, (_, i) => {
    const e = chunk[i];
    return `<tr style="height:${pt(40.15)}">` + (e
      ? `<td class="vp-b vp-c">${startNo + i}</td><td class="vp-b vp-c">${esc(e.owner)}</td><td class="vp-b vp-l">${esc(e.address)}</td>` +
        `<td class="vp-b vp-c">${esc(e.species)}</td><td class="vp-b vp-r">${n(e.scale)}</td><td class="vp-b vp-l">${esc(e.content)}</td>` +
        '<td class="vp-b vp-c"></td>'   // 비고: 예전엔 방문일(MM/DD)을 찍었으나 사용자 요청으로 비워 둔다
      : '<td class="vp-b"></td>'.repeat(7)) + '</tr>';
  }).join('');
  const rows = [
    `<tr style="height:${pt(7.5)}"><td colspan="7"></td></tr>`,
    `<tr style="height:${pt(30)}"><td colspan="7" class="vp-title">동물질병 예찰내역</td></tr>`,
    `<tr style="height:${pt(16.5)}"><td colspan="5"></td><td colspan="2" class="vp-r vp-sm">(공수의→시군)</td></tr>`,
    `<tr style="height:${pt(26.45)}"><td colspan="2" class="vp-bold">1. 예찰일자 :</td><td class="vp-r vp-bold">${half.start}</td><td class="vp-l">부터</td><td colspan="2" class="vp-bold">${half.end}</td><td class="vp-r vp-nw">(${half.days}일간)</td></tr>`,
    `<tr style="height:${pt(24.6)}"><td colspan="7" class="vp-bold">2. 예찰내역</td></tr>`,
    `<tr style="height:${pt(40.15)}"><td class="vp-b vp-c vp-bold">번<br>호</td><td class="vp-b vp-c vp-bold">축주명<br>(농장명)</td><td class="vp-b vp-c vp-bold">주&nbsp;&nbsp;&nbsp;소</td><td class="vp-b vp-c vp-bold">축 종<br>(품 종)</td><td class="vp-b vp-c vp-bold">사육<br>두수</td><td class="vp-b vp-c vp-bold">예 찰 결 과</td><td class="vp-b vp-c vp-bold">비 고</td></tr>`,
    dataRows,
    `<tr style="height:${pt(40.15)}"><td class="vp-b vp-c">계</td><td colspan="3" class="vp-b vp-c">${chunk.length}</td><td class="vp-b vp-r">${scaleSum.toLocaleString()}</td><td colspan="2" class="vp-b vp-l">수</td></tr>`,
    `<tr style="height:${pt(15.75)}"><td colspan="7" class="vp-sm">※ 예찰결과에는 폐사두수, 임상증상 등 질병발생상황을 기록</td></tr>`,
  ].join('');
  return `
  <div class="print-page vp-page">
    <div class="vp-sheet" style="width:${widths.reduce((t, w) => t + w, 0)}px;font-size:${(12 * S).toFixed(2)}pt">
      <table class="vp-table"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join('')}</colgroup>${rows}</table>
    </div>
  </div>`;
}

// 예찰내역 인쇄 쪽들(상·하반기를 VP_PAGE_ROWS줄씩 나눈다) — 인쇄와 저장본 비교(vetSavedDiff)가 같이 쓴다.
function vetPatrolPages(ym) {
  const pages = [];
  vetPatrolHalves(ym).forEach(h => {
    for (let i = 0; i < h.entries.length; i += VP_PAGE_ROWS) {
      pages.push(buildVetPatrolPageHtml(h, h.entries.slice(i, i + VP_PAGE_ROWS), i + 1));
    }
  });
  return pages;
}

async function printVetPatrol() {
  const ym = document.getElementById('vetpatrol-month').value || vetDefaultYm();
  const pages = vetPatrolPages(ym);
  if (!pages.length) { alert('선택한 달에 방문 기록이 없습니다.'); return; }
  const html = pages.join('');
  document.getElementById('print-area').innerHTML = html;
  await vetSaveReport(ym, 'patrol', html, { note: `${pages.length}쪽` });
  setTimeout(() => window.print(), 200);
}

// ─── 예찰일지 (방문 건마다 한 쪽 — 체크박스로 여러 건 골라 한 번에 인쇄) ─────
let vetDiarySelectedIds = new Set();

function toggleVetDiarySelectAll(checked) {
  const ids = vetEntriesForYm(document.getElementById('vetdiary-month').value).map(e => e.id);
  vetDiarySelectedIds = checked ? new Set(ids) : new Set();
  renderVetDiaryList();
}
function toggleVetDiarySelect(id, checked) {
  if (checked) vetDiarySelectedIds.add(id); else vetDiarySelectedIds.delete(id);
  renderVetDiaryList();
}

function renderVetDiaryList() {
  const monthEl = document.getElementById('vetdiary-month');
  if (!monthEl.value) monthEl.value = vetDefaultYm();
  const list = vetEntriesForYm(monthEl.value);
  const liveIds = new Set(list.map(e => e.id));
  renderVetSavedPanel('diary', monthEl.value);
  vetDiarySelectedIds.forEach(id => { if (!liveIds.has(id)) vetDiarySelectedIds.delete(id); });

  const printBtn = document.getElementById('vetdiary-print-btn');
  if (printBtn) printBtn.disabled = vetDiarySelectedIds.size === 0;
  const pdfBtn = document.getElementById('vetdiary-pdf-btn');
  if (pdfBtn) pdfBtn.disabled = vetDiarySelectedIds.size === 0;

  const tbody = document.getElementById('vetdiary-tbody');
  const empty = document.getElementById('vetdiary-empty');
  const checkAll = document.getElementById('vetdiary-check-all');
  if (!list.length) {
    tbody.innerHTML = ''; empty.style.display = '';
    if (checkAll) checkAll.checked = false;
    return;
  }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(e => vetDiarySelectedIds.has(e.id));
  tbody.innerHTML = list.map(e => `
    <tr>
      <td style="text-align:center"><input type="checkbox" ${vetDiarySelectedIds.has(e.id) ? 'checked' : ''} onchange="toggleVetDiarySelect('${e.id}', this.checked)"></td>
      <td>${e.visitDate}</td>
      <td><strong>${e.farmName || '(삭제된 농장)'}</strong><div style="font-size:11px;color:var(--text-secondary)">${e.owner || ''}</div></td>
      <td>${e.content || '-'}</td>
    </tr>`).join('');
}

// ─── 예찰일지 (방문 건마다 한 쪽 — 체크박스로 여러 건 골라 한 번에 인쇄) ─────
// 첨부 「예찰일지.xlsx」의 한 쪽(1~26행)을 칸 단위로 그대로 옮긴 서식이다. 건마다 바뀌는 곳은
// 예찰일자와 농장 기본 정보(농장명·대표자·주소·사육축종·사육두수)와 예찰의견(그날 예찰내용)뿐이고
// 나머지 문구는 모두 고정이다. 원본 인쇄는 95%·여백 0.5인치라 열 너비·줄 높이·글자 크기에 VD_SCALE을 곱했다.
// 백신접종(닭) 칸은 사육축종에 따라 해당 항목의 글자를 파랑으로 보인다:
//   육계·토종닭·오골계 → ① ② ⑤ / 산란계 → ① ③ ④ ⑤
const VD_COL_CHARS = [14, 11, 10.71, 14, 15.29, 14, 10.29];
const VD_SCALE = 0.95;
const VD_TEXT_COLOR = '#0f243e';
const VD_BLUE = '#0000ff';
const VD_BLUE_ITEMS = [{ test: /육계|토종|오골/, items: [1, 2, 5] }, { test: /산란/, items: [1, 3, 4, 5] }];
// [높이pt, [[열 수, 글, 테두리(lrtb), 가로(c/l/r), 세로(m/b), 글자크기, 굵게, 명조]...]]
// (5행~16행의 {…}는 건마다 채워 넣는 자리)
const VD_ROWS = [
  [6.0,[[7,"","","","b",11.0,0,0]]],
  [15.95,[[7,"공수의사 현장 예찰 일지(산업동물)","","c","m",18.0,1,0]]],
  [13.15,[[7,"(공수의 → 시군)  ※공수의 근무상황 보고와 같이 제출","","c","m",9.0,0,0]]],
  [13.15,[[1,"","","c","m",9.0,0,0],[1,"","","c","m",9.0,0,0],[1,"","","c","m",9.0,0,0],[1,"","","c","m",9.0,0,0],[1,"","","c","m",9.0,0,0],[1,"","","c","m",9.0,0,0],[1,"","","c","m",9.0,0,0]]],
  [13.15,[[3,"▣ 농장 기본 정보","","","m",11.0,1,0],[2,"예찰일자","","c","m",11.0,1,0],[2,"{date}","","c","m",11.0,1,0]]],
  [30.0,[[1,"농장명","lrtb","c","m",11.0,1,0],[2,"{farm}","lrtb","c","m",11.0,1,0],[1,"대표자","lrtb","c","m",11.0,1,0],[3,"{owner}","lrtb","c","m",11.0,1,0]]],
  [30.0,[[1,"농장주소","lrtb","c","m",11.0,1,0],[6,"{address}","lrtb","l","m",11.0,1,0]]],
  [30.0,[[1,"사육축종","lrtb","c","m",11.0,1,0],[2,"{species}","lrtb","c","m",11.0,1,0],[1,"사육두수","lrtb","c","m",11.0,1,0],[2,"{scale}","lrtb","r","m",11.0,1,0],[1,"수","lrtb","c","m",11.0,0,0]]],
  [28.9,[[7,"▣ 농장 방문 목적 ( V 표시)","l","l","b",11.0,1,0]]],
  [19.9,[[1,"예찰","lrtb","c","m",11.0,1,0],[1,"V","lrtb","c","m",11.0,1,0],[1,"채혈","lrtb","c","m",11.0,1,0],[1,"","lrtb","c","m",11.0,0,0],[1,"접종","lrtb","c","m",11.0,1,0],[1,"","lrtb","c","m",11.0,0,0],[1,"기타","lrtb","c","m",11.0,1,0]]],
  [30.6,[[7,"▣ 현장 예찰 사항 (임상증상)","l","l","b",11.0,1,0]]],
  [30.0,[[1,"임상증상","lrtb","c","m",11.0,1,0],[6,"①호흡기  ②소화기  ③신경계  ④폐사  ⑤유산  ⑥기타(           )  ⑦이상무","lrtb","l","m",11.0,0,0]]],
  [55.9,[[1,"백신접종(소)","lrtb","c","m",11.0,1,0],[6,"①구제역(상반기·하반기, 접종: 자가 · 수의사) ②탄저·기종저 \n③아까바네 ④IBR ⑤BVD ⑥설사병(로타, 코로나 등) ⑦유방염 \n⑧부제병 ⑨버짐병 ⑩광견병 ⑪보툴리즘 ⑫기타(            )","lrtb","l","m",11.0,0,1]]],
  [41.45,[[1,"백신접종\n(돼지)","lrtb","c","m",11.0,1,0],[6,"①구제역(비육: 일령, 일령, 모돈 회/년) ②돼지열병·단독혼합 ③일본뇌염 \n④PED ⑤돼지써코 ⑥ PRRS ⑦ 기타(               )","lrt","l","m",11.0,0,1]]],
  [37.15,[[1,"백신접종\n(닭)","ltb","c","m",11.0,1,0],[1,"①뉴캐슬","ltb","","m",11.0,0,0],[1,"②감보로 ","tb","","m",11.0,0,0],[1," ③저병원성AI  ","tb","","m",11.0,0,0],[1,"④뉴모바이러스 ","tb","","m",11.0,0,0],[2," ⑤기타(전염성기관지염)","rtb","c","m",11.0,0,0]]],
  [30.0,[[1,"예찰의견","lrtb","c","m",11.0,1,0],[6,"{content}","lrb","l","m",11.0,1,0]]],
  [30.0,[[7,"▣ 농장 기본 방역","l","l","m",11.0,1,0]]],
  [30.0,[[7,"기본 방역 사항","lrt","l","m",11.0,1,0]]],
  [30.0,[[7,"① 농장출입구 소독·방역시설 설치 및 운영여부","lrt","l","m",11.0,0,0]]],
  [30.0,[[7,"   - 소독시설 형태 : U자형     - 소독시설 작동여부 : 작동     - 미작동 시 지도·조치 : 유","lrb","l","m",11.0,0,0]]],
  [30.0,[[7,"② 외부인 출입통제 및 소독 실시여부 (사용 소독약 : 노프러블럼)","lr","l","m",11.0,0,0]]],
  [30.0,[[7,"   - 외부인 출입통제 안내 : 여     - 발판소독조 설치 여부 : 여","lr","l","m",11.0,0,0]]],
  [30.0,[[7,"   - 농장 출입기록부 및 소독기록부 비치·기록 여부 : 여","lr","l","m",11.0,0,0]]],
  [30.0,[[7,"   - 농장에 사람·가축·차량출입 전·후 소독실시여부 : 여","lrb","l","m",11.0,0,0]]],
  [6.0,[[1,"","","","b",11.0,0,0],[1,"","","","b",11.0,0,0],[1,"","","","b",11.0,0,0],[1,"","","","b",11.0,0,0],[1,"","","","b",11.0,0,0],[1,"","","","b",11.0,0,0],[1,"","","","b",11.0,0,0]]],
  [15.95,[[7,"▣ 제출자                         대한동물병원          최동명          (서명)","","l","m",14.0,1,0]]]
];

function vetDiaryBlueItems(species) {
  const hit = VD_BLUE_ITEMS.find(x => x.test.test(species || ''));
  return hit ? hit.items : [];
}

function buildVetDiaryHtml(e) {
  const S = VD_SCALE;
  const widths = VD_COL_CHARS.map(c => Math.round(c * 7 * S));
  const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const fill = {
    '{date}': (e.visitDate || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1년 $2월 $3일'),
    '{farm}': e.farmName || '', '{owner}': e.owner || '', '{address}': e.address || '', '{species}': e.species || '',
    '{scale}': e.scale != null ? Number(e.scale).toLocaleString() : '', '{content}': e.content || '',
  };
  const blue = vetDiaryBlueItems(e.species);
  const align = { c: 'center', l: 'left', r: 'right' };
  let col = 0;
  const trs = VD_ROWS.map(([h, cells], ri) => {
    col = 0;
    const tds = cells.map(([span, text, bd, ha, va, sz, bold, serif]) => {
      const startCol = col; col += span;
      const isVaccine = ri === 14 && startCol >= 1;               // 15행: 백신접종(닭) 항목 ①~⑤
      const itemNo = isVaccine ? startCol : 0;                    // B=1(①) C=2 D=3 E=4 F=5(⑤)
      const style = [
        bd.includes('l') ? 'border-left:0.75pt solid #000' : '', bd.includes('r') ? 'border-right:0.75pt solid #000' : '',
        bd.includes('t') ? 'border-top:0.75pt solid #000' : '', bd.includes('b') ? 'border-bottom:0.75pt solid #000' : '',
        `text-align:${align[ha] || 'left'}`, `vertical-align:${va === 'm' ? 'middle' : 'bottom'}`,
        `font-size:${(sz * S).toFixed(2)}pt`, bold ? 'font-weight:700' : '',
        serif ? 'font-family:"HYMyeongJo","휴먼명조","Batang","바탕",serif' : '',
        itemNo && blue.includes(itemNo) ? `color:${VD_BLUE}` : '',
        ri === 14 ? 'white-space:pre;overflow:visible' : '',
      ].filter(Boolean).join(';');
      const body = fill[text] !== undefined ? esc(fill[text]) : esc(text);
      return `<td${span > 1 ? ` colspan="${span}"` : ''} style="${style}">${body}</td>`;
    }).join('');
    return `<tr style="height:${(h * S).toFixed(2)}pt">${tds}</tr>`;
  }).join('');
  return `
  <div class="print-page vd-page">
    <div class="vd-sheet" style="width:${widths.reduce((t, w) => t + w, 0)}px;color:${VD_TEXT_COLOR}">
      <table class="vd-table"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join('')}</colgroup>${trs}</table>
    </div>
  </div>`;
}

function printSelectedVetDiary() {
  return printVetDiary([...vetDiarySelectedIds]);
}

async function printVetDiary(ids) {
  const want = new Set(ids);
  const list = load('vetReportEntries').filter(e => want.has(e.id)).map(e => vetEntryView(e));
  if (!list.length) { alert('인쇄할 방문 기록을 먼저 체크해주세요.'); return; }
  const ym = document.getElementById('vetdiary-month').value || vetDefaultYm();
  const html = list.map(buildVetDiaryHtml).join('');
  document.getElementById('print-area').innerHTML = html;
  await vetSaveReport(ym, 'diary', html, { note: `${list.length}건`, ...vetSavedScopeMeta(ym, list) });
  setTimeout(() => window.print(), 200);
}

// ─── 출장일지 ───────────────────────────────────────────────────────────────
// 첨부 「출장일지.xlsx」의 칸 배치를 그대로 옮긴 서식. 월만 고르면 제출일자(월말)·기간·건수·합계가 바뀌고
// 농가별 출장내역은 그달 입력대장에서 온다. 원본 표는 30줄(30일) 고정이라 남는 줄은 빈 칸으로 두고,
// 31건 이상이면 줄을 늘린다. 원본 인쇄는 "한 쪽에 맞춤(약 81%, 31줄까지 한 쪽에 들어가도록 77%)"이라 열 너비·줄 높이·글자 크기에 VT_SCALE을
// 곱했다. 파란 도장은 원본 앵커(G열 왼쪽에서 1455420EMU, 맨 위, 4cm 정사각형) 위치에 얹는다.
// 원본의 "품종" 칸은 축종을 다시 보여주는 값이라(원본 수식이 축종을 가져옴) 그대로 축종을 찍는다.
const VT_COL_CHARS = [6, 10.29, 30.86, 8.29, 8, 8.57, 31.71, 9.43];
const VT_SCALE = 0.77;
const VT_MIN_ROWS = 30;

function renderVetTripSummary() {
  const monthEl = document.getElementById('vettrip-month');
  if (!monthEl.value) monthEl.value = vetDefaultYm();
  const { count, days } = vetMonthStats(monthEl.value);
  const fs = vetMonthFarmStats(monthEl.value);
  document.getElementById('vettrip-summary').textContent =
    `${vetMonthLabel(monthEl.value)} 출장일수·농가수 ${days}(방문일수 ${days}일, 방문 ${count}건, 서로 다른 농가 ${fs.farms}곳) · 총 두수 ${fs.scaleSum.toLocaleString()}` +
    (fs.fromFarm ? ` (사육두수 빈 기록 ${fs.fromFarm}농가는 농장 정보의 입추수수로 계산)` : '') +
    (fs.missing ? ` · ⚠️ 사육두수 없는 농가 ${fs.missing}곳` : '') + ' — 내용은 입력대장에서 가져옵니다(농가수는 출장일수와 같게, 총 두수는 농가별 합산).';
  renderVetSavedPanel('trip', monthEl.value);
}

function buildVetTripHtml(ym) {
  const S = VT_SCALE;
  const o = vetOfficeInfo();
  // 출장일수 = 방문한 날짜 수(여비청구서의 근무일수와 같은 값), 농가수 = 출장일수와 같은 값
  // (근무상황보고서의 "예찰 횟수 = 예찰 농가수 = 방문일수"와 같은 규칙 — 같은 농가를 여러 번 가도 출장 1일 = 1농가로 센다).
  // 예찰수수·총 두수는 근무상황보고서와 같은 농가 기준(vetMonthFarmStats). 아래 출장내역 표의 합계 줄은
  // 표에 찍힌 방문별 검진두수를 그대로 더한 값이라(표가 맞아떨어지게) 방문 기준으로 둔다.
  const { list, count, days, scaleSum } = vetMonthStats(ym);
  const fs = vetMonthFarmStats(ym);
  const [y, m] = ym.split('-').map(Number);
  const pad = n => String(n).padStart(2, '0');
  const last = new Date(y, m, 0).getDate();
  const monthStart = `${y}-${pad(m)}-01`, monthEnd = `${y}-${pad(m)}-${pad(last)}`;
  const widths = VT_COL_CHARS.map(c => Math.round(c * 7 * S));
  const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const num = v => (v == null || v === '' ? '' : Number(v).toLocaleString());
  const clinic = o.clinicName || '대한동물병원', vet = o.vetName || '최동명', license = o.licenseNo || '8433';
  // 셀: [열 수, 행 수, 글, 테두리(lrtb), 가로, 글자크기, 굵게, 세로]
  const td = (span, rowspan, text, bd = '', ha = '', sz = 11, bold = 0, va = 'm', raw = false) => {
    const style = [
      bd.includes('l') ? 'border-left:0.75pt solid #000' : '', bd.includes('r') ? 'border-right:0.75pt solid #000' : '',
      bd.includes('t') ? 'border-top:0.75pt solid #000' : '', bd.includes('b') ? 'border-bottom:0.75pt solid #000' : '',
      ha ? `text-align:${{ c: 'center', l: 'left', r: 'right' }[ha]}` : '', `vertical-align:${va === 'm' ? 'middle' : 'bottom'}`,
      `font-size:${(sz * S).toFixed(2)}pt`, bold ? 'font-weight:700' : '',
    ].filter(Boolean).join(';');
    return `<td${span > 1 ? ` colspan="${span}"` : ''}${rowspan > 1 ? ` rowspan="${rowspan}"` : ''} style="${style}">${raw ? text : esc(text)}</td>`;
  };
  const tr = (h, cells) => `<tr style="height:${(h * S).toFixed(2)}pt">${cells}</tr>`;
  const B = 'lrtb';

  const dataRows = Array.from({ length: Math.max(VT_MIN_ROWS, list.length) }, (_, i) => {
    const e = list[i];
    return tr(22.15, e
      ? td(1, 1, i + 1, B, 'c') + td(1, 1, e.owner, B, 'c') + td(1, 1, e.address, B, 'l') + td(1, 1, e.species, B, 'c') +
        td(1, 1, e.species, B, 'c') + td(1, 1, `${Number(e.visitDate.slice(5, 7))}/${Number(e.visitDate.slice(8, 10))}`, B, 'c') +
        td(1, 1, e.content, B, 'l') + td(1, 1, num(e.scale), B, 'r')
      : td(1, 1, '', B) .repeat(8));
  }).join('');

  const rows = [
    tr(7.5, td(8, 1, '')),
    tr(31.5, td(8, 1, '공수의 여비 지원사업 근무보고  (공수의→시군)', '', 'c', 20, 1)),
    tr(15.75, td(5, 1, '') + td(1, 1, '발   신 :', '', '') + td(1, 1, `${clinic} ${vet} `, '', '') + td(1, 1, '(인)', '', '')),
    tr(19.5, td(5, 1, '') + td(1, 1, '제출일자 :', '', '', 11, 0, 'b') + td(2, 1, monthEnd.replace(/-/g, '/'), '', 'l', 12, 0, 'b')),
    tr(19.5, td(8, 1, '1. 근무상황', '', '', 11, 0, 'b')),
    tr(19.5, td(3, 1, '공수의', B, 'c') + td(1, 2, '담당지역', B, 'c') + td(2, 1, '검진,살처분,출장내역', B, 'c', 9) + td(2, 2, '비고(예찰수수)', B, 'c')),
    tr(19.5, td(2, 1, '동물병원', B, 'c') + td(1, 1, '성명/면허번호', B, 'c') + td(1, 1, '출장일수', B, 'c', 10) + td(1, 1, '농가수', B, 'c')),
    tr(19.5, td(2, 1, clinic, B, 'c') + td(1, 1, `${vet}/${license}`, B, 'c') + td(1, 1, '파주전역', B, 'c') + td(1, 1, `${days}일`, B, 'c') + td(1, 1, days, B, 'c') + td(2, 1, num(fs.scaleSum), B, 'c')),
    tr(19.5, td(8, 1, '2. 농가별 출장내역', '', '', 11, 0, 'b')),
    tr(19.5, td(1, 1, '기간', B, 'c', 11, 1) + td(3, 1, `${monthStart} ~ ${monthEnd}`, B, 'c', 11, 1) + td(1, 1, '출장일수', B, 'c', 11, 1) + td(3, 1, days, B, 'c', 11, 1)),
    tr(19.5, td(1, 1, '농가수', B, 'c', 11, 1) + td(3, 1, `${days} 농가`, B, 'c', 11, 1) + td(1, 1, '총 두수', B, 'c', 11, 1) + td(3, 1, num(fs.scaleSum), B, 'c', 11, 1)),
    tr(19.5, td(8, 1, '농가검진, 살처분 출장내역', B, 'c')),
    tr(22.15, ['번호', '축주명', '지역(주소)', '축종', '품종', '출장일', '근무내용', '검진두수'].map(t => td(1, 1, t, B, 'c')).join('')),
    dataRows,
    tr(22.15, td(5, 1, '합    계', B, 'c') + td(1, 1, `${days}일`, B, 'c') + td(1, 1, '', B, 'c') + td(1, 1, num(scaleSum), B, 'r', 10)),
    tr(7.5, td(8, 1, '')),
  ].join('');

  const stampLeft = widths.slice(0, 6).reduce((t, w) => t + w, 0) + 1455420 / 9525 * S;
  const stampSize = 1440180 / 9525 * S;
  return `
  <div class="print-page vt-page">
    <div class="vt-sheet" style="width:${widths.reduce((t, w) => t + w, 0)}px">
      <table class="vt-table"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join('')}</colgroup>${rows}</table>
      <img class="vt-stamp" src="img/vet-stamp-blue.png" alt="" style="left:${stampLeft.toFixed(1)}px;top:0;width:${stampSize.toFixed(1)}px;height:${stampSize.toFixed(1)}px">
    </div>
  </div>`;
}

async function printVetTrip() {
  const ym = document.getElementById('vettrip-month').value || vetDefaultYm();
  if (!vetMonthStats(ym).count) { alert('선택한 달에 방문 기록이 없습니다.'); return; }
  const html = buildVetTripHtml(ym);
  document.getElementById('print-area').innerHTML = html;
  await vetSaveReport(ym, 'trip', html, {});
  setTimeout(() => window.print(), 200);
}

// ─── 일자별 근무내용 (방문일마다 한 장 + 관련자료 사진) ────────────────────────
// 첨부 「일자별근무.xlsx」의 한 쪽을 옮긴 서식: 상단 박스(방문일·농장주·주소·축종·규모·내용)는 입력대장에서
// 오고, [관련자료]에는 그날 올려 둔 사진이 올린 순서대로 들어간다. 사진은 진료기록 부검사진과 같은 비공개
// 버킷(necropsy-photos)의 vet-daily/<기록id>/ 아래에 올리고 경로 순서를 vet_report_entries.photos에 둔다.
// (원본 엑셀의 "검사증명서(가금류 이동 승인서)" 칸은 이동승인서 발급 메뉴와 겹치고 외부 파일 링크가 깨져 있어
// 옮기지 않았다.)
const VY_BUCKET = 'necropsy-photos';
const VY_FIRST_PAGE_PHOTOS = 4;
const VY_NEXT_PAGE_PHOTOS = 6;
const VY_COL_CHARS = [6.71, 6.43, 6.43, 6.43, 6.43, 6.43, 6.43, 6.43, 6.43, 6.43, 6.43];
let vetDailySelectedIds = new Set();
let vetPhotoEntryId = null;
let vetPhotoUrlCache = {};     // 저장소 경로 → 임시 보기 주소

function toggleVetDailySelectAll(checked) {
  const ids = vetEntriesForYm(document.getElementById('vetdaily-month').value).map(e => e.id);
  vetDailySelectedIds = checked ? new Set(ids) : new Set();
  renderVetDaily();
}
function toggleVetDailySelect(id, checked) {
  if (checked) vetDailySelectedIds.add(id); else vetDailySelectedIds.delete(id);
  renderVetDaily();
}

function renderVetDaily() {
  const monthEl = document.getElementById('vetdaily-month');
  if (!monthEl.value) monthEl.value = vetDefaultYm();
  const list = vetEntriesForYm(monthEl.value);
  const liveIds = new Set(list.map(e => e.id));
  renderVetSavedPanel('daily', monthEl.value);
  vetDailySelectedIds.forEach(id => { if (!liveIds.has(id)) vetDailySelectedIds.delete(id); });
  document.getElementById('vetdaily-print-btn').disabled = vetDailySelectedIds.size === 0;
  const dailyPdfBtn = document.getElementById('vetdaily-pdf-btn');
  if (dailyPdfBtn) dailyPdfBtn.disabled = vetDailySelectedIds.size === 0;
  const tbody = document.getElementById('vetdaily-tbody');
  const empty = document.getElementById('vetdaily-empty');
  const checkAll = document.getElementById('vetdaily-check-all');
  if (!list.length) { tbody.innerHTML = ''; empty.style.display = ''; if (checkAll) checkAll.checked = false; return; }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(e => vetDailySelectedIds.has(e.id));
  vetDailyPermitNote(list);
  const esc = t => (typeof mpEscapeHtml === 'function' ? mpEscapeHtml(t) : String(t ?? ''));
  const carriers = [...new Set(load('carriers').map(c => c.name).filter(Boolean))];
  const nameList = document.getElementById('vetdaily-carrier-list');
  if (nameList) nameList.innerHTML = carriers.map(n => `<option value="${esc(n)}">`).join('');
  const photoCell = e => (e.photos || []).length ? `📷 ${(e.photos || []).length}장` : '<span class="text-muted">사진 없음</span>';
  const permitCell = e => {
    const { mp, issued } = vetPermitForEntry(e);
    const inp = 'padding:4px 6px;border:1.5px solid var(--border);border-radius:6px;font-size:12px;font-family:inherit;background:var(--bg-card);color:inherit';
    return `<div style="font-size:12px;margin-bottom:4px">📄 이동승인서 자동${issued ? ' <span class="text-muted">(발급본 내용)</span>' : ''}</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
        <input id="vyc-name-${e.id}" list="vetdaily-carrier-list" autocomplete="off" placeholder="${esc(issued?.carrierName || '운송인 성명')}" value="${esc(e.carrierName || '')}" onchange="onVetDailyCarrierName('${e.id}')" style="${inp};width:96px">
        <input id="vyc-veh-${e.id}" list="vyc-vlist-${e.id}" autocomplete="off" placeholder="${esc(issued?.vehicleNo || '차량번호')}" value="${esc(e.vehicleNo || '')}" onchange="saveVetDailyCarrier('${e.id}')" style="${inp};width:110px">
        <datalist id="vyc-vlist-${e.id}"></datalist>
        <span id="vyc-st-${e.id}" style="font-size:11px;color:var(--text-secondary)"></span>
      </div>
      ${(e.photos || []).length ? `<div style="font-size:11px;margin-top:2px">${photoCell(e)} (다음 장에 이어서)</div>` : ''}`;
  };
  tbody.innerHTML = list.map(e => `
    <tr>
      <td style="text-align:center"><input type="checkbox" ${vetDailySelectedIds.has(e.id) ? 'checked' : ''} onchange="toggleVetDailySelect('${e.id}', this.checked)"></td>
      <td>${e.visitDate}</td>
      <td><strong>${e.owner || '-'}</strong><div style="font-size:11px;color:var(--text-secondary)">${e.farmName || ''}</div></td>
      <td>${e.content || '-'}</td>
      <td>${vetIsPermitEntry(e) ? permitCell(e) : photoCell(e)}</td>
      <td><div class="flex-gap">
        <button class="btn btn-outline btn-sm" onclick="openVetPhotoModal('${e.id}')">📷 사진</button>
        <button class="btn btn-primary btn-sm" onclick="printVetDaily(['${e.id}'])">🖨️ 인쇄</button>
        <button class="btn btn-outline btn-sm" onclick="pdfFromPrint(this, '일자별근무내용_${e.visitDate}', printVetDaily, ['${e.id}'])" title="PDF 파일로 바로 저장">📥 PDF</button>
      </div></td>
    </tr>`).join('');
}

// ── 사진 올리기 ──
// 휴대폰 사진은 한 장이 수 MB라 그대로 올리면 느리고 인쇄가 무거워진다. 긴 변 1600px·JPEG로 줄여 올린다
// (EXIF 방향은 createImageBitmap이 반영). 줄이지 못하는 형식이면 원본 그대로 올린다.
async function vetResizeImage(file, maxDim = 1600) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
    return blob || file;
  } catch (e) { return file; }
}

async function vetPhotoUrls(paths) {
  const need = paths.filter(p => !vetPhotoUrlCache[p]);
  if (need.length) {
    try {
      const { data, error } = await sb.storage.from(VY_BUCKET).createSignedUrls(need, 3600);
      if (!error && data) data.forEach(d => { if (d.signedUrl && d.path) vetPhotoUrlCache[d.path] = d.signedUrl; });
    } catch (e) { /* 못 불러온 사진은 칸이 비어 보인다 */ }
  }
  return Object.fromEntries(paths.map(p => [p, vetPhotoUrlCache[p] || null]));
}

function vetPhotoEntry() { return load('vetReportEntries').find(e => e.id === vetPhotoEntryId); }

async function openVetPhotoModal(id) {
  vetPhotoEntryId = id;
  const e = vetPhotoEntry();
  if (!e) return;
  document.getElementById('vetphoto-title').textContent = `관련자료 사진 — ${e.visitDate} ${vetEntryView(e).owner || ''}`;
  document.getElementById('vetphoto-status').textContent = '';
  openModal('modal-vet-photos');
  await renderVetPhotoGrid();
}

async function renderVetPhotoGrid() {
  const e = vetPhotoEntry();
  const grid = document.getElementById('vetphoto-grid');
  if (!e) return;
  const photos = e.photos || [];
  if (!photos.length) { grid.innerHTML = '<div class="text-muted">아직 올린 사진이 없습니다. "사진 추가"로 올려주세요.</div>'; return; }
  const urls = await vetPhotoUrls(photos);
  const btn = 'style="border:none;background:rgba(0,0,0,.55);color:#fff;border-radius:4px;padding:2px 7px;cursor:pointer;font-size:12px"';
  grid.innerHTML = photos.map((p, i) => `
    <div style="width:160px">
      <div style="position:relative;width:160px;height:120px;background:#f1f3f5;border-radius:6px;overflow:hidden">
        ${urls[p] ? `<img src="${urls[p]}" style="width:100%;height:100%;object-fit:cover">` : '<div class="text-muted" style="padding:44px 0;text-align:center;font-size:12px">불러오는 중...</div>'}
        <span style="position:absolute;top:4px;left:4px;background:#1a2744;color:#fff;border-radius:10px;padding:1px 8px;font-size:12px;font-weight:700">${i + 1}</span>
      </div>
      <div class="flex-gap" style="justify-content:center;margin-top:5px">
        <button type="button" ${btn} onclick="moveVetPhoto(${i}, -1)" ${i === 0 ? 'disabled' : ''}>◀</button>
        <button type="button" ${btn} onclick="moveVetPhoto(${i}, 1)" ${i === photos.length - 1 ? 'disabled' : ''}>▶</button>
        <button type="button" ${btn} onclick="removeVetPhoto(${i})">✕</button>
      </div>
    </div>`).join('');
}

async function saveVetPhotos(list) {
  const e = vetPhotoEntry();
  await updateRow('vetReportEntries', e.id, { ...e, photos: list });
  await renderVetPhotoGrid();
  renderVetDaily();
}

async function onVetPhotoFiles(input) {
  const files = [...input.files];
  input.value = '';
  const e = vetPhotoEntry();
  if (!files.length || !e) return;
  const status = document.getElementById('vetphoto-status');
  const uploaded = [];
  let failed = 0;
  for (let i = 0; i < files.length; i++) {   // 고른 순서대로 차례로 올려서 순서가 유지된다
    status.textContent = `올리는 중 ${i + 1}/${files.length}...`;
    try {
      const blob = await vetResizeImage(files[i]);
      const base = sanitizeFileNameForStorage(files[i].name).replace(/\.[^.]*$/, '');
      const path = `vet-daily/${e.id}/${Date.now()}_${i}_${base}.jpg`;
      const { error } = await sb.storage.from(VY_BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg' });
      if (error) throw error;
      uploaded.push(path);
    } catch (err) { failed++; console.warn('관련자료 사진 업로드 실패', err); }
  }
  if (uploaded.length) {
    try { await saveVetPhotos([...(vetPhotoEntry().photos || []), ...uploaded]); }
    catch (err) { alert('사진은 올렸지만 목록 저장에 실패했습니다: ' + err.message); }
  }
  status.textContent = failed ? `${uploaded.length}장 올림, ${failed}장 실패` : `${uploaded.length}장 올렸습니다.`;
}

async function moveVetPhoto(i, dir) {
  const list = [...(vetPhotoEntry().photos || [])];
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  try { await saveVetPhotos(list); } catch (e) { alert('순서 저장 실패: ' + e.message); }
}

async function removeVetPhoto(i) {
  const list = [...(vetPhotoEntry().photos || [])];
  if (!confirm(`${i + 1}번 사진을 지울까요?`)) return;
  const [gone] = list.splice(i, 1);
  try { await saveVetPhotos(list); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  if (load('vetReportEntries').some(x => (x.photos || []).includes(gone))) return;   // 다른 날짜도 같이 쓰는 사진(일괄 올리기)
  try { await sb.storage.from(VY_BUCKET).remove([gone]); } catch (e) { /* 파일이 남아도 목록에서는 빠졌다 */ }
}

// ── 사진 일괄 올리기 ──
// 한 달 치 사진을 한 번에 골라 예찰내용 종류별로 날짜마다 나눠 넣는다.
//  · 간이키트 검사·음성(예: "AI진단키트 검사 -음성"): 키트 사진은 날마다 비슷하므로 섞어서 무작위로 나눈다.
//    사진이 날짜보다 적으면 다시 섞어 돌려 쓴다(같은 파일을 여러 날이 함께 가리킨다).
//  · 질병예찰(예: "질병예찰 - 정상"): 파일 이름(촬영 순서) 순으로 정렬해 방문일 순서대로 차례로 넣는다.
//    사진이 날짜보다 많으면 앞에서부터 고르게 몇 장씩 묶어 넣는다.
// 대상은 선택한 달의 해당 종류 기록이며, 체크한 줄이 있으면 그중에서만 고른다. 이미 사진이 있는 날은 건너뛴다.
const VY_BULK = {
  kit: { label: '간이키트 검사·음성', match: c => /키트/.test(c) && /음성/.test(c), mode: 'random' },
  patrol: { label: '질병예찰', match: c => /예찰/.test(c) && !/키트/.test(c), mode: 'sequential' },
};

function vetDailyBulkTargets(kind) {
  const list = vetEntriesForYm(document.getElementById('vetdaily-month').value)
    .filter(e => VY_BULK[kind].match(String(e.content || '')))
    .sort((a, b) => (a.visitDate || '').localeCompare(b.visitDate || ''));
  const checked = list.filter(e => vetDailySelectedIds.has(e.id));
  return checked.length ? checked : list;
}

function vetShuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// 사진 n장을 기록 m건에 나눈 결과(기록 순서대로 사진 번호 배열)를 돌려준다.
function vetBulkPlan(mode, n, m) {
  const plan = Array.from({ length: m }, () => []);
  if (!n || !m) return plan;
  if (mode === 'random') {
    // 섞은 사진을 한 바퀴씩 돌려 날짜에 하나씩 준다: 사진이 많으면 모두 쓰이고, 적으면 다시 섞어 재사용한다.
    const days = vetShuffle([...Array(m).keys()]);
    let deck = [];
    for (let k = 0; k < Math.max(n, m); k++) {
      if (!deck.length) deck = vetShuffle([...Array(n).keys()]);
      plan[days[k % m]].push(deck.pop());
    }
  } else {
    // 차례대로: 사진이 날짜보다 적으면 앞 날짜부터 한 장씩, 많으면 연속된 묶음으로 고르게 나눈다.
    if (n <= m) for (let k = 0; k < n; k++) plan[k].push(k);
    else for (let d = 0, k = 0; d < m; d++) {
      const size = Math.floor(n / m) + (d < n % m ? 1 : 0);
      for (let t = 0; t < size; t++) plan[d].push(k++);
    }
  }
  return plan;
}

function openVetDailyBulk(kind) {
  const all = vetDailyBulkTargets(kind);
  if (!all.length) {
    alert(`선택한 달에 예찰내용이 「${VY_BULK[kind].label}」인 기록이 없습니다.\n입력대장의 예찰내용을 확인해 주세요.`);
    return;
  }
  document.getElementById('vetdaily-bulk-file').dataset.kind = kind;
  document.getElementById('vetdaily-bulk-file').click();
}

async function onVetDailyBulkFiles(input) {
  const kind = input.dataset.kind;
  const cfg = VY_BULK[kind];
  const collator = new Intl.Collator('ko', { numeric: true });
  const files = [...input.files].sort((a, b) => collator.compare(a.name, b.name));
  input.value = '';
  if (!files.length || !cfg) return;
  const all = vetDailyBulkTargets(kind);
  let targets = all.filter(e => !(e.photos || []).length);
  const skipped = all.length - targets.length;
  if (!targets.length) {
    if (!confirm(`「${cfg.label}」 기록 ${all.length}건에 모두 이미 사진이 있습니다.\n기존 사진 뒤에 추가할까요?`)) return;
    targets = all;
  }
  const n = files.length, m = targets.length;
  const how = cfg.mode === 'random'
    ? `무작위로 나눠 넣습니다${n < m ? ` (사진이 날짜보다 적어 같은 사진이 여러 날에 들어갑니다)` : ''}`
    : `파일 이름 순서대로 방문일 순서에 맞춰 차례로 넣습니다${n < m ? ` (앞쪽 ${n}일에만 들어가고 나머지 ${m - n}일은 비어 있습니다)` : ''}`;
  if (!confirm(`「${cfg.label}」 ${m}일에 사진 ${n}장을 ${how}.${skipped && targets !== all ? `\n이미 사진이 있는 ${skipped}일은 건너뜁니다.` : ''}\n계속할까요?`)) return;

  const status = document.getElementById('vetdaily-bulk-status');
  const paths = [];
  let failed = 0;
  for (let i = 0; i < n; i++) {
    status.textContent = `사진 올리는 중 ${i + 1}/${n}...`;
    try {
      const blob = await vetResizeImage(files[i]);
      const base = sanitizeFileNameForStorage(files[i].name).replace(/\.[^.]*$/, '');
      const path = `vet-daily/bulk-${kind}/${Date.now()}_${i}_${base}.jpg`;
      const { error } = await sb.storage.from(VY_BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg' });
      if (error) throw error;
      paths.push(path);
    } catch (err) { failed++; console.warn('관련자료 사진 일괄 업로드 실패', err); }
  }
  if (!paths.length) { status.textContent = ''; alert('사진을 하나도 올리지 못했습니다. 인터넷 연결을 확인해 주세요.'); return; }
  const plan = vetBulkPlan(cfg.mode, paths.length, m);
  let saved = 0, saveFailed = 0;
  for (let d = 0; d < m; d++) {
    if (!plan[d].length) continue;
    status.textContent = `날짜별로 저장 중 ${d + 1}/${m}...`;
    const cur = load('vetReportEntries').find(e => e.id === targets[d].id) || targets[d];
    try { await updateRow('vetReportEntries', cur.id, { ...cur, photos: [...(cur.photos || []), ...plan[d].map(k => paths[k])] }); saved++; }
    catch (err) { saveFailed++; console.warn('관련자료 사진 목록 저장 실패', err); }
  }
  renderVetDaily();
  status.textContent = `「${cfg.label}」 ${saved}일에 사진 ${paths.length}장을 넣었습니다.` +
    (failed ? ` (올리기 실패 ${failed}장)` : '') + (saveFailed ? ` (저장 실패 ${saveFailed}일)` : '');
}

// ── 이동승인서 발급일의 관련자료 ──
// 예찰내용이 "이동승인서 발급"이면 관련자료 자리에 이동승인서(검사증명서) 서식을 넣는다(원본 엑셀과 같은 배치).
//  · 그날 그 농장에 실제로 발급한 이동승인서가 있으면 그 내용을 그대로 쓴다.
//  · 없으면 농장 등록 정보로 채운다: 농장명·주소·사육두수·대표자·생년월일·전화·축종, 품종(계군 입추 정보),
//    임상관찰 정상·정밀검사 음성, 시료채취일 = 방문일 전날(주말·공휴일이면 직전 평일), 반출일 = 방문일,
//    출하 칸 = 사육두수(원본 엑셀과 같음).
//  · 운송인 성명·차량번호는 목록에서 날짜마다 직접 입력한다(입력값이 있으면 발급본 값보다 우선).
const VY_PERMIT_RE = /이동\s*승인/;
function vetIsPermitEntry(e) { return VY_PERMIT_RE.test(String(e?.content || '')); }

function vetIssuedPermitFor(e) {
  return load('movePermits')
    .filter(m => m.issueDate === e.visitDate &&
      (e.farmId ? m.farmId === e.farmId : (!m.farmId && vetNormKey(m.owner) && vetNormKey(m.owner) === vetNormKey(e.owner))))
    .sort((a, b) => (a.docNoSerial ?? 0) - (b.docNoSerial ?? 0))[0] || null;
}

function vetPermitForEntry(e) {   // e는 vetEntryView()를 거친 기록
  const issued = vetIssuedPermitFor(e);
  const farm = e.farmId ? load('farms').find(f => f.id === e.farmId) : null;
  const base = issued ? { ...issued } : {
    formType: 'general', issueDate: e.visitDate, releaseDate: e.visitDate,
    farmName: e.farmName || '', address: e.address || '', headCount: e.scale ?? null,
    owner: e.owner || '', ownerBirth: farm?.owner_birth ? String(farm.owner_birth).replace(/-/g, '').slice(2) : '',
    phone: farm?.phone || '', clinicalSigns: [], clinicalResult: '정상',
    samplingDate: typeof mpSamplingDateFor === 'function' ? mpSamplingDateFor(e.visitDate) : '',
    testResult: '음성', shipTo: e.scale != null && e.scale !== '' ? Number(e.scale).toLocaleString() : '',
    species: e.species || '', breed: mpBreedFor(e.species, farm?.id || null),
    ageLabel: '', carrierName: '', vehicleNo: '',
  };
  if (e.carrierName) base.carrierName = e.carrierName;
  if (e.vehicleNo) base.vehicleNo = e.vehicleNo;
  return { mp: base, issued };
}

function vetDailyPermitNote(list) {
  const el = document.getElementById('vetdaily-permit-note');
  if (!el) return;
  const permits = list.filter(vetIsPermitEntry);
  if (!permits.length) { el.textContent = ''; return; }
  const raw = load('vetReportEntries');
  const noColumn = raw.length > 0 && raw.every(e => e.carrierName === undefined);
  const missing = permits.filter(e => { const { mp } = vetPermitForEntry(e); return !mp.carrierName || !mp.vehicleNo; }).length;
  el.innerHTML = `📄 이 달 이동승인서 발급 ${permits.length}일 — 관련자료에 이동승인서 서식이 자동으로 들어갑니다. ` +
    (noColumn
      ? '<strong style="color:var(--red)">운송인 성명·차량번호를 저장하려면 supabase/schema.sql을 한 번 다시 실행해야 합니다.</strong>'
      : missing ? `<strong style="color:var(--red)">운송인·차량번호 미입력 ${missing}일</strong> (비워 두면 그 칸이 빈칸으로 인쇄됩니다)` : '운송인·차량번호 모두 입력됨');
}

// 성명을 고르면 운송인 명단(이동승인서 발급에서 쌓인 목록)에 차량이 하나뿐일 때 차량번호를 채운다.
function onVetDailyCarrierName(id) {
  const name = document.getElementById(`vyc-name-${id}`).value.trim();
  const veh = document.getElementById(`vyc-veh-${id}`);
  const hits = typeof mpCarriersByName === 'function' ? mpCarriersByName(name).filter(c => c.vehicleNo) : [];
  document.getElementById(`vyc-vlist-${id}`).innerHTML = hits.map(c => `<option value="${mpEscapeHtml(c.vehicleNo)}">`).join('');
  if (!veh.value.trim() && hits.length === 1) veh.value = hits[0].vehicleNo;
  return saveVetDailyCarrier(id);
}

async function saveVetDailyCarrier(id) {
  const e = load('vetReportEntries').find(x => x.id === id);
  const st = document.getElementById(`vyc-st-${id}`);
  if (!e) return;
  const carrierName = document.getElementById(`vyc-name-${id}`).value.trim();
  const vehicleNo = document.getElementById(`vyc-veh-${id}`).value.trim();
  if ((e.carrierName || '') === carrierName && (e.vehicleNo || '') === vehicleNo) return;
  if (st) st.textContent = '저장 중...';
  try { await updateRow('vetReportEntries', id, { ...e, carrierName, vehicleNo }); }
  catch (err) {
    if (st) st.textContent = '';
    const noCol = /carrier_name|vehicle_no|column/i.test(err.message || '');
    alert(noCol ? '운송인 성명·차량번호 칸이 아직 DB에 없습니다.\nSupabase에서 supabase/schema.sql을 한 번 다시 실행한 뒤 입력해 주세요.\n(' + err.message + ')'
      : '저장 실패: ' + err.message);
    return;
  }
  if (st) { st.textContent = '✓ 저장됨'; setTimeout(() => { if (st.textContent === '✓ 저장됨') st.textContent = ''; }, 2500); }
  if (carrierName && typeof rememberMpCarrier === 'function') rememberMpCarrier(carrierName, vehicleNo, '');
  vetDailyPermitNote(vetEntriesForYm(document.getElementById('vetdaily-month').value));
}

// ── 인쇄 ──
function buildVetDailyHtml(e, urls) {
  const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const widths = VY_COL_CHARS.map(c => Math.round(c * 7));
  const photos = (e.photos || []).map(p => urls[p]).filter(Boolean);
  const permit = vetIsPermitEntry(e) ? vetPermitForEntry(e).mp : null;
  // 이동승인서 날은 첫 장 관련자료 자리를 서식이 차지하고, 올린 사진이 있으면 다음 장부터 이어 붙인다.
  const firstN = permit ? 0 : VY_FIRST_PAGE_PHOTOS;
  const chunks = [photos.slice(0, firstN)];
  for (let i = firstN; i < photos.length; i += VY_NEXT_PAGE_PHOTOS) chunks.push(photos.slice(i, i + VY_NEXT_PAGE_PHOTOS));
  const rowsDef = [['방문일 :', e.visitDate || ''], ['농장주 :', e.owner || ''], ['주   소 :', e.address || ''],
    ['축   종 :', e.species || ''], ['규   모 :', e.scale != null ? Number(e.scale).toLocaleString() : ''], ['내   용 :', e.content || '']];
  const box = `<table class="vy-box"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join('')}</colgroup>` +
    rowsDef.map(([l, v]) => `<tr><td colspan="2" class="lbl">${esc(l)}</td><td colspan="9" class="val">${esc(v)}</td></tr>`).join('') + '</table>';
  const grid = (list, first) => {
    const n = list.length;
    const cols = n <= 1 || (first && n === 2) ? 1 : 2;
    const rows = first ? (n <= 1 ? 1 : n === 2 ? 2 : 2) : 3;
    const height = first ? '185mm' : '235mm';
    return `<div class="vy-grid" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);height:${height}">` +
      list.map(u => `<div class="vy-cell"><img src="${u}" alt=""></div>`).join('') + '</div>';
  };
  return chunks.map((list, i) => `
  <div class="print-page vy-page">
    <div class="vy-sheet">
      ${i === 0 ? box : ''}
      <div class="vy-head">[관련자료]${i > 0 ? ' (계속)' : ''}</div>
      ${i === 0 && permit ? `<div class="vy-permit">${buildMovePermitFrameHtml(permit)}</div>`
        : list.length || i === 0 ? grid(list, i === 0) : ''}
    </div>
  </div>`).join('');
}

async function printVetDaily(ids) {
  const entries = load('vetReportEntries').filter(e => ids.includes(e.id)).map(e => vetEntryView(e)).sort((a, b) => a.visitDate.localeCompare(b.visitDate));
  if (!entries.length) { alert('인쇄할 방문 기록이 없습니다.'); return; }
  const paths = entries.flatMap(e => e.photos || []);
  const urls = await vetPhotoUrls(paths);
  document.getElementById('print-area').innerHTML = entries.map(e => buildVetDailyHtml(e, urls)).join('');
  // 저장본에는 만료되는 임시 주소 대신 사진 경로를 적어 두고, 불러올 때 새 주소로 바꾼다.
  const placeholders = Object.fromEntries(paths.map(p => [p, VET_SAVED_PHOTO_PREFIX + p]));
  const ym = document.getElementById('vetdaily-month').value || vetDefaultYm();
  await vetSaveReport(ym, 'daily', entries.map(e => buildVetDailyHtml(e, placeholders)).join(''),
    { note: `${entries.length}일`, ...vetSavedScopeMeta(ym, entries) });
  // 사진이 다 불려온 뒤에 인쇄 창을 연다(안 그러면 빈 칸으로 인쇄된다).
  const imgs = [...document.querySelectorAll('#print-area img')];
  await Promise.race([
    Promise.all(imgs.map(img => (img.complete ? null : new Promise(res => { img.onload = img.onerror = res; })))),
    new Promise(res => setTimeout(res, 20000)),
  ]);
  setTimeout(() => window.print(), 200);
}

function printSelectedVetDaily() {
  if (!vetDailySelectedIds.size) { alert('인쇄할 방문일을 먼저 체크해주세요.'); return; }
  return printVetDaily([...vetDailySelectedIds]);
}

function printAllVetDaily() {
  const list = vetEntriesForYm(document.getElementById('vetdaily-month').value || vetDefaultYm());
  if (!list.length) { alert('선택한 달에 방문 기록이 없습니다.'); return; }
  return printVetDaily(list.map(e => e.id));
}

// ─── 월별 보고서 저장/불러오기 ───────────────────────────────────────────────
// 근무상황보고서·예찰내역·예찰일지·출장일지·일자별 근무내용(청구서 제외)은 인쇄할 때마다
// 그 달의 완성된 보고서를 vet_saved_reports에 (년월, 종류)별로 한 벌씩 저장한다. 다음에 그 달을 고르면
// "저장본 불러와 인쇄"로 제출했던 모습 그대로 다시 뽑을 수 있다(입력대장이나 사무실 정보가 나중에
// 바뀌어도 저장본은 그대로). 인쇄 본문(html)은 용량이 커서 부팅 때 읽는 목록에는 싣지 않고,
// 불러올 때만 따로 가져온다(js/supabaseClient.js의 vetSavedReports.columns).
const VET_SAVED_KINDS = {
  work: '근무상황보고서', patrol: '예찰내역', diary: '예찰일지', trip: '출장일지', daily: '일자별 근무내용',
};
const VET_SAVED_PHOTO_PREFIX = 'vetphoto:'; // 일자별 근무내용의 사진: 임시 주소는 만료되므로 경로를 적어 두고 불러올 때 새로 받는다

function vetSavedFor(ym, kind) {
  return load('vetSavedReports').find(r => r.ym === ym && r.kind === kind) || null;
}

async function vetSaveReport(ym, kind, html, meta) {
  try {
    const prev = vetSavedFor(ym, kind);
    const data = { ym, kind, html, meta: meta || {}, savedByEmail: await currentUserEmail() };
    if (prev) await updateRow('vetSavedReports', prev.id, data);
    else await insertRow('vetSavedReports', data);
  } catch (e) {
    console.warn('[farm-pro] 월별 보고서 저장 실패(인쇄는 계속됨):', e);
    alert('이 달 보고서를 저장하지 못했습니다(인쇄는 계속합니다).\n' + e.message);
  }
  renderVetSavedPanel(kind, ym);
}

function renderVetSavedPanel(kind, ym) {
  const box = document.getElementById(`vet-saved-${kind}`);
  if (!box) return;
  const saved = ym ? vetSavedFor(ym, kind) : null;
  const when = saved?.updatedAt ? new Date(saved.updatedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  box.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:8px 12px;border:1px dashed var(--border);border-radius:6px;font-size:13px';
  box.innerHTML = saved
    ? `<span>💾 ${vetMonthLabel(ym)} ${VET_SAVED_KINDS[kind]} 저장본 — ${when}${saved.meta?.note ? ` · ${saved.meta.note}` : ''}</span>
       <button class="btn btn-outline btn-sm" onclick="openVetSaved('${kind}', '${ym}')">저장본 불러와 인쇄</button>
       <button class="btn btn-danger btn-sm" onclick="deleteVetSaved('${kind}', '${ym}')">저장본 삭제</button>`
    : `<span class="text-muted">💾 ${vetMonthLabel(ym)} ${VET_SAVED_KINDS[kind]} 저장본 없음 — 인쇄하면 이 달 보고서가 자동으로 저장됩니다.</span>`;
}

async function openVetSaved(kind, ym) {
  const saved = vetSavedFor(ym, kind);
  if (!saved) { alert('저장본이 없습니다.'); return; }
  let html;
  try {
    const { data, error } = await sb.from('vet_saved_reports').select('html').eq('id', saved.id).single();
    if (error) throw error;
    html = data.html;
  } catch (e) { alert('저장본을 불러오지 못했습니다: ' + e.message); return; }
  let diff = null;
  try { diff = vetSavedDiff(kind, ym, saved, html); }
  catch (e) { console.warn('[farm-pro] 저장본 비교 실패(저장본을 그대로 엽니다):', e); }
  if (diff && !diff.same) { vetShowSavedDiff(kind, ym, saved, html, diff); return; }
  return vetPrintSavedHtml(html);
}

// ── 저장본이 지금 내용과 다른지 ──
// 저장본은 인쇄할 때의 모습 그대로 남는다. 그 뒤 입력대장·농장 정보를 고치거나 프로그램(서식·계산 규칙)이
// 바뀌면 "저장본 불러와 인쇄"는 예전 내용을 그대로 찍는다(출장일지 농가수를 출장일수로 바꾼 뒤 저장본에 17이
// 그대로 나와 헷갈렸던 일). 그래서 저장본을 열 때 지금 인쇄하면 나올 쪽들을 같은 범위로 만들어 쪽 단위로 견주고,
// 다르면 "지금 내용으로 새로 인쇄 / 저장본 그대로 인쇄"를 고르게 한다.
//  · 근무상황보고서·예찰내역·출장일지: 그달 전체(근무상황보고서는 저장할 때 고른 4. 기타실적 그대로).
//  · 예찰일지·일자별 근무내용: 저장본에 담았던 방문 기록. 새 저장본은 meta.ids/all(vetSavedScopeMeta)로 알고,
//    그 전에 만든 저장본은 담은 건수가 그달 기록 수와 같으면 그달 전체, 아니면 저장본에 찍힌 방문일로 고른다.
// 쪽 순서만 다른 것은 같은 것으로 본다(같은 날 여러 건의 순서는 DB가 돌려주는 대로라 바뀔 수 있다).
const VET_SAVED_MONTH_INPUT = { work: 'vetwork-month', patrol: 'vetpatrol-month', diary: 'vetdiary-month', trip: 'vettrip-month', daily: 'vetdaily-month' };
const VET_PAGE_START = '<div class="print-page';

function vetSplitPages(html) {
  return String(html || '').split(VET_PAGE_START).slice(1).map(p => (VET_PAGE_START + p).trim());
}

// 저장본에 담은 방문 기록 id와, 그것이 그달 기록 전부였는지(all) — 인쇄할 때 meta에 함께 적는다.
function vetSavedScopeMeta(ym, list) {
  const have = new Set(list.map(e => e.id));
  const month = vetEntriesForYm(ym);
  return { ids: [...have], all: month.length > 0 && month.every(e => have.has(e.id)) };
}

// 예찰일지·일자별 근무내용 저장본이 담고 있던 방문 기록(지금 정보를 덧씌운 것).
function vetSavedEntries(kind, ym, saved, savedPages) {
  const month = vetEntriesForYm(ym);
  const meta = saved.meta || {};
  if (Array.isArray(meta.ids)) {
    if (meta.all) return month;   // 그달 전체를 뽑았던 저장본 → 그 뒤 생긴 기록이 있으면 "다름"
    const want = new Set(meta.ids);
    return load('vetReportEntries').filter(e => want.has(e.id)).map(e => vetEntryView(e));
  }
  if (parseInt(meta.note, 10) === month.length) return month;
  const re = kind === 'diary' ? /(\d{4})년 (\d{2})월 (\d{2})일/ : /방문일 :<\/td><td[^>]*>(\d{4})-(\d{2})-(\d{2})</;
  const dates = new Set(savedPages.map(p => p.match(re)).filter(Boolean).map(m => `${m[1]}-${m[2]}-${m[3]}`));
  return month.filter(e => dates.has(e.visitDate));
}

// 지금 인쇄하면 나올 쪽들. 비교할 수 없으면 null(그때는 저장본을 그대로 연다).
function vetCurrentPages(kind, ym, saved, savedPages) {
  if (kind === 'work') {
    const etc = saved.meta?.etc;
    return Array.isArray(etc) ? { pages: vetSplitPages(buildVetWorkReportHtml(ym, etc)) } : null;
  }
  if (kind === 'patrol') return { pages: vetSplitPages(vetPatrolPages(ym).join('')) };
  if (kind === 'trip') return { pages: vetSplitPages(buildVetTripHtml(ym)) };
  if (kind === 'diary' || kind === 'daily') {
    const list = vetSavedEntries(kind, ym, saved, savedPages);
    let html;
    if (kind === 'diary') html = list.map(buildVetDiaryHtml).join('');
    else {
      const placeholders = Object.fromEntries(list.flatMap(e => e.photos || []).map(p => [p, VET_SAVED_PHOTO_PREFIX + p]));
      html = list.map(e => buildVetDailyHtml(e, placeholders)).join('');
    }
    return { pages: vetSplitPages(html), ids: list.map(e => e.id) };
  }
  return null;
}

function vetSavedDiff(kind, ym, saved, html) {
  const savedPages = vetSplitPages(html);
  const now = vetCurrentPages(kind, ym, saved, savedPages);
  if (!now) return null;
  const left = new Map();
  now.pages.forEach(p => left.set(p, (left.get(p) || 0) + 1));
  let stale = 0;
  savedPages.forEach(p => { const k = left.get(p) || 0; if (k) left.set(p, k - 1); else stale++; });
  let changed = 0;
  left.forEach(k => { changed += k; });
  return { same: !stale && !changed, savedCount: savedPages.length, nowCount: now.pages.length, changed, ids: now.ids };
}

let vetSavedPending = null;   // 다름 안내 창에서 고를 때까지 들고 있는 저장본

function vetShowSavedDiff(kind, ym, saved, html, diff) {
  vetSavedPending = { kind, ym, html, ids: diff.ids };
  const when = saved.updatedAt ? new Date(saved.updatedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const pages = diff.savedCount > 1 || diff.nowCount > 1
    ? ` 저장본은 ${diff.savedCount}쪽이고, 지금 인쇄하면 ${diff.nowCount}쪽 중 ${diff.changed}쪽이 달라집니다.` : '';
  document.getElementById('vet-saved-diff-body').innerHTML = `
    <p class="mb-16">${vetMonthLabel(ym)} ${VET_SAVED_KINDS[kind]} 저장본${when ? `(${when} 저장)` : ''}은 지금 인쇄하면 나오는 내용과 다릅니다.${pages}</p>
    <p class="text-muted mb-16">저장한 뒤에 입력대장·농장 정보를 고쳤거나 프로그램(서식·계산 방식)이 바뀌면 이렇게 됩니다.</p>
    <ul style="margin:0 0 0 18px;line-height:1.7">
      <li><strong>지금 내용으로 새로 인쇄</strong> — 지금 기준으로 다시 뽑고, 저장본도 이것으로 바뀝니다.</li>
      <li><strong>저장본 그대로 인쇄</strong> — 저장할 때(제출할 때) 모습 그대로 뽑습니다.</li>
    </ul>`;
  openModal('modal-vet-saved-diff');
}

function vetSavedDiffChoose(which) {
  const p = vetSavedPending;
  vetSavedPending = null;
  closeModal('modal-vet-saved-diff');
  if (!p || which === 'close') return;
  if (which === 'saved') return vetPrintSavedHtml(p.html);
  // 지금 내용으로: 각 보고서의 🖨️ 인쇄와 같은 길(인쇄하면서 그달 저장본도 새로 저장한다)
  document.getElementById(VET_SAVED_MONTH_INPUT[p.kind]).value = p.ym;
  if (p.kind === 'work') return printVetWorkReport();
  if (p.kind === 'patrol') return printVetPatrol();
  if (p.kind === 'trip') return printVetTrip();
  if (p.kind === 'diary') return printVetDiary(p.ids || []);
  if (p.kind === 'daily') return printVetDaily(p.ids || []);
}

async function vetPrintSavedHtml(html) {
  if (html.includes(`src="${VET_SAVED_PHOTO_PREFIX}`)) {
    const paths = [...new Set([...html.matchAll(new RegExp(`src="${VET_SAVED_PHOTO_PREFIX}([^"]+)"`, 'g'))].map(m => m[1]))];
    const urls = await vetPhotoUrls(paths);
    html = html.replace(new RegExp(`src="${VET_SAVED_PHOTO_PREFIX}([^"]+)"`, 'g'), (_, p) => `src="${urls[p] || ''}"`);
  }
  document.getElementById('print-area').innerHTML = html;
  const imgs = [...document.querySelectorAll('#print-area img')];
  await Promise.race([
    Promise.all(imgs.map(img => (img.complete ? null : new Promise(res => { img.onload = img.onerror = res; })))),
    new Promise(res => setTimeout(res, 20000)),
  ]);
  setTimeout(() => window.print(), 200);
}

async function deleteVetSaved(kind, ym) {
  const saved = vetSavedFor(ym, kind);
  if (!saved || !confirm(`${vetMonthLabel(ym)} ${VET_SAVED_KINDS[kind]} 저장본을 삭제할까요?\n(입력대장의 방문 기록은 그대로 남습니다)`)) return;
  try { await deleteRow('vetSavedReports', saved.id); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  renderVetSavedPanel(kind, ym);
}
