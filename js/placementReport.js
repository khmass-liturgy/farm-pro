// ─── 공수의 업무: 입식신고 ─────────────────────────────────────────────────────
// 「가축전염병 예방법 시행규칙 [별지 제5호의2서식] 가축(닭ㆍ오리)의 입식 사전 신고서」.
// 사용자가 보내준 과거 신고서(HWP 14건, 2026년 파주시 제출분)의 칸 배치를 그대로 옮겼다.
//   앞쪽 = 신고서 본문(신고인 · 신고 내용 · 신고 문구 · 서명 · 파주시장 귀하 · 첨부서류)
//   뒤쪽 = 소독설비 및 방역시설 점검표 · 개인정보 동의서(서명) · 처리절차
// 인쇄·PDF 모두 앞쪽 1장 + 뒤쪽 1장, A4 크기로 고정한다(css .pr-sheet: 190×277mm = A4에서
// @page 여백 10mm를 뺀 크기, 넘치는 내용은 다음 장으로 밀리지 않고 잘린다).
// 신고인 서명은 모달의 서명칸에 손가락(마우스)으로 받아 PNG(data URL)로 저장하고,
// 앞쪽 「(서명 또는 인)」과 뒤쪽 동의서 서명란 두 곳에 같은 서명을 찍는다.

const PR_SPECIES = ['육계', '종계', '산란계', '토종닭', '육용오리', '종오리', '혼합'];
const PR_REARING = ['축사', '방목', '축사 및 방목 혼합'];
const PR_RECIPIENT = '파주시장';

// 뒤쪽 점검표 항목(서식 원문 그대로). header 줄은 하위 항목 제목이라 칸이 비어 있다.
// 저장은 key별 { i: 설치 여부, q: 설치 대수, w: 정상 작동 } — 값이 없으면 "여 · 1대 · 여"(과거
// 신고서 14건이 모두 이 값이었다)로 본다.
const PR_CHECKLIST = [
  { group: 'disinfect', key: 'vehicle', label: '(1) 차량 출입구에 차량 소독 장치' },
  { group: 'disinfect', header: true, label: '(2) 출입자의 신발을 소독할 수 있는 신발소독조' },
  { group: 'disinfect', key: 'shoeHouse', label: '- 닭ㆍ오리 사육시설의 각 출입구에 신발소독조', sub: true },
  { group: 'disinfect', key: 'shoeOffice', label: '- 사육시설 안에 있는 관리사무실에 신발소독조', sub: true },
  { group: 'disinfect', key: 'shoeFeed', label: '- 사료창고ㆍ집란실에 신발소독조', sub: true },
  { group: 'disinfect', key: 'shoeBarn', label: '- 각 축사의 출입구에 신발소독조', sub: true },
  { group: 'disinfect', key: 'person', label: '(3) 농장의 출입구에 대인 소독시설' },
  { group: 'quarantine', key: 'gate', label: '(1) 농장의 출입구에 차량진입 차단장치' },
  { group: 'quarantine', key: 'sign', label: '(2) 외부인 출입통제 안내판' },
  { group: 'quarantine', key: 'fence', label: '(3) 울타리 또는 담장' },
  { group: 'quarantine', key: 'natural', label: '※ 울타리 또는 담장이 전부 또는 일부 없는 부분의 자연경계 유무', sub: true },
  { group: 'quarantine', key: 'room', label: '(4) 방역실' },
  { group: 'quarantine', key: 'storage', label: '(5) 물품반입창고' },
  { group: 'quarantine', key: 'anteroom', label: '(6) 전실(前室)' },
  { group: 'quarantine', key: 'wildNet', label: '(7) 환풍시설, 배수구 등에 야생동물의 차단망' },
  { group: 'quarantine', key: 'cctv', label: '(8) 농장의 각 출입구 및 사육시설 내부에 CCTV' },
];

// 과거 신고서에 적혀 있던 출하 부화장(또는 중추 농장). 「자주 쓰는 출하처」에서 고르면 세 칸이 채워진다.
const PR_SUPPLIERS = [
  { label: '충청 — 민균홍', rep: '민균홍', phone: '031-923-1378', address: '경기도 고양시 일산서구 송포로 346' },
  { label: '두경 — 김동천', rep: '김동천', phone: '010-6587-7758', address: '충남 아산시 둔포면 이화길 132-19' },
  { label: '부성부화장 — 김익균, 이완영', rep: '부성부화장 : 김익균, 이완영', phone: '031-372-3578', address: '경기도 평택시 안중북로 185-56' },
  { label: '은하농장(중추) — 방병현', rep: '은하농장 방병현', phone: '010-8893-0293', address: '충남 천안시 동남구 성남면 봉양리 648-1' },
  { label: '한창농장(중추) — 노진한', rep: '한창농장 노진한', phone: '010-8708-7435', address: '경기도 용인시 처인구 백암면 근삼리 227-2' },
];

// 과거 신고서(HWP)에 농장별로 적혀 있던 값. 그 농장으로 이 앱에서 저장한 입식신고가 아직 없을 때만
// 처음 칸을 채우는 데 쓴다(한 번 저장하면 그 뒤로는 "그 농장의 최근 신고서"를 이어받는다).
// key = 농장명|축주(농장 등록 정보 그대로).
const PR_FARM_HISTORY = {
  '청원농장|오형근': { area: 3455, supplier: 0 },
  '충청농장|민균홍': { farmLabel: '충청농장(율포리)', area: 5455, supplier: 0 },
  '청운농장|한봉희': { area: 1450, supplier: 1 },
  '담안농장|구항회': { area: 1200, supplier: 2 },
  '탄현농장|김대기2': { farmLabel: '탄현농장(김대기)', area: 3455, supplier: 0 },
  '새말농장|이명재': { supplier: 3, age: '100일령', shipPlan: '약 1년 후 출하예정' },
  '덕일농장|이장수': { owner: '이장수,이주용', supplier: 4, age: '85일령(13주령)', shipPlan: '약 1년 6개월 후 출하예정' },
};

function prEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// 농장 등록에서 같은 이름 축주를 구분하려고 붙인 숫자(예: 김대기2)는 서식에 찍지 않는다.
function prCleanOwner(owner) { return String(owner || '').replace(/\d+$/, '').trim(); }

// 농장 유형(farms.type) → 서식의 가축 종류 칸. 서식 7종에 없는 값이면 비워 두고 사용자가 고른다.
function prSpeciesFromFarm(farm) {
  const t = String(farm?.type || '');
  if (PR_SPECIES.includes(t)) return t;
  if (/산란/.test(t)) return '산란계';
  if (/종계/.test(t)) return '종계';
  if (/토종|삼계/.test(t)) return '토종닭';
  if (/오리/.test(t)) return /종/.test(t) ? '종오리' : '육용오리';
  if (/육계|닭/.test(t)) return '육계';
  return '';
}

function prChecklistValue(rec, key) {
  const v = rec?.checklist?.[key] || {};
  return { i: v.i !== false, q: v.q === '' || v.q == null ? 1 : v.q, w: v.w !== false };
}

// ─── 목록 ───────────────────────────────────────────────────────────────────
function populatePrFarmFilter() {
  const sel = document.getElementById('pr-filter-farm');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">전체 농장</option>' + farmsByOwner().map(f =>
    `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${prEsc(f.name)} (${prEsc(f.owner)})</option>`
  ).join('');
}

let prSelectedIds = new Set();

function togglePrSelectAll(checked) {
  prSelectedIds = checked ? new Set(prFilteredList().map(r => r.id)) : new Set();
  renderPlacementReports();
}
function togglePrSelect(id, checked) {
  if (checked) prSelectedIds.add(id); else prSelectedIds.delete(id);
  renderPlacementReports();
}

function prFilteredList() {
  const q = document.getElementById('pr-search')?.value || '';
  const ff = document.getElementById('pr-filter-farm')?.value || '';
  return load('placementReports').filter(r =>
    searchMatchAny([r.farmName, r.owner, r.supplierRep], q) && (!ff || r.farmId === ff)
  ).reverse().sort((a, b) => (b.reportDate || '').localeCompare(a.reportDate || ''));
}

// 입식 예정일 칸에 찍는 글: 한 번에 들어오면 "2026년 4월 14일", 나눠 들어오면
// "11월 26일 20,000수, 11월 30일 20,000수"(과거 신고서의 표기 방식).
function prScheduleText(rec) {
  const rows = (rec.placementDates || []).filter(d => d && d.date);
  if (!rows.length) return '';
  const fmt = (d, withYear) => {
    const [y, m, dd] = d.split('-');
    return `${withYear ? y + '년 ' : ''}${Number(m)}월 ${Number(dd)}일`;
  };
  if (rows.length === 1 && rows[0].count == null) return fmt(rows[0].date, true);
  // 연도는 신고일과 다를 때만 적는다(연말에 내년 1월 입식을 신고하는 경우). 모두 같은 해면 첫 날짜에만 한 번.
  const reportYear = String(rec.reportDate || '').slice(0, 4);
  const years = new Set(rows.map(r => r.date.slice(0, 4)));
  const yearOn = i => (years.size > 1 ? rows[i].date.slice(0, 4) !== reportYear : i === 0 && !years.has(reportYear));
  return rows.map((r, i) => `${fmt(r.date, yearOn(i))}${r.count != null ? ' ' + Number(r.count).toLocaleString() + '수' : ''}`).join(', ');
}

function renderPlacementReports() {
  const list = prFilteredList();
  const liveIds = new Set(load('placementReports').map(r => r.id));
  prSelectedIds.forEach(id => { if (!liveIds.has(id)) prSelectedIds.delete(id); });

  const n = prSelectedIds.size;
  const setDisabled = (id, v) => { const el = document.getElementById(id); if (el) el.disabled = v; };
  setDisabled('pr-print-btn', n === 0);
  setDisabled('pr-pdf-btn', n === 0);
  setDisabled('pr-kakao-btn', n === 0);
  setDisabled('pr-edit-btn', n !== 1);
  setDisabled('pr-copy-btn', n !== 1);
  setDisabled('pr-delete-btn', n === 0);

  const tbody = document.getElementById('pr-tbody');
  const empty = document.getElementById('pr-empty');
  const checkAll = document.getElementById('pr-check-all');
  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML = ''; empty.style.display = '';
    if (checkAll) checkAll.checked = false;
    return;
  }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(r => prSelectedIds.has(r.id));
  tbody.innerHTML = list.map(r => `
    <tr class="row-click" onclick="openPlacementReportModal('${r.id}')">
      <td style="text-align:center" onclick="event.stopPropagation()"><input type="checkbox" ${prSelectedIds.has(r.id) ? 'checked' : ''} onchange="togglePrSelect('${r.id}', this.checked)"></td>
      <td>${prEsc(r.reportDate || '-')}</td>
      <td><strong>${prEsc(r.farmName)}</strong><div style="font-size:11px;color:var(--text-secondary)">${prEsc(r.owner || '')}</div></td>
      <td>${prEsc(r.species || '-')}</td>
      <td>${r.placementCount != null ? Number(r.placementCount).toLocaleString() + '수' : '-'}</td>
      <td style="font-size:12px">${prEsc(prScheduleText(r) || '-')}</td>
      <td style="font-size:12px">${prEsc(r.supplierRep || '-')}</td>
      <td style="text-align:center">${r.signature ? '<span class="badge badge-green">서명</span>' : '<span class="text-muted" style="font-size:11px">없음</span>'}</td>
    </tr>`).join('');
}

