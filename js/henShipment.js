// ─── 공수의 업무: 산란성계 출하대장 (AI노계출하.xlsx 「검사의뢰서」) ──────────
// 산란성계(노계) 농장이 도축장으로 출하하기 전 정밀검사를 의뢰하는 서식.
// 원본 10개 항목 중 6(시료종류 및 수량)·7(검사항목)·10(기타사항)은 매번 같은
// 문구라 입력칸을 두지 않고 아래 상수로 고정한다. 축종(항목1)도 이 서식 자체가
// "산란성계" 전용이라 항상 "산란계"로 고정 — 별도 입력칸이 없다.
const HS_FIXED = {
  species: '산란계',
  sampleSpec: '(근육, 지방) 각 6수분',
  testItems: '살충제 34종',
  etcNote: '살충제 사용한적 없슴',
};
const HS_REQUEST_ORG = '파주시청';

// 일련번호 자동표기: yy-03-그 해로 이미 등록된 건수 다음 번호(예: 26-03-31, -32).
// "03"은 이 서식 고유의 고정 자릿값(원본 문서번호 체계)이다. preShipment.js의
// psNextDocNo와 같은 패턴 — yy-03- 로 시작하는 기존 docNo 중 가장 큰 순번 + 1.
function hsNextDocNo(dateStr) {
  const d = dateStr ? new Date(dateStr + 'T00:00:00') : new Date();
  const yy = String(d.getFullYear()).slice(2);
  const prefix = `${yy}-03-`;
  const used = load('henShipments')
    .filter(h => (h.docNo || '').startsWith(prefix))
    .map(h => Number((h.docNo || '').slice(prefix.length)) || 0);
  return `${prefix}${used.length ? Math.max(...used) + 1 : 1}`;
}

// 신청일을 바꾸면 그 날짜(연도) 기준으로 다시 제안한다. 편집 중이거나 사용자가
// 직접 적어둔 상태면 건드리지 않는다(preShipment.js의 onPsSampledAtChange와 같은 패턴).
function onHsAppliedAtChange() {
  const docNoEl = document.getElementById('hs-doc-no');
  if (editingId.henShipment || docNoEl.dataset.manualEdit === '1') return;
  docNoEl.value = hsNextDocNo(document.getElementById('hs-applied-at').value);
}

// 농장을 고르면 축주명·주소·연락처를 자동으로 채운다(이미 직접 고친 칸은 덮지 않음).
function onHsFarmChange(force) {
  const farm = load('farms').find(f => f.id === document.getElementById('hs-farm').value);
  const info = document.getElementById('hs-farm-info');
  if (!farm) {
    info.textContent = '농장을 선택하면 축주명·주소·연락처가 자동으로 채워집니다.';
    return;
  }
  info.textContent = [`축주 ${farm.owner || '-'}`, `연락처 ${farm.phone || '-'}`, `소재지 ${farm.address || '-'}`].join(' · ');
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el && (force || !el.value)) el.value = val ?? '';
  };
  set('hs-owner', farm.owner);
  set('hs-address', farm.address);
  set('hs-phone', farm.phone);
  onHsOwnerInput(); // 도장은 농장주 이름으로 만든다
}

// ─── 목록 ───────────────────────────────────────────────────────────────────
function populateHsFarmFilter() {
  const sel = document.getElementById('hs-filter-farm');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">전체 농장</option>' + farmsByOwner().map(f =>
    `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${f.name} (${f.owner})</option>`
  ).join('');
}

// 목록 왼쪽 체크박스로 고른 여러 건을 인쇄·삭제에, 정확히 한 건일 때 편집에 쓴다
// (처방전 발급·출하전검사·이동승인서와 같은 패턴).
let hsSelectedIds = new Set();

function toggleHsSelectAll(checked) {
  const ids = load('henShipments').map(h => h.id);
  hsSelectedIds = checked ? new Set(ids) : new Set();
  renderHenShipments();
}
function toggleHsSelect(id, checked) {
  if (checked) hsSelectedIds.add(id); else hsSelectedIds.delete(id);
  renderHenShipments();
}

