// ─── 공수의 업무: 부검소견서(검안서) ─────────────────────────────────────────
// 원본 「부검소견서(검안서)」 엑셀 서식을 그대로 옮긴 화면이다. 원본은 「발급대장」 시트에
// 한 줄씩 적어 두고, 서식 시트가 No.로 그 줄을 찾아(VLOOKUP) 8개 항목을 채웠다:
//   1 농장명·축종  2 이름·전화  3 주소  4 방문일  5 농장상황  6 부검소견  7 최종소견  8 처방
// 여기서는 농장 등록/관리의 정보를 불러와 채우고, 그때 발급한 내용이 나중에 농장 정보가
// 바뀌어도 그대로 남도록 스냅샷으로 저장한다(출하전검사·이동승인서와 같은 방식).
//
// 병원명·수의사명·면허번호·전화는 처방전과 같은 RX_CLINIC(js/prescriptions.js)을 쓰고,
// 서식 맨 아래의 병원 주소·팩스·이메일은 모든 소견서에 같은 값으로 고정해 찍는다.
const NC_ISSUER_TITLE = '양계컨설턴트';
const NC_ISSUER = { address: '경기도 파주시 평화로 37', fax: '05040368844', email: 'trsumun@daum.net' };
const NC_STAMP_SRC = 'img/rx-stamp-hospital.png';

function ncEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 발급번호는 원본 발급대장처럼 1부터 이어지는 일련번호다. 지금까지 쓴 번호 중 가장 큰 숫자 + 1.
function ncNextDocNo() {
  const max = load('necropsyReports').reduce((m, r) => {
    const n = parseInt(r.docNo, 10);
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return String(max + 1);
}

// 서식·목록·엑셀에 찍는 일련번호: 발급일(yyyymmdd)-면허번호-발급번호. 예) 20261113-8433-12
// 저장하는 값(docNo)은 발급번호뿐이라, 발급일을 고치면 일련번호의 날짜도 따라 바뀐다.
// 번호 칸에 이미 "-"가 든 값을 직접 적어 둔 건은 그대로 보여준다.
function ncSerial(r) {
  const no = String(r.docNo ?? '').trim();
  if (no.includes('-')) return no;
  const ymd = (r.issueDate || r.visitDate || '').replace(/-/g, '');
  return [ymd, RX_CLINIC.licenseNo, no].filter(Boolean).join('-');
}

// 작성 화면의 번호 칸 아래에 실제로 찍힐 일련번호를 미리 보여준다.
function updateNcSerialPreview() {
  const el = document.getElementById('nc-serial-preview');
  if (!el) return;
  el.textContent = '서식 표기: No. ' + ncSerial({
    docNo: document.getElementById('nc-doc-no').value,
    issueDate: document.getElementById('nc-issue-date').value,
    visitDate: document.getElementById('nc-visit-date').value,
  });
}

function ncSorted(list) {
  // 최근 방문일이 위로, 같은 날은 발급번호가 큰 것(나중에 발급한 것) 먼저.
  return [...list].sort((a, b) =>
    (b.visitDate || '').localeCompare(a.visitDate || '') ||
    (parseInt(b.docNo, 10) || 0) - (parseInt(a.docNo, 10) || 0) ||
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

// ─── 목록 ───────────────────────────────────────────────────────────────────
function populateNcFarmFilter() {
  const sel = document.getElementById('nc-filter-farm');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">전체 농장</option>' + farmsByOwner().map(f =>
    `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${ncEsc(f.name)} (${ncEsc(f.owner)})</option>`
  ).join('');
}

let ncSelectedIds = new Set();

// 검색어·농장 필터에 맞는 건(기간 필터 적용 전).
function ncMatchedList() {
  const q = document.getElementById('nc-search')?.value || '';
  const ff = document.getElementById('nc-filter-farm')?.value || '';
  return ncSorted(load('necropsyReports').filter(r =>
    searchMatchAny([r.farmName, r.owner, r.finalOpinion], q) &&
    (!ff || r.farmId === ff)
  ));
}
// 지금 화면에 보이는 건. 처음 열면 최근 1개월(방문일 기준)만 — 방문일이 없는 건은 감추지 않는다.
// periodFromMonths는 js/preShipment.js에 있다(출하전검사·이동승인서 목록과 함께 쓴다).
function ncVisibleList() {
  const from = periodFromMonths(document.getElementById('nc-filter-period')?.value);
  return ncMatchedList().filter(r => !from || !r.visitDate || r.visitDate >= from);
}
function showAllNcPeriod() {
  const sel = document.getElementById('nc-filter-period');
  if (sel) sel.value = '';
  renderNecropsyReports();
}

function renderNecropsyReports() {
  const all = load('necropsyReports');
  const list = ncVisibleList();
  const hidden = ncMatchedList().length - list.length;
  // 기간 때문에 안 보이는 건이 있으면 몇 건인지와 전체 보기 링크를 남긴다.
  const note = document.getElementById('nc-period-note');
  if (note) {
    note.style.display = hidden ? '' : 'none';
    note.innerHTML = hidden
      ? `선택한 기간보다 이전 기록 <strong>${hidden}건</strong>은 감춰져 있습니다. <a href="#" onclick="showAllNcPeriod(); return false;">전체 기간 보기</a>`
      : '';
  }
  // 삭제된 항목의 선택 표시가 남지 않도록, 지금 존재하는 id만 유지한다.
  const liveIds = new Set(all.map(r => r.id));
  ncSelectedIds.forEach(id => { if (!liveIds.has(id)) ncSelectedIds.delete(id); });

  const setDisabled = (id, v) => { const el = document.getElementById(id); if (el) el.disabled = v; };
  setDisabled('nc-print-btn', ncSelectedIds.size === 0);
  setDisabled('nc-pdf-btn', ncSelectedIds.size === 0);
  setDisabled('nc-kakao-btn', ncSelectedIds.size === 0);
  setDisabled('nc-edit-btn', ncSelectedIds.size !== 1);
  setDisabled('nc-delete-btn', ncSelectedIds.size === 0);

  const tbody = document.getElementById('nc-tbody');
  const empty = document.getElementById('nc-empty');
  const checkAll = document.getElementById('nc-check-all');
  if (!list.length) {
    tbody.innerHTML = ''; empty.style.display = '';
    const emptyMsg = empty.querySelector('p');
    if (emptyMsg) {
      if (!emptyMsg.dataset.default) emptyMsg.dataset.default = emptyMsg.textContent;
      emptyMsg.textContent = hidden
        ? '선택한 기간에는 작성한 부검소견서가 없습니다. 위의 "전체 기간 보기"를 누르면 이전 기록이 나옵니다.'
        : emptyMsg.dataset.default;
    }
    if (checkAll) checkAll.checked = false;
    return;
  }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(r => ncSelectedIds.has(r.id));
  const brief = t => { const s = (t || '').replace(/\s+/g, ' ').trim(); return s.length > 40 ? s.slice(0, 40) + '…' : (s || '-'); };
  // 줄을 누르면 바로 편집 화면을 연다. 체크박스 칸은 클릭이 줄로 번지지 않게 막는다.
  tbody.innerHTML = list.map(r => `
    <tr class="row-click" onclick="openNecropsyModal('${r.id}')">
      <td style="text-align:center" onclick="event.stopPropagation()"><input type="checkbox" ${ncSelectedIds.has(r.id) ? 'checked' : ''} onchange="toggleNcSelect('${r.id}', this.checked)"></td>
      <td style="white-space:nowrap">${ncEsc(ncSerial(r) || '-')}</td>
      <td>${ncEsc(r.visitDate || '-')}</td>
      <td><strong>${ncEsc(r.farmName)}</strong><div style="font-size:11px;color:var(--text-secondary)">${ncEsc(r.owner || '')}</div></td>
      <td>${ncEsc(r.species || '-')}</td>
      <td style="font-size:12px">${ncEsc(brief(r.finalOpinion))}</td>
      <td style="font-size:12px">${ncEsc(brief(r.prescription))}</td>
      <td>${ncEsc(r.issueDate || '-')}</td>
      <td style="text-align:center">${ncSignBadge(r)}</td>
    </tr>`).join('');
}

function toggleNcSelectAll(checked) {
  // 화면에 보이는 건만 고른다 — 기간·검색으로 감춰진 건까지 선택되면 모르는 채 삭제·인쇄된다.
  ncSelectedIds = checked ? new Set(ncVisibleList().map(r => r.id)) : new Set();
  renderNecropsyReports();
}
function toggleNcSelect(id, checked) {
  if (checked) ncSelectedIds.add(id); else ncSelectedIds.delete(id);
  renderNecropsyReports();
}

function editSelectedNecropsy() {
  if (ncSelectedIds.size !== 1) return;
  openNecropsyModal([...ncSelectedIds][0]);
}

async function deleteSelectedNecropsies() {
  if (!ncSelectedIds.size) return;
  if (!confirm(`선택한 부검소견서 ${ncSelectedIds.size}건을 삭제하시겠습니까?`)) return;
  try {
    for (const id of ncSelectedIds) await deleteRow('necropsyReports', id);
  } catch (e) { alert('삭제 실패: ' + e.message); return; }
  ncSelectedIds.clear();
  renderNecropsyReports();
}

// ─── 입력/편집 ─────────────────────────────────────────────────────────────
// 농장을 고르면 농장 등록/관리에 있는 정보로 채운다. force=false(편집 모달을 다시 열 때)는
// 비어 있는 칸만 채워서, 그때 발급한 값이 덮이지 않게 한다.
function onNcFarmChange(force) {
  const farm = load('farms').find(f => f.id === document.getElementById('nc-farm').value);
  const info = document.getElementById('nc-farm-info');
  if (!farm) {
    info.textContent = '농장을 선택하면 농장 등록/관리에 있는 이름·전화·주소·축종이 자동으로 채워집니다.';
    return;
  }
  const missing = [['이름', farm.owner], ['전화', farm.phone], ['주소', farm.address], ['축종', farm.type]]
    .filter(([, v]) => !v).map(([k]) => k);
  info.textContent = missing.length
    ? `농장 등록/관리에 ${missing.join('·')} 정보가 비어 있습니다. 아래 칸에 직접 적거나 농장 등록/관리에서 채워주세요.`
    : '농장 등록/관리의 정보를 불러왔습니다. 이 소견서에만 다르게 적으려면 아래 칸을 고치면 됩니다.';
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el && (force || !el.value)) el.value = val ?? '';
  };
  set('nc-owner', farm.owner);
  set('nc-phone', farm.phone);
  set('nc-address', farm.address);
  set('nc-species', farm.type);
}

function openNecropsyModal(id) {
  editingId.necropsyReport = id || null;
  const r = id ? load('necropsyReports').find(x => x.id === id) : null;
  document.getElementById('modal-nc-title').textContent = id ? '부검소견서(검안서) 편집' : '부검소견서(검안서) 작성';

  populateFarmSelect('nc-farm', r?.farmId || '');
  // 농장이 삭제된 옛 소견서도 농장명이 보이게, 목록에 없는 농장은 스냅샷 이름으로 한 줄 넣는다.
  const farmSel = document.getElementById('nc-farm');
  if (r && !r.farmId) {
    const opt = document.createElement('option');
    opt.value = ''; opt.textContent = `${r.farmName} (삭제된 농장)`; opt.selected = true;
    farmSel.insertBefore(opt, farmSel.children[1] || null);
  }
  const today = new Date().toISOString().slice(0, 10);
  const setVal = (elId, v) => { document.getElementById(elId).value = v ?? ''; };
  setVal('nc-doc-no', r?.docNo || ncNextDocNo());
  setVal('nc-visit-date', r?.visitDate || today);
  setVal('nc-issue-date', r?.issueDate || today);
  setVal('nc-owner', r?.owner);
  setVal('nc-phone', r?.phone);
  setVal('nc-address', r?.address);
  setVal('nc-species', r?.species);
  setVal('nc-farm-status', r?.farmStatus);
  setVal('nc-findings', r?.findings);
  setVal('nc-final-opinion', r?.finalOpinion);
  setVal('nc-prescription', r?.prescription);

  onNcFarmChange(false);
  updateNcSerialPreview();
  openModal('modal-necropsy');
  // 발급자 서명: 편집은 그 건을 따르고(예전 건은 도장), 새 건은 이 기기에서 마지막으로 쓴 방식.
  // 손 서명칸에는 그 건의 서명을, 없으면(새 건·도장이던 건) 이 기기에 기억해 둔 수의사 서명을 깔아 둔다.
  const mode = r ? ncSignModeOf(r) : ncLastSignMode();
  ncPad.reset(r && mode === 'sign' ? (r.signature || null) : vetLastSignature());
  setNcSignMode(mode);
}

async function saveNecropsy() {
  const farmId = document.getElementById('nc-farm').value;
  const visitDate = document.getElementById('nc-visit-date').value;
  const prev = editingId.necropsyReport ? load('necropsyReports').find(x => x.id === editingId.necropsyReport) : null;
  const farm = load('farms').find(f => f.id === farmId);
  // 농장이 삭제된 옛 소견서는 농장을 다시 고르지 않아도 스냅샷 이름으로 그대로 저장된다.
  const farmName = farm?.name || (prev && !prev.farmId ? prev.farmName : '');
  if (!farmName || !visitDate) { alert('농장과 방문일은 필수입니다.'); return; }
  const val = id => document.getElementById(id).value.trim();
  const data = {
    docNo: val('nc-doc-no'), visitDate,
    issueDate: document.getElementById('nc-issue-date').value || visitDate,
    farmId: farm?.id || null, farmName,
    owner: val('nc-owner'), phone: val('nc-phone'), address: val('nc-address'), species: val('nc-species'),
    farmStatus: val('nc-farm-status'), findings: val('nc-findings'),
    finalOpinion: val('nc-final-opinion'), prescription: val('nc-prescription'),
    createdByEmail: prev?.createdByEmail || await currentUserEmail(),
    signMode: ncSignMode,
    signature: ncSignMode === 'sign' ? ncPad.exportPng() : null,
  };
  let saved;
  try {
    if (editingId.necropsyReport) saved = await updateRow('necropsyReports', editingId.necropsyReport, data);
    else saved = await insertRow('necropsyReports', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  try {
    localStorage.setItem('ncSignMode', data.signMode);
  } catch (_) { /* 저장 공간이 없으면 기억만 못 한다 */ }
  if (data.signMode === 'sign') vetRememberSignature(data.signature);
  const isNew = !editingId.necropsyReport;
  editingId.necropsyReport = null;
  closeModal('modal-necropsy');
  populateNcFarmFilter();
  renderNecropsyReports();
  if (isNew && confirm('부검소견서를 저장했습니다. 지금 인쇄하시겠습니까?')) printNecropsy(saved.id);
}

// ─── 발급자 서명(✍️ 손 서명 / 🔴 도장) ───────────────────────────────────────
// 이동승인서와 같은 방식(서명칸은 js/signature.js 공용). 도장은 지금까지 찍던 병원 직인 그림이고,
// sign_mode가 없는 예전 건은 도장이다. 손 서명은 수의사 본인 것이라 이동승인서와 같이 기억해 쓴다.
const ncPad = sigPadCreate('nc-sig-canvas', { modalId: 'modal-necropsy', onChange: () => ncSigUpdateState() });
let ncSignMode = 'seal';
function ncSignModeOf(r) { return r && r.signMode === 'sign' ? 'sign' : 'seal'; }
function ncLastSignMode() {
  try { return localStorage.getItem('ncSignMode') === 'sign' ? 'sign' : 'seal'; } catch (_) { return 'seal'; }
}

function setNcSignMode(mode) {
  ncSignMode = mode === 'sign' ? 'sign' : 'seal';
  document.querySelectorAll('input[name="nc-sign-mode"]').forEach(x => { x.checked = x.value === ncSignMode; });
  document.getElementById('nc-sig-draw').hidden = ncSignMode === 'seal';
  document.getElementById('nc-seal-box').hidden = ncSignMode !== 'seal';
  document.getElementById('nc-sig-clear').hidden = ncSignMode === 'seal';
  if (ncSignMode === 'sign') requestAnimationFrame(() => ncPad.redraw()); // 숨겨져 있던 캔버스는 폭이 0이었다
  ncSigUpdateState();
}

function ncSigUpdateState() {
  const el = document.getElementById('nc-sig-state');
  if (!el) return;
  const has = ncSignMode === 'seal' || ncPad.hasInk();
  el.textContent = ncSignMode === 'seal' ? '✓ 도장 — 「최동명 수의사」 오른쪽에 병원 직인이 찍힙니다'
    : has ? '✓ 서명됨' : '서명 없음 — 비워 두면 서명 자리가 빈 채로 인쇄되어 직접 서명할 수 있습니다';
  el.className = has ? 'pr-sig-state ok' : 'pr-sig-state';
}

function clearNcSignature() { ncPad.clear(); }

function ncSignBadge(r) {
  if (ncSignModeOf(r) === 'seal') return '<span class="badge badge-red" title="병원 직인">도장</span>';
  return r.signature ? '<span class="badge badge-green">서명</span>'
    : '<span class="text-muted" style="font-size:11px" title="손 서명을 고르고 비워 둔 소견서입니다 — 종이에 직접 서명하세요">없음</span>';
}

// 손 서명 크기: 높이 18mm(직인과 비슷한 무게), 폭은 46mm까지(넘으면 비율대로 줄인다).
function ncSigSize(url) {
  const size = sigPngSize(url);
  let h = 18, w = size ? h * size.w / size.h : 36;
  if (w > 46) { h = h * 46 / w; w = 46; }
  return { w, h };
}

// 세 줄(병원명·직함·수의사) 오른쪽에 찍는 그림 — 도장이면 직인, 손 서명이면 서명, 서명이 비었으면 없음.
function ncSignImg(r) {
  if (ncSignModeOf(r) === 'seal') return `<img class="nc-stamp" src="${NC_STAMP_SRC}" alt="">`;
  if (!r.signature) return '';
  const { w, h } = ncSigSize(r.signature);
  return `<img class="nc-sig-img" src="${ncEsc(r.signature)}" alt="" style="width:${w.toFixed(1)}mm;height:${h.toFixed(1)}mm;margin-top:${(-h / 2).toFixed(1)}mm">`;
}

// ─── A4 인쇄 (원본 서식의 1~8번 항목 순서 + 대한동물병원 직인) ───────────────
// buildNecropsyHtml()은 한 건의 .print-page 마크업만 만든다. 인쇄·카톡 발송이 같은 마크업을 쓴다.
function buildNecropsyHtml(r) {
  const text = v => ncEsc(v || '').replace(/\n/g, '<br>');
  const dateKo = d => (d ? rxFormatDateKo(d) : '');
  const contact = [
    `면허번호 : ${RX_CLINIC.licenseNo}`,
    NC_ISSUER.address,
    `전화 : ${RX_CLINIC.phone}　　팩스 : ${NC_ISSUER.fax}`,
    `이메일 : ${NC_ISSUER.email}`,
  ];
  const longRow = (no, label, value) => `
      <tr class="nc-long">
        <td class="num">${no}</td><td class="lbl">${label}</td>
        <td class="val" colspan="3">${text(value)}</td>
      </tr>`;
  return `
  <div class="print-page nc-page">
    <div class="nc-frame">
      <div class="nc-head">
        <div class="nc-title">부검소견서(검안서)</div>
        <div class="nc-docno">No. ${ncEsc(ncSerial(r))}</div>
      </div>
      <table class="nc-table">
        <colgroup><col style="width:7%"><col style="width:16%"><col style="width:37%"><col style="width:12%"><col style="width:28%"></colgroup>
        <tr>
          <td class="num">1</td><td class="lbl">농 장 명</td><td class="val">${ncEsc(r.farmName || '')}</td>
          <td class="lbl">축 종</td><td class="val">${ncEsc(r.species || '')}</td>
        </tr>
        <tr>
          <td class="num">2</td><td class="lbl">이 　 름</td><td class="val">${ncEsc(r.owner || '')}</td>
          <td class="lbl">전 화</td><td class="val">${ncEsc(r.phone || '')}</td>
        </tr>
        <tr>
          <td class="num">3</td><td class="lbl">주 　 소</td><td class="val" colspan="3">${ncEsc(r.address || '')}</td>
        </tr>
        <tr>
          <td class="num">4</td><td class="lbl">방 문 일</td><td class="val" colspan="3">${dateKo(r.visitDate)}</td>
        </tr>
        ${longRow(5, '농장상황', r.farmStatus)}
        ${longRow(6, '부검소견', r.findings)}
        ${longRow(7, '최종소견', r.finalOpinion)}
        ${longRow(8, '처 　 방', r.prescription)}
      </table>
      <div class="nc-foot">
        <div class="nc-issue-date">발급일 : ${dateKo(r.issueDate)}</div>
        <div class="nc-issuer">
          <div class="nc-issuer-name">
            <div>${RX_CLINIC.name}</div>
            <div>${NC_ISSUER_TITLE}</div>
            <div>${RX_CLINIC.vetName} 수의사</div>
            ${ncSignImg(r)}
          </div>
          <div class="nc-issuer-info">${contact.join('<br>')}</div>
        </div>
      </div>
    </div>
  </div>`;
}

function printNecropsy(id) {
  const r = load('necropsyReports').find(x => x.id === id);
  if (!r) return;
  document.getElementById('print-area').innerHTML = buildNecropsyHtml(r);
  setTimeout(() => window.print(), 200);
}

function ncSelectedList() {
  return ncSorted(load('necropsyReports').filter(r => ncSelectedIds.has(r.id)));
}

function printSelectedNecropsies() {
  const list = ncSelectedList();
  if (!list.length) { alert('인쇄할 항목을 먼저 체크해주세요.'); return; }
  document.getElementById('print-area').innerHTML = list.map(buildNecropsyHtml).join('');
  setTimeout(() => window.print(), 200);
}

// 체크한 소견서를 인쇄 모양 그대로 이미지로 만들어 카카오톡으로 보낸다(js/kakao.js의 kakaoSendPrintPages).
function kakaoSendSelectedNecropsies() {
  const list = ncSelectedList();
  if (!list.length) { alert('카카오톡으로 보낼 항목을 먼저 체크해주세요.'); return; }
  const first = list[0].farmName || '';
  return kakaoSendPrintPages({
    htmls: list.map(buildNecropsyHtml),
    title: list.length === 1 ? `${first} 부검소견서` : `${first} 외 ${list.length - 1}건 부검소견서`,
    btn: document.getElementById('nc-kakao-btn'),
    isEnabled: () => ncSelectedIds.size > 0,
  });
}

// ─── 엑셀 출력 ─────────────────────────────────────────────────────────────
// 원본 파일과 같은 구성으로 저장한다: 첫 시트 「발급대장」(한 줄에 한 건) + 건마다 서식 시트 한 장.
// 체크한 건이 있으면 그 건들만, 없으면 방문일 구간에 드는 건을 전부 담는다.
// ExcelJS 불러오기(loadExcelJs)는 js/preShipment.js의 것을 그대로 쓴다.
function ncExcelRange() {
  return { from: document.getElementById('nc-xl-from').value, to: document.getElementById('nc-xl-to').value };
}

function ncExcelUseSelected() {
  return ncSelectedIds.size > 0 && document.getElementById('nc-xl-selected')?.checked;
}

function ncExcelTargets() {
  const { from, to } = ncExcelRange();
  const all = load('necropsyReports');
  const list = ncExcelUseSelected()
    ? all.filter(r => ncSelectedIds.has(r.id))
    : all.filter(r => r.visitDate && (!from || r.visitDate >= from) && (!to || r.visitDate <= to));
  // 발급대장은 발급번호 순(같으면 방문일 순)
  return list.sort((a, b) =>
    (parseInt(a.docNo, 10) || 0) - (parseInt(b.docNo, 10) || 0) ||
    (a.visitDate || '').localeCompare(b.visitDate || ''));
}

function openNcExcelModal() {
  // 기본 구간: 이번 달 1일 ~ 말일(로컬 날짜)
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const y = now.getFullYear(), m = now.getMonth() + 1;
  document.getElementById('nc-xl-from').value = `${y}-${pad(m)}-01`;
  document.getElementById('nc-xl-to').value = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
  const selWrap = document.getElementById('nc-xl-selected-wrap');
  const selBox = document.getElementById('nc-xl-selected');
  selWrap.style.display = ncSelectedIds.size ? '' : 'none';
  selBox.checked = ncSelectedIds.size > 0;
  document.getElementById('nc-xl-selected-label').textContent = `체크한 ${ncSelectedIds.size}건만 저장`;
  updateNcExcelCount();
  openModal('modal-nc-excel');
}

// 파일은 대상이 정해질 때마다 미리 만들어 두고 "엑셀 저장"을 누르면 곧바로 내려받는다
// (클릭 뒤에 파일을 만들면 일부 브라우저가 자동 다운로드로 보고 막는다 — 출하전검사와 같은 이유).
let ncXlPrepared = null;
let ncXlSeq = 0;

function updateNcExcelCount() {
  const useSel = ncExcelUseSelected();
  document.getElementById('nc-xl-from').disabled = useSel;
  document.getElementById('nc-xl-to').disabled = useSel;
  const list = ncExcelTargets();
  const countEl = document.getElementById('nc-xl-count');
  const btn = document.getElementById('nc-xl-btn');
  ncXlPrepared = null;
  ncXlSeq++;
  if (!list.length) {
    countEl.textContent = '해당 구간에 방문일이 드는 부검소견서가 없습니다.';
    btn.disabled = true;
    return;
  }
  const summary = `${useSel ? '체크한 항목' : '해당 구간'}: ${list.length}건 (발급대장 1장 + 서식 ${list.length}장)`;
  countEl.textContent = `${summary} — 파일 준비 중...`;
  btn.disabled = true;
  const seq = ncXlSeq;
  buildNcExcelFile(list, useSel ? {} : ncExcelRange()).then(file => {
    if (seq !== ncXlSeq) return; // 그사이 대상이 바뀜
    ncXlPrepared = file;
    countEl.textContent = summary;
    btn.disabled = false;
  }).catch(e => {
    if (seq !== ncXlSeq) return;
    countEl.textContent = `${summary} — 파일을 만들지 못했습니다: ${e.message}`;
  });
}

function exportNcExcel() {
  if (!ncXlPrepared) { alert('파일을 준비하는 중입니다. 잠시 후 다시 눌러주세요.'); return; }
  const url = URL.createObjectURL(ncXlPrepared.blob);
  const a = document.createElement('a');
  a.download = ncXlPrepared.fileName;
  a.href = url;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  closeModal('modal-nc-excel');
}

// 엑셀 날짜는 UTC 자정 값으로 넣어야 시간대와 상관없이 같은 날짜로 보인다.
function ncXlDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

// 줄바꿈이 있는 긴 글이 칸에서 잘리지 않게, 글자 수로 줄 수를 어림해 행 높이를 정한다.
function ncXlLines(textValue, charsPerLine) {
  return String(textValue || '').split('\n')
    .reduce((n, line) => n + Math.max(1, Math.ceil([...line].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0) / charsPerLine)), 0);
}

async function buildNcExcelFile(list, range) {
  const first = list[0], last = list[list.length - 1];
  const span = range.from || range.to
    ? `${range.from || first.visitDate}_${range.to || last.visitDate}`
    : `No${first.docNo || ''}${list.length > 1 ? `-${last.docNo || ''}` : ''}`;
  const fileName = `부검소견서_${span}.xlsx`;
  await loadExcelJs();
  const wb = new ExcelJS.Workbook();
  const thin = { style: 'thin' };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const font = (size, bold) => ({ name: '맑은 고딕', size, bold: !!bold });

  // ── 발급대장 ──
  const ledger = wb.addWorksheet('발급대장');
  const cols = [
    ['No.', 20, r => ncSerial(r)],
    ['방문일', 12, r => ncXlDate(r.visitDate)],
    ['이름', 10, r => r.owner || ''],
    ['농장명', 16, r => r.farmName || ''],
    ['주소', 34, r => r.address || ''],
    ['전화', 15, r => r.phone || ''],
    ['축종', 9, r => r.species || ''],
    ['농장상황', 34, r => r.farmStatus || ''],
    ['부검소견', 40, r => r.findings || ''],
    ['최종소견', 30, r => r.finalOpinion || ''],
    ['처방', 30, r => r.prescription || ''],
    ['발급일', 12, r => ncXlDate(r.issueDate)],
  ];
  ledger.mergeCells(1, 1, 1, cols.length);
  ledger.getCell('A1').value = '부검소견서(검안서) 발급대장';
  ledger.getCell('A1').font = font(16, true);
  ledger.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  ledger.getRow(1).height = 32;
  cols.forEach(([head, width], i) => {
    ledger.getColumn(i + 1).width = width;
    const c = ledger.getCell(3, i + 1);
    c.value = head; c.font = font(10, true); c.border = box;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0F8' } };
  });
  ledger.getRow(3).height = 24;
  list.forEach((r, idx) => {
    const row = 4 + idx;
    let lines = 1;
    cols.forEach(([head, width, get], i) => {
      const c = ledger.getCell(row, i + 1);
      const v = get(r);
      c.value = v; c.font = font(10); c.border = box;
      const isLong = width >= 30;
      const isNo = i === 0;
      c.alignment = { horizontal: isLong ? 'left' : 'center', vertical: 'middle', wrapText: true };
      if (v instanceof Date) c.numFmt = 'yyyy-mm-dd';
      if (typeof v === 'string' && !isNo) lines = Math.max(lines, ncXlLines(v, width * 0.95));
    });
    ledger.getRow(row).height = Math.max(22, lines * 15);
  });
  ledger.views = [{ state: 'frozen', ySplit: 3 }];
  ledger.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  // ── 서식 시트(건마다 한 장) ──
  let stampId = null;
  try {
    const res = await fetch(NC_STAMP_SRC);
    if (res.ok) stampId = wb.addImage({ buffer: await res.arrayBuffer(), extension: 'png' });
  } catch (e) { /* 직인 그림을 못 읽어도 내용은 그대로 저장한다 */ }

  const sigIds = new Map(); // 같은 서명은 그림 하나를 여러 시트에서 같이 쓴다
  const used = new Set(['발급대장']);
  for (const r of list) {
    // 시트 이름: 31자 이내, 쓸 수 없는 문자(\ / ? * [ ] :) 제거, 겹치면 뒤에 번호를 붙인다.
    const base = `${r.docNo || ''}_${r.farmName || ''}`.replace(/[\\/?*[\]:]/g, '').slice(0, 27) || '서식';
    let name = base, n = 2;
    while (used.has(name)) name = `${base}(${n++})`;
    used.add(name);
    const ws = wb.addWorksheet(name);
    [7.2, 13.6, 30.1, 8.7, 14.1, 8.7, 8.7].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    const put = (addr, v, size, align = {}, bold = false) => {
      const c = ws.getCell(addr);
      c.value = v; c.font = font(size, bold);
      c.alignment = { vertical: 'middle', ...align };
      return c;
    };
    ws.mergeCells('A1:G1');
    put('A1', '부검소견서(검안서)', 18, { horizontal: 'center' }, true);
    ws.getRow(1).height = 32.4;
    put('A2', 'No.', 10, { horizontal: 'center' });
    put('B2', ncSerial(r), 10, { horizontal: 'left' });
    ws.getRow(2).height = 21.6;
    ws.getRow(3).height = 17.4;

    const shortRows = [
      [4, 1, '농장명 :', r.farmName, '축종 :', r.species],
      [6, 2, '이   름 :', r.owner, '전화 :', r.phone],
      [8, 3, '주   소 :', r.address],
      [10, 4, '방문일 :', r.visitDate ? rxFormatDateKo(r.visitDate) : ''],
    ];
    shortRows.forEach(([row, no, label, value, label2, value2]) => {
      ws.getRow(row).height = 25.2; ws.getRow(row + 1).height = 12;
      put(`A${row}`, no, 16, { horizontal: 'center' });
      put(`B${row}`, label, 16);
      if (label2 == null) ws.mergeCells(`C${row}:G${row}`);
      put(`C${row}`, value || '', 14, { horizontal: 'left', wrapText: true });
      if (label2 != null) {
        put(`D${row}`, label2, 16);
        ws.mergeCells(`E${row}:G${row}`);
        put(`E${row}`, value2 || '', 14, { horizontal: 'left', wrapText: true });
      }
    });
    const longRows = [
      [12, 5, '농장상황 :', r.farmStatus], [14, 6, '부검소견 :', r.findings],
      [16, 7, '최종소견 :', r.finalOpinion], [18, 8, '처   방 : ', r.prescription],
    ];
    longRows.forEach(([row, no, label, value]) => {
      // 긴 글은 C~G를 합친 칸에 줄바꿈으로 넣고, 줄 수만큼 행 높이를 늘린다(합친 칸은 엑셀이 자동으로 높이를 안 맞춘다).
      const lines = ncXlLines(value, 46);
      ws.getRow(row).height = Math.max(25.2, lines * 20 + 6);
      ws.getRow(row + 1).height = 12;
      put(`A${row}`, no, 16, { horizontal: 'center', vertical: 'top' });
      put(`B${row}`, label, 16, { vertical: 'top' });
      ws.mergeCells(`C${row}:G${row}`);
      put(`C${row}`, value || '', 13, { horizontal: 'left', vertical: 'top', wrapText: true });
    });

    ws.getRow(20).height = 13.95;
    put('A21', '⃞', 14, { horizontal: 'center' });
    put('B21', '발급일 :', 14);
    put('C21', r.issueDate ? rxFormatDateKo(r.issueDate) : '', 14, { horizontal: 'left' });
    put('D21', RX_CLINIC.name, 14);
    put('D22', NC_ISSUER_TITLE, 14);
    put('D23', `${RX_CLINIC.vetName}수의사`, 14);
    [21, 22, 23].forEach(row => { ws.getRow(row).height = 22; });
    put('D25', `면허번호 : ${RX_CLINIC.licenseNo}`, 10);
    put('D26', NC_ISSUER.address, 10);
    put('D27', `전화 : ${RX_CLINIC.phone}`, 10);
    put('F27', `팩스 : ${NC_ISSUER.fax}`, 10);
    put('D28', `이메일 : ${NC_ISSUER.email}`, 10);
    // 직인: 원본과 같은 자리(E~G열, 발급일 줄부터 면허번호 줄까지)에 같은 크기로 얹는다.
    // 손 서명 건은 직인 대신 서명을 세 줄(21~23행) 오른쪽에 얹는다. 비워 둔 손 서명 건은 아무것도 안 얹는다.
    if (ncSignModeOf(r) === 'seal') {
      if (stampId != null) ws.addImage(stampId, { tl: { col: 4.25, row: 18.3 }, ext: { width: 186, height: 169 } });
    } else if (r.signature) {
      if (!sigIds.has(r.signature)) sigIds.set(r.signature, wb.addImage({ base64: r.signature.slice(r.signature.indexOf(',') + 1), extension: 'png' }));
      // 자리는 픽셀 단위(EMU, 1px = 9525)로 정한다 — ExcelJS는 col: 4.7 같은 소수 열을 실제 열 폭이 아닌 작은 단위로
      // 바꿔서, 소수로 주면 거의 움직이지 않는다(실측). 왼쪽 끝은 직인 그림에서 실제 도장이 시작하는 자리(E열 + 56px —
      // 「대한동물병원」 글자가 E열까지 넘어와 있다), 세로는 세 줄(21~23행, 22pt × 3 ≈ 88px)의 가운데.
      // 크기는 높이 72px까지, 폭은 G열 끝을 넘지 않게 170px까지.
      const size = sigPngSize(r.signature);
      let h = 72, w = size ? h * size.w / size.h : 170;
      if (w > 170) { h = h * 170 / w; w = 170; }
      const EMU = 9525;
      ws.addImage(sigIds.get(r.signature), {
        tl: { nativeCol: 4, nativeColOff: 56 * EMU, nativeRow: 20, nativeRowOff: Math.round(Math.max(0, 46 - h / 2) * EMU) },
        ext: { width: Math.round(w), height: Math.round(h) },
      });
    }
    ws.pageSetup = {
      paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1,
      horizontalCentered: true, margins: { left: 0.6, right: 0.6, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
    };
  }

  const buf = await wb.xlsx.writeBuffer();
  return { fileName, blob: new Blob([buf], { type: 'application/octet-stream' }) };
}