function editSelectedPlacementReport() {
  if (prSelectedIds.size !== 1) return;
  openPlacementReportModal([...prSelectedIds][0]);
}
// 같은 농장이 다음 회차를 신고할 때: 앞 건을 그대로 이어받고 신고일·입식 예정일·서명만 새로 받는다.
function copySelectedPlacementReport() {
  if (prSelectedIds.size !== 1) return;
  openPlacementReportModal(null, [...prSelectedIds][0]);
}

async function deleteSelectedPlacementReports() {
  if (!prSelectedIds.size) return;
  if (!confirm(`선택한 입식신고 ${prSelectedIds.size}건을 삭제하시겠습니까?`)) return;
  try {
    for (const id of prSelectedIds) await deleteRow('placementReports', id);
  } catch (e) { alert('삭제 실패: ' + e.message); return; }
  prSelectedIds.clear();
  renderPlacementReports();
}

// ─── 입력/편집 ─────────────────────────────────────────────────────────────
// 입식 예정일(여러 번 나눠 들어오는 경우가 많다)은 줄 단위로 받는다.
function prScheduleRowHtml(d) {
  return `<div class="pr-sched-row">
    <input type="date" class="pr-sched-date" min="1900-01-01" max="2999-12-31" value="${prEsc(d?.date || '')}" onchange="onPrScheduleChange()">
    <input type="number" class="pr-sched-count" min="0" placeholder="수수(선택)" value="${d?.count ?? ''}" oninput="onPrScheduleChange()">
    <button type="button" class="btn btn-outline btn-sm" onclick="this.parentElement.remove(); onPrScheduleChange()" title="이 줄 삭제">✕</button>
  </div>`;
}
function addPrScheduleRow(d) {
  document.getElementById('pr-sched-list').insertAdjacentHTML('beforeend', prScheduleRowHtml(d));
}
function prReadSchedule() {
  return [...document.querySelectorAll('#pr-sched-list .pr-sched-row')].map(row => {
    const date = row.querySelector('.pr-sched-date').value;
    const c = row.querySelector('.pr-sched-count').value;
    return { date, count: c === '' ? null : Number(c) };
  }).filter(d => d.date);
}

// 입식 예정일을 바꾸면: 줄마다 적은 수수를 합해 「입식 규모」를, 첫 입식일로 「출하 예정일」을 제안한다.
// 사용자가 그 칸을 직접 고쳤으면(manualEdit) 건드리지 않는다.
function onPrScheduleChange() {
  const rows = prReadSchedule();
  const countEl = document.getElementById('pr-count');
  const withCount = rows.filter(r => r.count != null);
  if (countEl.dataset.manualEdit !== '1' && withCount.length) {
    countEl.value = withCount.reduce((s, r) => s + r.count, 0);
  }
  prSuggestShipPlan();
}