function renderHenShipments() {
  const q = document.getElementById('hs-search')?.value || '';
  const ff = document.getElementById('hs-filter-farm')?.value || '';
  const list = load('henShipments').filter(h =>
    searchMatchAny([h.farmName, h.owner], q) &&
    (!ff || h.farmId === ff)
  // 최근 신청일(없으면 출하일)이 위로 오게 한다. 저장소는 등록 순(오래된 것 먼저)이라 먼저
  // 뒤집은 뒤 안정 정렬하면 같은 날짜 안에서도 나중에 등록한 것이 위로 온다.
  ).reverse().sort((a, b) =>
    (b.appliedAt || b.shipDate || '').localeCompare(a.appliedAt || a.shipDate || ''));
  const liveIds = new Set(load('henShipments').map(h => h.id));
  hsSelectedIds.forEach(id => { if (!liveIds.has(id)) hsSelectedIds.delete(id); });

  const printBtn = document.getElementById('hs-print-btn');
  const kakaoBtn = document.getElementById('hs-kakao-btn');
  const editBtn = document.getElementById('hs-edit-btn');
  const deleteBtn = document.getElementById('hs-delete-btn');
  if (printBtn) printBtn.disabled = hsSelectedIds.size === 0;
  const pdfBtn = document.getElementById('hs-pdf-btn');
  if (pdfBtn) pdfBtn.disabled = hsSelectedIds.size === 0;
  if (kakaoBtn) kakaoBtn.disabled = hsSelectedIds.size === 0;
  if (editBtn) editBtn.disabled = hsSelectedIds.size !== 1;
  if (deleteBtn) deleteBtn.disabled = hsSelectedIds.size === 0;

  const tbody = document.getElementById('hs-tbody');
  const empty = document.getElementById('hs-empty');
  const checkAll = document.getElementById('hs-check-all');
  if (!list.length) {
    tbody.innerHTML = ''; empty.style.display = '';
    if (checkAll) checkAll.checked = false;
    return;
  }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(h => hsSelectedIds.has(h.id));
  // 줄을 누르면 바로 편집 화면을 연다(row-click = 손가락 커서). 체크박스 칸은 클릭이 줄로
  // 번지지 않게 막아서, 인쇄·삭제할 건을 체크할 때 편집창이 열리지 않게 한다.
  tbody.innerHTML = list.map(h => `
    <tr class="row-click" onclick="openHenShipmentModal('${h.id}')">
      <td style="text-align:center" onclick="event.stopPropagation()"><input type="checkbox" ${hsSelectedIds.has(h.id) ? 'checked' : ''} onchange="toggleHsSelect('${h.id}', this.checked)"></td>
      <td>${h.docNo || '-'}</td>
      <td>${h.appliedAt || '-'}</td>
      <td><strong>${h.farmName}</strong><div style="font-size:11px;color:var(--text-secondary)">${h.owner || ''}</div></td>
      <td>${h.shipCount != null ? Number(h.shipCount).toLocaleString() + '수' : '-'}</td>
      <td>${h.shipWeek != null ? h.shipWeek + '주령' : '-'}</td>
      <td>${h.shipDate || '-'}</td>
      <td>${h.slaughterhouse || '-'}</td>
      <td style="text-align:center">${hsSignBadge(h)}</td>
    </tr>`).join('');
}

function editSelectedHenShipment() {
  if (hsSelectedIds.size !== 1) return;
  openHenShipmentModal([...hsSelectedIds][0]);
}

async function deleteSelectedHenShipments() {
  if (!hsSelectedIds.size) return;
  if (!confirm(`선택한 산란성계 출하대장 ${hsSelectedIds.size}건을 삭제하시겠습니까?`)) return;
  try {
    for (const id of hsSelectedIds) await deleteRow('henShipments', id);
  } catch (e) { alert('삭제 실패: ' + e.message); return; }
  hsSelectedIds.clear();
  renderHenShipments();
}