function prSuggestShipPlan() {
  const el = document.getElementById('pr-ship-plan');
  if (el.dataset.manualEdit === '1' && el.value) return;
  const species = prSelectedSpecies();
  const rows = prReadSchedule();
  let text = '';
  if (species === '산란계' || species === '종계' || species === '종오리') {
    text = PR_FARM_HISTORY[prFarmKey()]?.shipPlan || '약 1년 후 출하예정';
  } else if (rows.length) {
    // 과거 육계 신고서는 첫 입식일로부터 약 한 달 뒤(30~33일)를 적었다.
    const d = new Date(rows[0].date + 'T00:00:00');
    d.setDate(d.getDate() + 31);
    text = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  if (text) { el.value = text; delete el.dataset.manualEdit; }
}

function prFarmKey() {
  const farm = load('farms').find(f => f.id === document.getElementById('pr-farm').value);
  return farm ? `${farm.name}|${farm.owner}` : '';
}

function prSelectedSpecies() {
  return document.querySelector('input[name="pr-species"]:checked')?.value || '';
}
function prSetSpecies(v) {
  document.querySelectorAll('input[name="pr-species"]').forEach(el => { el.checked = el.value === v; });
}

function applyPrSupplierPreset(idx) {
  const p = PR_SUPPLIERS[Number(idx)];
  if (!p) return;
  document.getElementById('pr-sup-rep').value = p.rep;
  document.getElementById('pr-sup-phone').value = p.phone;
  document.getElementById('pr-sup-address').value = p.address;
  document.getElementById('pr-sup-preset').value = '';
}

function prRenderChecklistEditor(rec) {
  const box = document.getElementById('pr-checklist');
  const groupName = { disinfect: '소독 시설', quarantine: '방역 시설' };
  let lastGroup = '';
  box.innerHTML = `<table class="pr-check-edit">
    <thead><tr><th>항목</th><th>설치</th><th>대수</th><th>정상작동</th></tr></thead>
    <tbody>${PR_CHECKLIST.map(it => {
      const g = it.group !== lastGroup ? `<tr class="grp"><td colspan="4">${groupName[it.group]}</td></tr>` : '';
      lastGroup = it.group;
      if (it.header) return `${g}<tr><td colspan="4" class="lbl">${prEsc(it.label)}</td></tr>`;
      const v = prChecklistValue(rec, it.key);
      return `${g}<tr data-key="${it.key}">
        <td class="lbl${it.sub ? ' sub' : ''}">${prEsc(it.label)}</td>
        <td><input type="checkbox" class="pr-ck-i"${v.i ? ' checked' : ''}></td>
        <td><input type="number" class="pr-ck-q" min="0" value="${v.q ?? ''}"></td>
        <td><input type="checkbox" class="pr-ck-w"${v.w ? ' checked' : ''}></td>
      </tr>`;
    }).join('')}</tbody></table>`;
}
function prReadChecklist() {
  const out = {};
  document.querySelectorAll('#pr-checklist tr[data-key]').forEach(tr => {
    const q = tr.querySelector('.pr-ck-q').value;
    out[tr.dataset.key] = {
      i: tr.querySelector('.pr-ck-i').checked,
      q: q === '' ? null : Number(q),
      w: tr.querySelector('.pr-ck-w').checked,
    };
  });
  return out;
}
function setPrChecklistAll() {
  document.querySelectorAll('#pr-checklist tr[data-key]').forEach(tr => {
    tr.querySelector('.pr-ck-i').checked = true;
    tr.querySelector('.pr-ck-w').checked = true;
    if (tr.querySelector('.pr-ck-q').value === '') tr.querySelector('.pr-ck-q').value = 1;
  });
}

// 그 농장으로 마지막에 저장한 입식신고(편집 중인 건 제외).
function prLastReportOf(farmId, exceptId) {
  return load('placementReports')
    .filter(r => r.farmId === farmId && r.id !== exceptId)
    .sort((a, b) => (b.reportDate || '').localeCompare(a.reportDate || ''))[0] || null;
}

// 농장을 고르면 신고인 칸(소유자·농장명·전화·주소)과, 농장마다 거의 같은 칸(가축 종류·시설 규모·
// 입식 일령·출하처·점검표)을 채운다. 우선순위: 그 농장의 최근 입식신고 → 과거 HWP 신고서 값 → 농장 등록 정보.
// force=false(편집으로 열 때)면 이미 값이 있는 칸은 덮지 않는다.
function onPrFarmChange(force) {
  const farm = load('farms').find(f => f.id === document.getElementById('pr-farm').value);
  const info = document.getElementById('pr-farm-info');
  if (!farm) { info.textContent = '농장을 선택하면 신고인 정보와 지난 신고 내용이 자동으로 채워집니다.'; return; }
  const last = prLastReportOf(farm.id, editingId.placementReport);
  const hist = PR_FARM_HISTORY[`${farm.name}|${farm.owner}`] || {};
  const sup = hist.supplier != null ? PR_SUPPLIERS[hist.supplier] : null;
  const activeCount = load('batches')
    .filter(b => b.farmId === farm.id && (b.status || 'active') === 'active')
    .reduce((s, b) => s + (Number(b.birdCount) || 0), 0);
  info.textContent = last
    ? `${last.reportDate} 신고서 내용을 이어받았습니다(바뀐 칸만 고치세요).`
    : (Object.keys(hist).length ? '과거 제출한 신고서(HWP) 내용으로 채웠습니다.' : '농장 등록 정보로 채웠습니다. 시설 면적·출하처를 확인하세요.');

  // force(농장을 바꿔 고름)면 새 농장에 값이 없는 칸은 비운다 — 앞에 고른 농장의 출하처 등이 남지 않게.
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (force) el.value = val ?? '';
    else if (!el.value && val != null) el.value = val;
  };
  set('pr-owner', last?.owner || hist.owner || prCleanOwner(farm.owner));
  set('pr-farm-name', last?.farmName || hist.farmLabel || farm.name);
  set('pr-phone', farm.phone || last?.phone);
  set('pr-address', farm.address || last?.address);
  set('pr-houses', last?.facilityHouses ?? farm.houses);
  set('pr-area', last?.facilityArea ?? hist.area);
  set('pr-age', last?.placementAge || hist.age || '1일령');
  // 현재 사육 규모: 산란계·종계처럼 계속 키우는 농장은 지금 사육 중인 입추(사육배치) 수수 합계를 넣는다.
  // 육계는 올인올아웃이라 과거 신고서도 모두 빈칸이었다(지난 신고서에 적었으면 그대로 이어받음).
  const keeps = ['산란계', '종계', '종오리'].includes(last?.species || prSpeciesFromFarm(farm));
  set('pr-current', keeps && activeCount ? activeCount.toLocaleString() : (last?.currentScale || ''));
  set('pr-sup-rep', last?.supplierRep || sup?.rep);
  set('pr-sup-phone', last?.supplierPhone || sup?.phone);
  set('pr-sup-address', last?.supplierAddress || sup?.address);
  set('pr-int-rep', last?.integratorRep);
  set('pr-int-phone', last?.integratorPhone);
  set('pr-int-address', last?.integratorAddress);
  set('pr-signer', (last?.owner || hist.owner || prCleanOwner(farm.owner)).split(/[,，]/)[0].trim());
  if (force || !prSelectedSpecies()) prSetSpecies(last?.species || prSpeciesFromFarm(farm));
  if (force && last) {
    document.getElementById('pr-rearing').value = last.rearingType || '축사';
    prRenderChecklistEditor(last);
    document.getElementById('pr-disinfect').checked = last.disinfectOk !== false;
    document.getElementById('pr-quarantine').checked = last.quarantineOk !== false;
    document.getElementById('pr-working').checked = last.workingOk !== false;
  }
  prSuggestShipPlan();
}

// copyFromId: 「복제」 — 앞 건의 내용을 이어받되 새 건으로 저장한다(신고일·입식 예정일·서명은 비움).
function openPlacementReportModal(id, copyFromId) {
  editingId.placementReport = id || null;
  const src = load('placementReports').find(x => x.id === (id || copyFromId)) || null;
  const rec = id ? src : null;
  document.getElementById('modal-pr-title').textContent = id ? '입식신고 편집' : (copyFromId ? '입식신고 작성 (복제)' : '입식신고 작성');

  const today = new Date().toISOString().slice(0, 10);
  populateFarmSelect('pr-farm', src?.farmId || '');
  const val = (elId, v) => { document.getElementById(elId).value = v ?? ''; };
  val('pr-report-date', rec?.reportDate || today);
  val('pr-owner', src?.owner);
  val('pr-farm-name', src?.farmName);
  val('pr-phone', src?.phone);
  val('pr-address', src?.address);
  prSetSpecies(src?.species || '');
  val('pr-current', src?.currentScale);
  val('pr-count', rec?.placementCount);
  val('pr-age', src?.placementAge);
  val('pr-houses', src?.facilityHouses);
  val('pr-area', src?.facilityArea);
  document.getElementById('pr-rearing').value = src?.rearingType || '축사';
  val('pr-ship-plan', rec?.shipPlan);
  val('pr-sup-rep', src?.supplierRep);
  val('pr-sup-phone', src?.supplierPhone);
  val('pr-sup-address', src?.supplierAddress);
  val('pr-int-rep', src?.integratorRep);
  val('pr-int-phone', src?.integratorPhone);
  val('pr-int-address', src?.integratorAddress);
  document.getElementById('pr-disinfect').checked = src ? src.disinfectOk !== false : true;
  document.getElementById('pr-quarantine').checked = src ? src.quarantineOk !== false : true;
  document.getElementById('pr-working').checked = src ? src.workingOk !== false : true;
  val('pr-recipient', src?.recipient || PR_RECIPIENT);
  val('pr-signer', src?.signerName);
  ['pr-count', 'pr-ship-plan'].forEach(k => delete document.getElementById(k).dataset.manualEdit);
  if (rec?.shipPlan) document.getElementById('pr-ship-plan').dataset.manualEdit = '1';
  if (rec?.placementCount != null) document.getElementById('pr-count').dataset.manualEdit = '1';
  document.getElementById('pr-sup-preset').innerHTML = '<option value="">자주 쓰는 출하처 선택…</option>' +
    PR_SUPPLIERS.map((p, i) => `<option value="${i}">${prEsc(p.label)}</option>`).join('');
  prRenderChecklistEditor(src);

  const list = document.getElementById('pr-sched-list');
  list.innerHTML = '';
  (rec?.placementDates?.length ? rec.placementDates : [{}]).forEach(addPrScheduleRow);

  if (!id) onPrFarmChange(false);
  else document.getElementById('pr-farm-info').textContent = '';
  openModal('modal-placement-report');
  prSigReset(rec?.signature || null);
}

function prCollect() {
  const farmId = document.getElementById('pr-farm').value;
  const farm = load('farms').find(f => f.id === farmId);
  const v = id => document.getElementById(id).value.trim();
  const num = id => { const s = document.getElementById(id).value.replace(/,/g, '').trim(); return s === '' ? null : Number(s); };
  return {
    farmId: farmId || null,
    farmName: v('pr-farm-name') || farm?.name || '',
    owner: v('pr-owner'), phone: v('pr-phone'), address: v('pr-address'),
    species: prSelectedSpecies(),
    currentScale: v('pr-current'),
    placementCount: num('pr-count'),
    placementAge: v('pr-age'),
    placementDates: prReadSchedule(),
    facilityHouses: num('pr-houses'),
    facilityArea: num('pr-area'),
    rearingType: document.getElementById('pr-rearing').value,
    shipPlan: v('pr-ship-plan'),
    supplierRep: v('pr-sup-rep'), supplierPhone: v('pr-sup-phone'), supplierAddress: v('pr-sup-address'),
    integratorRep: v('pr-int-rep'), integratorPhone: v('pr-int-phone'), integratorAddress: v('pr-int-address'),
    disinfectOk: document.getElementById('pr-disinfect').checked,
    quarantineOk: document.getElementById('pr-quarantine').checked,
    workingOk: document.getElementById('pr-working').checked,
    checklist: prReadChecklist(),
    reportDate: v('pr-report-date'),
    recipient: v('pr-recipient'),
    signerName: v('pr-signer'),
    signature: prSigExport(),
  };
}

// after: '' | 'pdf' | 'print' — 저장한 다음 바로 PDF 저장 / 인쇄까지 한다.
async function savePlacementReport(after) {
  const data = prCollect();
  if (!data.farmId || !data.reportDate) { alert('농장과 신고일은 필수입니다.'); return; }
  if (!data.farmName) { alert('농장명을 입력하세요.'); return; }
  data.createdByEmail = await currentUserEmail();
  let saved;
  try {
    if (editingId.placementReport) saved = await updateRow('placementReports', editingId.placementReport, data);
    else saved = await insertRow('placementReports', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  editingId.placementReport = null;
  closeModal('modal-placement-report');
  populatePrFarmFilter();
  // 저장한 건을 체크해 두어, 목록에서 바로 다시 PDF·인쇄·카톡을 누를 수 있게 한다.
  if (after) prSelectedIds = new Set([saved.id]);
  renderPlacementReports();
  if (after === 'pdf') {
    await savePrintHtmlAsPdf(buildPlacementReportHtml(saved), prPdfFileName([saved]), document.getElementById('pr-pdf-btn'));
    renderPlacementReports();
  } else if (after === 'print') printPlacementReport(saved.id);
}

// ─── 서명칸 ────────────────────────────────────────────────────────────────
// 캔버스에 손가락(마우스·펜)으로 그린 획을 점 목록으로 들고 있다가 매번 다시 그린다(화면 회전 등으로
// 캔버스 크기가 바뀌어도 획이 사라지지 않게). 편집으로 열면 저장된 서명 이미지를 바탕에 깔아 두고,
// 「지우기」를 누르기 전까지는 그대로 다시 저장한다(새 획을 그으면 그 위에 덧그린 그림으로 저장).
const prSig = { strokes: [], cur: null, base: null, baseUrl: null };

function prSigCanvas() { return document.getElementById('pr-sig-canvas'); }

function prSigBind() {
  const c = prSigCanvas();
  if (!c || c.dataset.bound) return;
  c.dataset.bound = '1';
  const pos = e => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  c.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { c.setPointerCapture(e.pointerId); } catch (_) { /* 일부 브라우저 */ }
    prSig.cur = [pos(e)];
    prSig.strokes.push(prSig.cur);
    prSigRedraw();
  });
  c.addEventListener('pointermove', e => {
    if (!prSig.cur) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    (evs.length ? evs : [e]).forEach(ev => prSig.cur.push(pos(ev)));
    prSigRedraw();
  });
  const end = () => { if (prSig.cur) { prSig.cur = null; prSigUpdateState(); } };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
  c.addEventListener('lostpointercapture', end);
  window.addEventListener('resize', () => {
    if (document.getElementById('modal-placement-report')?.classList.contains('open')) prSigRedraw();
  });
}