// ─── 입력/편집 ─────────────────────────────────────────────────────────────
function openHenShipmentModal(id) {
  editingId.henShipment = id || null;
  const hs = id ? load('henShipments').find(x => x.id === id) : null;
  document.getElementById('modal-hs-title').textContent = id ? '산란성계 출하대장 편집' : '산란성계 출하대장 작성';

  const today = new Date().toISOString().slice(0, 10);
  populateFarmSelect('hs-farm', hs?.farmId || '');
  document.getElementById('hs-owner').value = hs?.owner || '';
  document.getElementById('hs-address').value = hs?.address || '';
  document.getElementById('hs-phone').value = hs?.phone || '';
  document.getElementById('hs-ship-count').value = hs?.shipCount ?? '';
  document.getElementById('hs-ship-week').value = hs?.shipWeek ?? '';
  document.getElementById('hs-ship-date').value = hs?.shipDate || '';
  document.getElementById('hs-slaughterhouse').value = hs?.slaughterhouse || '';
  document.getElementById('hs-reexam').checked = !!hs?.reexam;
  document.getElementById('hs-applied-at').value = hs?.appliedAt || today;
  document.getElementById('hs-request-org').value = hs?.requestOrg || HS_REQUEST_ORG;

  const docNoEl = document.getElementById('hs-doc-no');
  docNoEl.value = hs?.docNo || hsNextDocNo(hs?.appliedAt || today);
  delete docNoEl.dataset.manualEdit;

  onHsFarmChange(false);
  openModal('modal-hen-shipment');
  // 서명 방식: 편집은 그 건을 따르고(서명 그림 없이 저장된 옛 건은 출력과 같게 도장), 새 건은 이 기기에서
  // 마지막으로 쓴 방식(처음엔 도장 — 예전 출하대장은 서명란이 늘 채워져 나왔다).
  const mode = hs ? (hs.signMode === 'seal' || (!hs.signature && hs.signMode !== 'sign') ? 'seal' : 'sign')
    : (localStorage.getItem('hsSignMode') === 'sign' ? 'sign' : 'seal');
  hsPad.reset(mode === 'seal' ? null : (hs?.signature || null));
  setHsSignMode(mode);
}