function prSigReset(dataUrl) {
  prSigBind();
  prSig.strokes = []; prSig.cur = null; prSig.base = null; prSig.baseUrl = dataUrl || null;
  if (dataUrl) {
    const img = new Image();
    img.onload = () => { if (prSig.baseUrl === dataUrl) { prSig.base = img; prSigRedraw(); } };
    img.src = dataUrl;
  }
  // 모달이 막 열려 레이아웃이 잡힌 뒤에 크기를 잰다(숨겨진 동안은 폭이 0).
  requestAnimationFrame(() => { prSigRedraw(); prSigUpdateState(); });
}

function clearPrSignature() {
  prSig.strokes = []; prSig.cur = null; prSig.base = null; prSig.baseUrl = null;
  prSigRedraw(); prSigUpdateState();
}

function prSigRedraw() {
  const c = prSigCanvas();
  if (!c) return;
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return;
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (prSig.base) {
    const b = prSig.base;
    const s = Math.min((w - 8) / b.width, (h - 8) / b.height, 1.5);
    ctx.drawImage(b, (w - b.width * s) / 2, (h - b.height * s) / 2, b.width * s, b.height * s);
  }
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of prSig.strokes) {
    if (!s.length) continue;
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    if (s.length === 1) ctx.lineTo(s[0].x + 0.1, s[0].y + 0.1);
    for (let i = 1; i < s.length - 1; i++) {
      ctx.quadraticCurveTo(s[i].x, s[i].y, (s[i].x + s[i + 1].x) / 2, (s[i].y + s[i + 1].y) / 2);
    }
    if (s.length > 1) ctx.lineTo(s[s.length - 1].x, s[s.length - 1].y);
    ctx.stroke();
  }
}

function prSigUpdateState() {
  const el = document.getElementById('pr-sig-state');
  if (!el) return;
  const has = prSig.strokes.length || prSig.baseUrl;
  el.textContent = has ? '✓ 서명됨' : '서명 없음 — 비워 두면 서명칸이 빈 채로 인쇄되어 직접 서명·날인할 수 있습니다';
  el.className = has ? 'pr-sig-state ok' : 'pr-sig-state';
}