async function saveHenShipment() {
  if (hsSignMode === 'seal') await sealLoadFont(sealName(hsSignerInput()));
  const farmId = document.getElementById('hs-farm').value;
  const appliedAt = document.getElementById('hs-applied-at').value;
  if (!farmId || !appliedAt) { alert('농장과 신청일은 필수입니다.'); return; }
  const farm = load('farms').find(f => f.id === farmId);
  const val = id => document.getElementById(id).value.trim();
  const numVal = id => { const v = document.getElementById(id).value; return v === '' ? null : Number(v); };
  const data = {
    docNo: val('hs-doc-no'), farmId, farmName: farm.name,
    owner: val('hs-owner'), address: val('hs-address'), phone: val('hs-phone'),
    shipCount: numVal('hs-ship-count'), shipWeek: numVal('hs-ship-week'),
    shipDate: val('hs-ship-date'), slaughterhouse: val('hs-slaughterhouse'),
    reexam: document.getElementById('hs-reexam').checked,
    appliedAt, requestOrg: val('hs-request-org'),
    signMode: hsSignMode,
    signature: hsSignMode === 'seal' ? sealMakeDataUrl(hsSignerInput()) : hsPad.exportPng(),
    createdByEmail: await currentUserEmail(),
  };
  let saved;
  try {
    if (editingId.henShipment) saved = await updateRow('henShipments', editingId.henShipment, data);
    else saved = await insertRow('henShipments', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  try { localStorage.setItem('hsSignMode', hsSignMode); } catch (_) {}
  const isNew = !editingId.henShipment;
  editingId.henShipment = null;
  closeModal('modal-hen-shipment');
  populateHsFarmFilter();
  renderHenShipments();
  if (isNew && confirm('산란성계 출하대장을 저장했습니다. 지금 인쇄하시겠습니까?')) printHenShipment(saved.id);
}

// ─── 농장주 서명(✍️ 손 서명 / 🔴 도장) ─────────────────────────────────────────
// 입식신고와 같은 방식 — 서명칸·도장 그림은 js/signature.js 공용 부품을 쓴다. 도장은 「2. 농장주」 이름으로
// 만들고(여러 명이면 첫 사람), 저장할 때 그림(PNG)으로 같이 저장해 어느 기기에서 출력해도 같은 도장이 찍힌다.
const hsPad = sigPadCreate('hs-sig-canvas', { modalId: 'modal-hen-shipment', onChange: () => hsSigUpdateState() });
let hsSignMode = 'seal';
function hsSignerOf(hs) { return String(hs.owner || '').split(/[,，]/)[0].trim(); }
function hsSignerInput() { return hsSignerOf({ owner: document.getElementById('hs-owner')?.value }); }

function setHsSignMode(mode) {
  hsSignMode = mode === 'sign' ? 'sign' : 'seal';
  document.querySelectorAll('input[name="hs-sign-mode"]').forEach(r => { r.checked = r.value === hsSignMode; });
  document.getElementById('hs-sig-draw').hidden = hsSignMode === 'seal';
  document.getElementById('hs-seal-box').hidden = hsSignMode !== 'seal';
  document.getElementById('hs-sig-clear').hidden = hsSignMode === 'seal';
  if (hsSignMode === 'seal') hsRenderSealPreview();
  else requestAnimationFrame(() => hsPad.redraw()); // 숨겨져 있던 캔버스는 폭이 0이었다
  hsSigUpdateState();
}

let hsSealTimer = null;
function onHsOwnerInput() {
  if (hsSignMode !== 'seal') return;
  clearTimeout(hsSealTimer);
  hsSealTimer = setTimeout(hsRenderSealPreview, 150);
}

async function hsRenderSealPreview() {
  const name = hsSignerInput();
  const img = document.getElementById('hs-seal-img');
  const draw = () => { const url = sealMakeDataUrl(name); img.hidden = !url; if (url) img.src = url; hsSigUpdateState(); };
  draw(); // 글꼴을 받기 전에도 바로 보여 주고, 받으면 다시 그린다
  await sealLoadFont(sealName(name));
  if (hsSignMode === 'seal' && hsSignerInput() === name) draw();
}

function hsSigUpdateState() {
  const el = document.getElementById('hs-sig-state');
  if (!el) return;
  let has, text;
  if (hsSignMode === 'seal') {
    has = !!sealName(hsSignerInput());
    text = has ? '✓ 도장 — 「(서명 또는 인)」 위에 찍힙니다' : '위 「2. 농장주」에 이름을 넣으면 그 이름으로 도장이 만들어집니다';
  } else {
    has = hsPad.hasInk();
    text = has ? '✓ 서명됨' : '서명 없음 — 비워 두면 서명칸이 빈 채로 인쇄되어 직접 서명·날인할 수 있습니다';
  }
  el.textContent = text;
  el.className = has ? 'pr-sig-state ok' : 'pr-sig-state';
}

function clearHsSignature() { hsPad.clear(); }

function hsAutoSeal(hs) { return signAutoSeal(hs, hsSignerOf(hs)); }
// 출력 전에 도장 글꼴을 받아 둔다(이미 받은 글자면 바로 끝난다).
function hsPrepareSeals(list) { return sealPrepareFont(list.filter(hsAutoSeal).map(hsSignerOf)); }

function hsEscAttr(v) { return String(v).replace(/[&"<>]/g, c => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c])); }

// 목록 「서명」 칸 — 출력에 무엇이 찍히는지(서명 그림이 없는 옛 건은 농장주 이름 도장).
function hsSignBadge(h) {
  if (h.signature) return h.signMode === 'seal' ? '<span class="badge badge-red">도장</span>' : '<span class="badge badge-green">서명</span>';
  if (hsAutoSeal(h)) return `<span class="badge badge-red" title="저장된 서명이 없어 농장주(${hsEscAttr(hsSignerOf(h))}) 이름으로 도장을 찍어 출력합니다">도장</span>`;
  return `<span class="text-muted" style="font-size:11px" title="${h.signMode === 'sign' ? '손 서명을 고르고 비워 둔 출하대장입니다 — 종이에 직접 서명하세요' : '농장주 이름이 없어 도장을 만들 수 없습니다'}">없음</span>`;
}

// 「(서명 또는 인)」 위에 서명(또는 도장) 그림을 겹쳐 놓는다. 크기는 mm로 정해 둔다(html2canvas가
// object-fit을 못 그려, PDF·카톡 이미지에서도 비율이 맞게).
function hsSignSlot(hs) {
  const sig = signOf(hs, hsSignerOf(hs));
  let img = '', slot = '';
  if (sig) {
    const size = sigPngSize(sig.url);
    let h = sig.seal ? 18 : 16, w = size ? h * size.w / size.h : 36;
    if (w > 44) { h = h * 44 / w; w = 44; }
    // 「(서명 또는 인)」은 서식 오른쪽 끝에 붙어 있다. 도장은 그 가운데에 찍고, 손 서명은 칸을 서명 폭만큼
    // 넓혀 오른쪽 끝을 맞춘다(서식 밖으로 넘치지도, 앞의 농장주 이름을 덮지도 않게).
    const pos = sig.seal ? `left:50%;margin-left:${(-w / 2).toFixed(1)}mm` : 'right:0';
    if (!sig.seal) slot = ` style="min-width:${(w + 1).toFixed(1)}mm;text-align:right"`;
    img = `<img class="hs-sig-img${sig.seal ? ' seal' : ''}" src="${hsEscAttr(sig.url)}" alt="" style="width:${w.toFixed(1)}mm;height:${h.toFixed(1)}mm;${pos};margin-top:${(-h / 2).toFixed(1)}mm">`;
  }
  return `<span class="hs-sign-slot"${slot}><span class="text-muted">(서명 또는 인)</span>${img}</span>`;
}

// ─── A4 인쇄 ────────────────────────────────────────────────────────────────
function buildHenShipmentHtml(hs) {
  const n = v => (v == null || v === '' ? '' : Number(v).toLocaleString());
  return `
  <div class="print-page">
    <div class="hs-frame">
      <div class="ps-docno">No. ${hs.docNo || ''}</div>
      <div class="ps-title">산란성계 출하대장</div>

      <table class="hs-table">
        <tr><td class="lbl">1. 축&#8195;&#8195;종 :</td><td>${HS_FIXED.species}</td></tr>
        <tr><td class="lbl">2. 농장주 :</td><td>${hs.owner || ''} <span class="text-muted">${hs.phone || ''}</span></td></tr>
        <tr><td class="lbl">3. 농장주소 :</td><td>${hs.address || ''}</td></tr>
        <tr><td class="lbl">4. 도축장 출하 수수 :</td><td>${n(hs.shipCount)}${hs.shipCount != null ? ' 수' : ''}</td></tr>
        <tr><td class="lbl">5. 출하주령 :</td><td>${hs.shipWeek != null ? hs.shipWeek + ' 주령' : ''}</td></tr>
        <tr><td class="lbl">6. 시료종류 및 수량 :</td><td>${HS_FIXED.sampleSpec}</td></tr>
        <tr><td class="lbl">7. 검사항목 :</td><td>${HS_FIXED.testItems}</td></tr>
        <tr><td class="lbl">8. 출하(예정)일 :</td><td>${hs.shipDate || ''}</td></tr>
        <tr><td class="lbl">9. 출하(예정)도축장명 :</td><td>${hs.slaughterhouse || ''}</td></tr>
        <tr><td class="lbl">10. 기타사항 :</td><td>${HS_FIXED.etcNote}</td></tr>
        <tr><td></td><td>${hs.reexam ? '■' : '□'} 재검사</td></tr>
      </table>

      <div class="ps-request hs-request">신청일 &#8195;${rxFormatDateKo(hs.appliedAt)}</div>
      <div class="ps-request hs-request">의뢰기관명 &#8195;${hs.requestOrg || ''}</div>

      <div class="hs-signer">
        ${hs.owner || ''}
        ${hsSignSlot(hs)}
      </div>
    </div>
  </div>`;
}

async function printHenShipment(id) {
  const hs = load('henShipments').find(x => x.id === id);
  if (!hs) return;
  await hsPrepareSeals([hs]);
  document.getElementById('print-area').innerHTML = buildHenShipmentHtml(hs);
  setTimeout(() => window.print(), 200);
}

async function printSelectedHenShipments() {
  const list = load('henShipments').filter(h => hsSelectedIds.has(h.id));
  if (!list.length) { alert('인쇄할 항목을 먼저 체크해주세요.'); return; }
  await hsPrepareSeals(list);
  document.getElementById('print-area').innerHTML = list.map(buildHenShipmentHtml).join('');
  setTimeout(() => window.print(), 200);
}

// 체크한 출하대장을 출력(인쇄) 모양 그대로 이미지로 만들어 카카오톡으로 보낸다. 인쇄와 같은 buildHenShipmentHtml을
// 쓰고, 이미지 만들기·카카오 전송은 js/kakao.js의 kakaoSendPrintPages가 맡는다.
async function kakaoSendSelectedHenShipments() {
  const list = load('henShipments').filter(h => hsSelectedIds.has(h.id));
  if (!list.length) { alert('카카오톡으로 보낼 항목을 먼저 체크해주세요.'); return; }
  await hsPrepareSeals(list);
  const first = list[0].farmName || '';
  return kakaoSendPrintPages({
    htmls: list.map(buildHenShipmentHtml),
    title: list.length === 1 ? `${first} 산란성계 출하대장` : `${first} 외 ${list.length - 1}건 산란성계 출하대장`,
    btn: document.getElementById('hs-kakao-btn'),
    isEnabled: () => hsSelectedIds.size > 0,
  });
}