// 서명 → 획이 있는 부분만 잘라 낸 PNG(data URL). 새 획이 없으면 원래 서명을 그대로 돌려준다.
function prSigExport() {
  if (!prSig.strokes.length) return prSig.baseUrl || null;
  const c = prSigCanvas();
  prSigRedraw();
  const W = c.width, H = c.height;
  if (!W || !H) return prSig.baseUrl || null;
  const px = c.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (px[(y * W + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const pad = Math.round(4 * (window.devicePixelRatio || 1));
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1;
  const scale = Math.min(1, 600 / sw, 240 / sh);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  out.getContext('2d').drawImage(c, x0, y0, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

// PNG data URL의 IHDR에서 가로·세로 픽셀을 읽는다(인쇄 때 서명 크기를 mm로 정해 두기 위해 —
// html2canvas는 object-fit을 그리지 못해 크기를 직접 계산해 줘야 PDF·카톡 이미지에서도 비율이 맞는다).
function prPngSize(dataUrl) {
  try {
    const b64 = String(dataUrl).split(',')[1] || '';
    const bin = atob(b64.slice(0, 44));
    const u32 = o => ((bin.charCodeAt(o) << 24) | (bin.charCodeAt(o + 1) << 16) | (bin.charCodeAt(o + 2) << 8) | bin.charCodeAt(o + 3)) >>> 0;
    const w = u32(16), h = u32(20);
    return w && h ? { w, h } : null;
  } catch (_) { return null; }
}

// ─── A4 인쇄 서식 ──────────────────────────────────────────────────────────
// 「(서명 또는 인)」 위에 서명 이미지를 겹쳐 놓는다(과거 신고서에서 서명 그림을 붙이던 자리).
function prSignSlot(rec) {
  const size = rec.signature ? prPngSize(rec.signature) : null;
  let img = '';
  if (rec.signature) {
    let h = 13, w = size ? h * size.w / size.h : 30;
    if (w > 34) { h = h * 34 / w; w = 34; }
    img = `<img class="pr-sig-img" src="${prEsc(rec.signature)}" alt="" style="width:${w.toFixed(1)}mm;height:${h.toFixed(1)}mm;margin-left:${(-w / 2).toFixed(1)}mm;margin-top:${(-h / 2).toFixed(1)}mm">`;
  }
  return `<span class="pr-sign-slot"><span class="pr-sign-hint">(서명 또는 인)</span>${img}</span>`;
}

function prBox(on) { return on ? '[ √ ]' : '[&nbsp;&nbsp;&nbsp;]'; }

function buildPlacementReportPages(rec) {
  const n = v => (v == null || v === '' ? '' : Number(v).toLocaleString());
  const species = PR_SPECIES.map(s => `${s}${prBox(rec.species === s)}`).join(', ');
  const rearing = PR_REARING.map(s => `${s}${prBox((rec.rearingType || '축사') === s)}`).join(', ');
  const signer = prEsc(rec.signerName || String(rec.owner || '').split(/[,，]/)[0]);

  const front = `
  <div class="print-page pr-sheet">
    <div class="pr-law">■ 가축전염병 예방법 시행규칙 [별지 제5호의2서식] &lt;개정 2021. 10. 14.&gt;</div>
    <div class="pr-title">가축(닭ㆍ오리)의 입식 사전 신고서</div>
    <div class="pr-note"><span>※ 색상이 어두운 칸은 신청인이 작성하지 않으며, [ ]에는 해당되는 곳에 √표를 합니다.</span><span>(앞쪽)</span></div>
    <table class="pr-tbl">
      <colgroup><col style="width:30%"><col style="width:40%"><col style="width:30%"></colgroup>
      <tr class="pr-dark"><td class="first">접수번호</td><td>접수일시</td><td>처리기간&nbsp;&nbsp;&nbsp;&nbsp;7일</td></tr>
    </table>
    <table class="pr-tbl pr-gap">
      <colgroup><col style="width:17%"><col style="width:41.5%"><col style="width:41.5%"></colgroup>
      <tr><th rowspan="3" class="first">신고인</th>
        <td><div class="k">소유자ㆍ관리자명</div><div class="v">${prEsc(rec.owner)}</div></td>
        <td><div class="k">농장명</div><div class="v">${prEsc(rec.farmName)}</div></td></tr>
      <tr><td colspan="2"><div class="k">전화번호</div><div class="v">${prEsc(rec.phone)}</div></td></tr>
      <tr><td colspan="2" class="one"><span class="k">주소</span>&nbsp;&nbsp;<span class="v">${prEsc(rec.address)}</span></td></tr>
    </table>
    <table class="pr-tbl pr-gap">
      <colgroup><col style="width:17%"><col style="width:41.5%"><col style="width:41.5%"></colgroup>
      <tr><th rowspan="8" class="first">신고 내용</th>
        <td colspan="2"><div class="k">입식하려는 가축의 종류</div><div class="v ind">${species}</div></td></tr>
      <tr><td><div class="k">현재의 가축사육 규모</div><div class="v">${prEsc(rec.currentScale)}</div></td>
        <td><div class="k">입식 규모</div><div class="v">${rec.placementCount != null ? n(rec.placementCount) + '수' : ''}</div></td></tr>
      <tr><td><div class="k">입식 일령</div><div class="v">${prEsc(rec.placementAge)}</div></td>
        <td><div class="k">입식 예정일</div><div class="v">${prScheduleText(rec).split(', ').map(t => `<span class="pr-nw">${prEsc(t)}</span>`).join(', ')}</div></td></tr>
      <tr><td><div class="k">가축사육시설의 규모</div><div class="v">${rec.facilityHouses != null ? n(rec.facilityHouses) : '&nbsp;&nbsp;&nbsp;'} 동,&nbsp;&nbsp;${rec.facilityArea != null ? n(rec.facilityArea) : '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;'} ㎡</div></td>
        <td><div class="k">사육 형태</div><div class="v sm">${rearing}</div></td></tr>
      <tr><td colspan="2"><div class="k">가축의 출하 예정일</div><div class="v ind">${prEsc(rec.shipPlan)}</div></td></tr>
      <tr><td colspan="2"><div class="k">입식하려는 가축의 출하 부화장 또는 농장</div>
        <div class="v"><span class="pr-lbl">(대표자)</span> ${prEsc(rec.supplierRep)}<span class="pr-sp"></span><span class="pr-lbl">(연락처)</span> <span class="pr-nw">${prEsc(rec.supplierPhone)}</span></div>
        <div class="v"><span class="pr-lbl">(소재지)</span> ${prEsc(rec.supplierAddress)}</div></td></tr>
      <tr><td colspan="2"><div class="k">축산계열화사업자에 관한 정보(계약사육농가만 해당)</div>
        <div class="v"><span class="pr-lbl">(대표자)</span> ${prEsc(rec.integratorRep)}<span class="pr-sp"></span><span class="pr-lbl">(연락처)</span> <span class="pr-nw">${prEsc(rec.integratorPhone)}</span></div>
        <div class="v"><span class="pr-lbl">(소재지)</span> ${prEsc(rec.integratorAddress)}</div></td></tr>
      <tr><td colspan="2"><div class="k">소독설비ㆍ방역시설의 설치 현황 및 정상 작동 여부</div>
        <div class="v ind">소독설비${prBox(rec.disinfectOk !== false)},&nbsp; 방역시설${prBox(rec.quarantineOk !== false)},&nbsp; 정상 작동${prBox(rec.workingOk !== false)}</div></td></tr>
    </table>
    <div class="pr-declare">
      <p>「가축전염병 예방법」 제15조의2 및 같은 법 시행규칙 제18조의2에 따라 위와 같이 신고합니다.</p>
      <div class="pr-date">${prEsc(rxFormatDateKo(rec.reportDate))}</div>
      <div class="pr-signline"><span class="pr-who">신고인</span><span class="pr-name">${signer}</span>${prSignSlot(rec)}</div>
      <div class="pr-to"><b>${prEsc(rec.recipient || PR_RECIPIENT)}</b>&nbsp;&nbsp;귀하</div>
    </div>
    <table class="pr-tbl">
      <colgroup><col style="width:17%"><col style="width:66%"><col style="width:17%"></colgroup>
      <tr class="pr-attach"><td class="first">첨부서류</td><td>신고내용을 증명할 수 있는 서류</td><td class="c">수수료<br>없음</td></tr>
    </table>
  </div>`;

  const groupName = { disinfect: '소독<br>시설', quarantine: '방역<br>시설' };
  const groupRows = g => PR_CHECKLIST.filter(it => it.group === g).length;
  let lastGroup = '';
  const checkRows = PR_CHECKLIST.map(it => {
    const g = it.group !== lastGroup ? `<th rowspan="${groupRows(it.group)}" class="first">${groupName[it.group]}</th>` : '';
    lastGroup = it.group;
    if (it.header) return `<tr>${g}<td class="item">${prEsc(it.label)}</td><td></td><td></td><td></td><td></td><td></td></tr>`;
    const v = prChecklistValue(rec, it.key);
    return `<tr>${g}<td class="item${it.sub ? ' sub' : ''}">${prEsc(it.label)}</td>
      <td class="c">${v.i ? '[√]' : '[&nbsp;&nbsp;]'}</td><td class="c">${v.i ? '[&nbsp;&nbsp;]' : '[√]'}</td>
      <td class="c">${v.q != null ? prEsc(v.q) : ''}</td>
      <td class="c">${v.w ? '[√]' : '[&nbsp;&nbsp;]'}</td><td class="c">${v.w ? '[&nbsp;&nbsp;]' : '[√]'}</td></tr>`;
  }).join('');

  const back = `
  <div class="print-page pr-sheet">
    <div class="pr-note right"><span></span><span>(뒤쪽)</span></div>
    <div class="pr-sub">■ 소독설비 및 방역시설의 설치 현황 및 정상 작동 여부 점검표</div>
    <table class="pr-tbl pr-check">
      <colgroup><col style="width:9%"><col style="width:51%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:10%"><col style="width:7.5%"><col style="width:7.5%"></colgroup>
      <tr class="hd"><th rowspan="2" colspan="2" class="first">소독설비 및 방역시설의 현황</th><th colspan="2">설치여부</th><th rowspan="2">설치<br>대수</th><th colspan="2">정상작동</th></tr>
      <tr class="hd"><th>여</th><th>부</th><th>여</th><th>부</th></tr>
      ${checkRows}
    </table>
    <table class="pr-tbl pr-gap pr-consent">
      <tr class="pr-dark"><td class="first c">개인정보 및 위치정보 수집, 이용, 제공 동의서</td></tr>
      <tr><td class="first">
        <p>위 신고인은 개인정보와 농장정보를 「정보통신망 이용촉진 및 정보보호 등에 관한 법률」 및 「위치정보의 보호 및 이용 등에 관한 법률」에 따라 가축방역 지원 및 가축의 이력관리를 위한 기초자료로 사용하는 것에 동의합니다.</p>
        <div class="pr-signline small"><span class="pr-who">신고인</span><span class="pr-name">${signer}</span>${prSignSlot(rec)}</div>
      </td></tr>
    </table>
    <table class="pr-tbl pr-gap pr-flow">
      <tr class="pr-dark"><td class="first c">처리절차</td></tr>
      <tr><td class="first">
        <table class="pr-flow-in">
          <tr><td class="box">신고서 작성</td><td class="arr">➡</td><td class="box">접&nbsp;&nbsp;수</td><td class="arr">➡</td><td class="box">확&nbsp;&nbsp;인</td><td class="arr">➡</td><td class="box">결&nbsp;&nbsp;재</td><td class="arr">➡</td><td class="box">통&nbsp;&nbsp;보</td></tr>
          <tr class="who"><td>신고인</td><td></td><td colspan="7">처&nbsp;리&nbsp;기&nbsp;관<br>(시ㆍ군ㆍ구)</td></tr>
        </table>
      </td></tr>
    </table>
    <div class="pr-paper">210mm×297mm[백상지(80g/㎡)]</div>
  </div>`;
  return [front, back];
}

function buildPlacementReportHtml(rec) { return buildPlacementReportPages(rec).join(''); }

function printPlacementReport(id) {
  const rec = load('placementReports').find(x => x.id === id);
  if (!rec) return;
  document.getElementById('print-area').innerHTML = buildPlacementReportHtml(rec);
  setTimeout(() => window.print(), 200);
}

function prSelectedList() {
  return load('placementReports').filter(r => prSelectedIds.has(r.id))
    .sort((a, b) => (a.reportDate || '').localeCompare(b.reportDate || ''));
}

function printSelectedPlacementReports() {
  const list = prSelectedList();
  if (!list.length) { alert('인쇄할 입식신고를 먼저 체크해주세요.'); return; }
  document.getElementById('print-area').innerHTML = list.map(buildPlacementReportHtml).join('');
  setTimeout(() => window.print(), 200);
}

// PDF 파일 이름: 한 건이면 「입식신고_농장명_YYMMDD(신고일)」, 여러 건이면 「입식신고_YYMMDD(오늘)」.
function prPdfFileName(list) {
  if (list.length === 1) {
    const r = list[0];
    return `입식신고_${pdfSafeName(r.farmName || '')}_${String(r.reportDate || '').replace(/-/g, '').slice(2)}`;
  }
  return pdfDatedName('입식신고');
}
function pdfSelectedPlacementReports(btn) {
  const list = prSelectedList();
  if (!list.length) { alert('PDF로 저장할 입식신고를 먼저 체크해주세요.'); return; }
  return savePrintHtmlAsPdf(list.map(buildPlacementReportHtml).join(''), prPdfFileName(list), btn);
}

// 카톡 이미지는 한 장(앞쪽·뒤쪽)마다 한 장씩 만든다.
function kakaoSendSelectedPlacementReports() {
  const list = prSelectedList();
  if (!list.length) { alert('카카오톡으로 보낼 입식신고를 먼저 체크해주세요.'); return; }
  const first = list[0].farmName || '';
  return kakaoSendPrintPages({
    htmls: list.flatMap(buildPlacementReportPages),
    title: list.length === 1 ? `${first} 입식 사전 신고서` : `${first} 외 ${list.length - 1}건 입식 사전 신고서`,
    btn: document.getElementById('pr-kakao-btn'),
    isEnabled: () => prSelectedIds.size > 0,
  });
}
