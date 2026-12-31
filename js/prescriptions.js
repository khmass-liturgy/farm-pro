// ─── 처방전 발급 (수의사법 시행규칙 [별지 제10호서식]) ────────────────────
// 병원/판매업체 고정 정보 — 실제 사업자 정보로 하드코딩
const RX_CLINIC = { name: '대한동물병원', phone: '010-9150-8844', bizNo: '141-04-74801', vetName: '최동명', licenseNo: '8433' };
const RX_PHARMACY = { name: '대한가축약품', ceo: '조민형', pharmacistName: '김숙자', pharmacistLicenseNo: '4973' };
const RX_MAX_ITEMS = 4; // 원본 서식의 처방내역/판매내역 표가 4행

function populateRxFarmFilter() {
  const sel = document.getElementById('rx-filter-farm');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">전체 농장</option>' + farmsByOwner().map(f =>
    `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${f.name} (${f.owner})</option>`
  ).join('');
}

function onRxFarmChange() {
  const farmId = document.getElementById('rx-farm').value;
  const farm = load('farms').find(f => f.id === farmId);
  const summary = document.getElementById('rx-farm-summary');
  if (!farm) { summary.textContent = '농장을 선택하면 농장주/전화번호/축종/마릿수 정보가 자동으로 채워집니다.'; return; }
  const parts = [
    `농장주 ${farm.owner || '-'}`, `전화 ${farm.phone || '-'}`, `축종 ${farm.type || '-'}`,
    `마릿수 ${farm.count ? Number(farm.count).toLocaleString() + '수' : '-'}`,
    `축사번호 ${farm.barn_range || '-'}`, `생년월일 ${farm.owner_birth || '-'}`,
  ];
  summary.textContent = parts.join(' · ');
}

// ─── 처방 품목(최대 4개) 슬롯 ───────────────────────────────────────────────
let rxItemSlotCount = 0;

function rxProductOptionsHtml(selectedId) {
  const products = load('rxProducts');
  let opts = '<option value="">제품 선택</option>';
  opts += products.map(p =>
    `<option value="${p.id}"${p.id === selectedId ? ' selected' : ''}>${p.name}${p.purpose ? ' - ' + p.purpose : ''}</option>`
  ).join('');
  return opts;
}

function initRxItemSlots(existingItems) {
  rxItemSlotCount = 0;
  const wrap = document.getElementById('rx-items-wrap');
  wrap.innerHTML = '';
  if (existingItems && existingItems.length) existingItems.forEach(it => addRxItemSlot(it));
  else addRxItemSlot();
  updateRxAddItemButton();
}

function updateRxAddItemButton() {
  const btn = document.getElementById('rx-add-item-btn');
  if (btn) btn.style.display = rxItemSlotCount >= RX_MAX_ITEMS ? 'none' : '';
}

function addRxItemSlot(existing) {
  if (rxItemSlotCount >= RX_MAX_ITEMS) return;
  const idx = rxItemSlotCount++;
  const wrap = document.getElementById('rx-items-wrap');
  const div = document.createElement('div');
  div.id = `rx-item-slot-${idx}`;
  div.style.cssText = 'position:relative; background:var(--bg); border:1px solid var(--border); border-radius:8px; padding:12px 14px; margin-bottom:10px;';
  div.innerHTML = `
    ${idx > 0 ? `<button type="button" onclick="removeRxItemSlot(${idx})" title="삭제"
      style="position:absolute; top:8px; right:8px; background:var(--red-bg); color:var(--red); border:none; border-radius:4px; padding:2px 8px; cursor:pointer; font-size:13px;">×</button>` : ''}
    <div style="font-size:11px; font-weight:700; color:var(--text-secondary); margin-bottom:8px;">품목 ${idx + 1}</div>
    <div class="form-row">
      <div class="form-group"><label>제품 *</label>
        <select id="rxi-product-${idx}" onchange="onRxItemProductChange(${idx})">${rxProductOptionsHtml(existing?.productId || '')}</select>
      </div>
      <div class="form-group"><label>유통기한 <span class="text-muted">(선택)</span></label><input id="rxi-expiry-${idx}" type="date" min="1900-01-01" max="2999-12-31" value="${existing?.expiryDate || ''}"></div>
    </div>
    <div class="text-muted mb-16" id="rxi-summary-${idx}">제품을 선택하면 성분/용법/휴약기간이 자동으로 채워집니다.</div>
    <div class="form-row">
      <div class="form-group"><label>처방일수 *</label><input id="rxi-days-${idx}" type="number" min="1" placeholder="예) 3" value="${existing?.days || ''}" oninput="updateRxItemDosePreview(${idx})"></div>
      <div class="form-group"><label>판매수량 *</label><input id="rxi-qty-${idx}" type="number" min="0" step="0.01" placeholder="예) 12" value="${existing?.quantity ?? ''}" oninput="updateRxItemDosePreview(${idx})"></div>
    </div>
    <div class="text-muted mb-16" id="rxi-dose-${idx}">1회투여량(용량) = 판매수량 ÷ 처방일수</div>
    <div class="form-group"><label>비고 <span class="text-muted">(선택, 비워두면 제품의 사용목적이 표시됩니다)</span></label><input id="rxi-note-${idx}" value="${existing?.note || ''}" placeholder="예) 대장균증치료"></div>`;
  wrap.appendChild(div);
  onRxItemProductChange(idx);
  updateRxItemDosePreview(idx);
  updateRxAddItemButton();
}

function removeRxItemSlot(idx) {
  const el = document.getElementById(`rx-item-slot-${idx}`);
  if (el) el.remove();
  updateRxAddItemButton();
}

function onRxItemProductChange(idx) {
  const sel = document.getElementById(`rxi-product-${idx}`);
  const product = load('rxProducts').find(p => p.id === sel?.value);
  const summary = document.getElementById(`rxi-summary-${idx}`);
  if (!summary) return;
  if (!product) { summary.textContent = '제품을 선택하면 성분/용법/휴약기간이 자동으로 채워집니다.'; return; }
  const parts = [
    `성분 ${product.ingredient || '-'}`, `용법 ${product.usage_method}`,
    `휴약기간 ${product.withdrawal_days != null ? product.withdrawal_days + '일' : '-'}`,
  ];
  summary.textContent = parts.join(' · ');
}

function updateRxItemDosePreview(idx) {
  const days = Number(document.getElementById(`rxi-days-${idx}`)?.value);
  const qty = Number(document.getElementById(`rxi-qty-${idx}`)?.value);
  const el = document.getElementById(`rxi-dose-${idx}`);
  if (!el) return;
  if (days > 0 && qty > 0) {
    el.textContent = `1회투여량(용량) = ${qty} ÷ ${days}일 = ${(qty / days).toFixed(2).replace(/\.?0+$/, '')}`;
  } else {
    el.textContent = '1회투여량(용량) = 판매수량 ÷ 처방일수';
  }
}

function collectRxItems() {
  const items = [];
  const products = load('rxProducts');
  for (let idx = 0; idx < rxItemSlotCount; idx++) {
    const sel = document.getElementById(`rxi-product-${idx}`);
    if (!sel) continue; // 삭제된 슬롯
    const productId = sel.value;
    const days = document.getElementById(`rxi-days-${idx}`).value;
    const quantity = document.getElementById(`rxi-qty-${idx}`).value;
    if (!productId && !days && !quantity) continue; // 완전히 빈 슬롯은 건너뜀
    if (!productId || !days || !quantity) return { error: `품목 ${idx + 1}: 제품/처방일수/판매수량을 모두 입력해주세요.` };
    const product = products.find(p => p.id === productId);
    items.push({
      productId, productName: product.name, ingredient: product.ingredient,
      usageMethod: product.usage_method, purpose: product.purpose, withdrawalDays: product.withdrawal_days,
      days: Number(days), quantity: Number(quantity),
      expiryDate: document.getElementById(`rxi-expiry-${idx}`).value || null,
      note: document.getElementById(`rxi-note-${idx}`).value.trim() || null,
    });
  }
  return { items };
}

// ─── 처방전 발급/편집 ────────────────────────────────────────────────────
function openRxPrescriptionModal(id) {
  editingId.prescription = id || null;
  const rx = id ? load('prescriptions').find(p => p.id === id) : null;
  populateFarmSelect('rx-farm', rx?.farmId || '');
  document.getElementById('rx-issue-date').value = rx?.issueDate || new Date().toISOString().slice(0, 10);
  document.getElementById('rx-scope').value = rx?.scope || 'group';
  onRxFarmChange();
  initRxItemSlots(rx?.items || []);
  openModal('modal-prescription');
  // 처방 수의사 서명: 편집은 그 건을 따르고(예전 건은 도장), 새 건은 이 기기에서 마지막으로 쓴 방식.
  // 손 서명칸에는 그 건의 서명을, 없으면(새 건·도장이던 건) 이 기기에 기억해 둔 수의사 서명을 깔아 둔다.
  const mode = rx ? rxSignModeOf(rx) : rxLastSignMode();
  rxPad.reset(rx && mode === 'sign' ? (rx.signature || null) : vetLastSignature());
  setRxSignMode(mode);
}

// ─── 처방 수의사 서명(✍️ 손 서명 / 🔴 도장) ──────────────────────────────────
// 이동승인서·부검소견서와 같은 방식(서명칸은 js/signature.js 공용). 도장은 지금까지 찍던 병원 직인 그림이고,
// sign_mode가 없는 예전 건은 도장이다. 수의사 손 서명은 다른 서류와 같이 기억해 쓴다(vetLastSignature).
// 판매 약사(대한가축약품) 도장은 다른 사람의 것이라 고르지 않고 늘 그대로 찍는다.
const rxPad = sigPadCreate('rx-sig-canvas', { modalId: 'modal-prescription', onChange: () => rxSigUpdateState() });
let rxSignMode = 'seal';
function rxSignModeOf(rx) { return rx && rx.signMode === 'sign' ? 'sign' : 'seal'; }
function rxLastSignMode() {
  try { return localStorage.getItem('rxSignMode') === 'sign' ? 'sign' : 'seal'; } catch (_) { return 'seal'; }
}

function setRxSignMode(mode) {
  rxSignMode = mode === 'sign' ? 'sign' : 'seal';
  document.querySelectorAll('input[name="rx-sign-mode"]').forEach(x => { x.checked = x.value === rxSignMode; });
  document.getElementById('rx-sig-draw').hidden = rxSignMode === 'seal';
  document.getElementById('rx-seal-box').hidden = rxSignMode !== 'seal';
  document.getElementById('rx-sig-clear').hidden = rxSignMode === 'seal';
  if (rxSignMode === 'sign') requestAnimationFrame(() => rxPad.redraw()); // 숨겨져 있던 캔버스는 폭이 0이었다
  rxSigUpdateState();
}

function rxSigUpdateState() {
  const el = document.getElementById('rx-sig-state');
  if (!el) return;
  const has = rxSignMode === 'seal' || rxPad.hasInk();
  el.textContent = rxSignMode === 'seal' ? '✓ 도장 — 「최동명 (서명/날인)」 위에 병원 직인이 찍힙니다'
    : has ? '✓ 서명됨' : '서명 없음 — 비워 두면 서명 자리가 빈 채로 인쇄되어 직접 서명할 수 있습니다';
  el.className = has ? 'pr-sig-state ok' : 'pr-sig-state';
}

function clearRxSignature() { rxPad.clear(); }

function rxSignBadge(p) {
  if (rxSignModeOf(p) === 'seal') return '<span class="badge badge-red" title="병원 직인">도장</span>';
  return p.signature ? '<span class="badge badge-green">서명</span>'
    : '<span class="text-muted" style="font-size:11px" title="손 서명을 고르고 비워 둔 처방전입니다 — 종이에 직접 서명하세요">없음</span>';
}

// 「처방 수의사」 칸 내용. 도장이면 지금까지와 똑같이(칸의 72% 자리에 직인), 손 서명이면 「(서명/날인)」 글자에서
// 시작하는 서명 그림(높이 10mm, 폭은 칸 오른쪽 끝을 넘지 않게 24mm까지), 비워 둔 손 서명이면 글자만.
function rxVetSignCell(rx) {
  const hint = '(서명/날인)';
  if (rxSignModeOf(rx) === 'seal') return `${RX_CLINIC.vetName} ${hint}<img class="rx-stamp rx-stamp-hospital" src="img/rx-stamp-hospital.png" alt="">`;
  if (!rx.signature) return `${RX_CLINIC.vetName} ${hint}`;
  const size = sigPngSize(rx.signature);
  let h = 10, w = size ? h * size.w / size.h : 20;
  if (w > 24) { h = h * 24 / w; w = 24; }
  const url = String(rx.signature).replace(/"/g, '&quot;');
  return `${RX_CLINIC.vetName} <span class="rx-sign-slot">${hint}<img class="rx-sig-img" src="${url}" alt="" style="width:${w.toFixed(1)}mm;height:${h.toFixed(1)}mm;margin-top:${(-h / 2).toFixed(1)}mm"></span>`;
}

async function saveRxPrescription() {
  const farmId = document.getElementById('rx-farm').value;
  const issueDate = document.getElementById('rx-issue-date').value;
  if (!farmId || !issueDate) { alert('농장과 발급일은 필수입니다.'); return; }
  const { items, error } = collectRxItems();
  if (error) { alert(error); return; }
  if (!items.length) { alert('처방 품목을 1개 이상 입력해주세요.'); return; }
  const farm = load('farms').find(f => f.id === farmId);
  const data = {
    issueDate, scope: document.getElementById('rx-scope').value,
    farmId, farmName: farm.name, owner: farm.owner, phone: farm.phone,
    ownerBirth: farm.owner_birth, animalType: farm.type, headCount: farm.count, barnRange: farm.barn_range,
    items,
    issuedByEmail: await currentUserEmail(),
    signMode: rxSignMode,
    signature: rxSignMode === 'sign' ? rxPad.exportPng() : null,
  };
  let saved;
  try {
    if (editingId.prescription) saved = await updateRow('prescriptions', editingId.prescription, data);
    else saved = await insertRow('prescriptions', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  try { localStorage.setItem('rxSignMode', data.signMode); } catch (_) { /* 저장 공간이 없으면 기억만 못 한다 */ }
  if (data.signMode === 'sign') vetRememberSignature(data.signature);
  const isNew = !editingId.prescription;
  closeModal('modal-prescription');
  populateRxFarmFilter();
  renderPrescriptions();
  if (isNew && confirm('처방전을 발급했습니다. 지금 인쇄하시겠습니까?')) printPrescription(saved.id);
}

async function deleteRxPrescription(id) {
  if (!confirm('이 처방전을 삭제하시겠습니까?')) return;
  try { await deleteRow('prescriptions', id); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  renderPrescriptions();
}

// 목록 왼쪽 체크박스로 고른 여러 건을 한 번에 인쇄/편집/삭제한다(이동승인서·출하전검사와 같은 패턴).
// 편집은 대상이 하나로 좁혀졌을 때만, 인쇄·삭제는 하나 이상 선택됐을 때 활성화된다.
let rxSelectedIds = new Set();

function toggleRxSelectAll(checked) {
  // 화면에 보이는 건만 고른다 — 기간·검색으로 감춰진 건까지 선택되면 모르는 채 삭제·인쇄된다.
  rxSelectedIds = checked ? new Set(rxVisibleList().map(p => p.id)) : new Set();
  renderPrescriptions();
}
function toggleRxSelect(id, checked) {
  if (checked) rxSelectedIds.add(id); else rxSelectedIds.delete(id);
  renderPrescriptions();
}

function editSelectedRxPrescription() {
  if (rxSelectedIds.size !== 1) return;
  openRxPrescriptionModal([...rxSelectedIds][0]);
}

async function deleteSelectedRxPrescriptions() {
  if (!rxSelectedIds.size) return;
  if (!confirm(`선택한 처방전 ${rxSelectedIds.size}건을 삭제하시겠습니까?`)) return;
  try {
    for (const id of rxSelectedIds) await deleteRow('prescriptions', id);
  } catch (e) { alert('삭제 실패: ' + e.message); return; }
  rxSelectedIds.clear();
  renderPrescriptions();
}

function printSelectedRxPrescriptions() {
  const list = load('prescriptions').filter(p => rxSelectedIds.has(p.id));
  if (!list.length) { alert('인쇄할 처방전을 먼저 체크해주세요.'); return; }
  document.getElementById('print-area').innerHTML = list.map(buildPrescriptionHtml).join('');
  setTimeout(() => window.print(), 200);
}

// 검색어·농장 필터에 맞는 건(기간 필터 적용 전). 최근 발급일이 위로 오게 한다.
// 저장소는 등록 순(오래된 것 먼저)이라 먼저 뒤집은 뒤 안정 정렬하면 같은 날짜 안에서도
// 나중에 발급한 것이 위로 온다.
function rxMatchedList() {
  const q = document.getElementById('rx-search')?.value || '';
  const ff = document.getElementById('rx-filter-farm')?.value || '';
  return load('prescriptions').filter(p => {
    return searchMatchAny([p.farmName, ...(p.items || []).map(it => it.productName)], q) &&
      (!ff || p.farmId === ff);
  }).reverse().sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
}
// 지금 화면에 보이는 건. 처음 열면 최근 1개월(발급일 기준)만 — 발급일이 없는 건은 감추지 않는다.
// periodFromMonths는 js/preShipment.js에 있다(출하전검사·이동승인서·부검소견서 목록과 함께 쓴다).
function rxVisibleList() {
  const from = periodFromMonths(document.getElementById('rx-filter-period')?.value);
  return rxMatchedList().filter(p => !from || !p.issueDate || p.issueDate >= from);
}
function showAllRxPeriod() {
  const sel = document.getElementById('rx-filter-period');
  if (sel) sel.value = '';
  renderPrescriptions();
}

function renderPrescriptions() {
  const list = rxVisibleList();
  const hidden = rxMatchedList().length - list.length;
  // 기간 때문에 안 보이는 건이 있으면 몇 건인지와 전체 보기 링크를 남긴다.
  const note = document.getElementById('rx-period-note');
  if (note) {
    note.style.display = hidden ? '' : 'none';
    note.innerHTML = hidden
      ? `선택한 기간보다 이전 기록 <strong>${hidden}건</strong>은 감춰져 있습니다. <a href="#" onclick="showAllRxPeriod(); return false;">전체 기간 보기</a>`
      : '';
  }
  const liveIds = new Set(load('prescriptions').map(p => p.id));
  rxSelectedIds.forEach(id => { if (!liveIds.has(id)) rxSelectedIds.delete(id); });

  const printBtn = document.getElementById('rx-print-btn');
  const editBtn = document.getElementById('rx-edit-btn');
  const deleteBtn = document.getElementById('rx-delete-btn');
  if (printBtn) printBtn.disabled = rxSelectedIds.size === 0;
  const pdfBtn = document.getElementById('rx-pdf-btn');
  if (pdfBtn) pdfBtn.disabled = rxSelectedIds.size === 0;
  if (editBtn) editBtn.disabled = rxSelectedIds.size !== 1;
  if (deleteBtn) deleteBtn.disabled = rxSelectedIds.size === 0;

  const tbody = document.getElementById('rx-tbody');
  const empty = document.getElementById('rx-empty');
  const checkAll = document.getElementById('rx-check-all');
  if (!list.length) {
    tbody.innerHTML = ''; empty.style.display = '';
    const emptyMsg = empty.querySelector('p');
    if (emptyMsg) {
      if (!emptyMsg.dataset.default) emptyMsg.dataset.default = emptyMsg.textContent;
      emptyMsg.textContent = hidden
        ? '선택한 기간에는 발급된 처방전이 없습니다. 위의 "전체 기간 보기"를 누르면 이전 기록이 나옵니다.'
        : emptyMsg.dataset.default;
    }
    if (checkAll) checkAll.checked = false;
    return;
  }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(p => rxSelectedIds.has(p.id));
  // 줄을 누르면 바로 편집 화면을 연다(row-click = 손가락 커서). 체크박스 칸은 클릭이 줄로
  // 번지지 않게 막아서, 인쇄·삭제할 건을 체크할 때 편집창이 열리지 않게 한다.
  tbody.innerHTML = list.map(p => {
    const items = p.items || [];
    const productLabel = items.map(it => it.productName).join(', ') || '-';
    return `
    <tr class="row-click" onclick="openRxPrescriptionModal('${p.id}')">
      <td style="text-align:center" onclick="event.stopPropagation()"><input type="checkbox" ${rxSelectedIds.has(p.id) ? 'checked' : ''} onchange="toggleRxSelect('${p.id}', this.checked)"></td>
      <td>${p.issueNo != null ? '#' + p.issueNo : '-'}</td>
      <td>${p.issueDate}</td>
      <td><strong>${p.farmName}</strong></td>
      <td>${p.owner || '-'}</td>
      <td>${productLabel}</td>
      <td>${items.length}개</td>
      <td style="text-align:center">${rxSignBadge(p)}</td>
    </tr>`;
  }).join('');
}

// ─── A4 인쇄 (실제 처방전 PDF 좌표를 그대로 옮긴 15열 그리드로 재현) ────────
function rxFormatDocNo(rx) {
  const ymd = (rx.issueDate || '').replace(/-/g, '');
  return `${RX_CLINIC.licenseNo}${ymd}${rx.issueNo ?? ''}`;
}

function rxFormatDateKo(dateStr) {
  if (!dateStr) return '-';
  const [y, m, d] = dateStr.split('-');
  return `${y}년 ${Number(m)}월 ${Number(d)}일`;
}

// 실제 처방전 PDF를 좌표 단위로 측정해 그대로 옮긴 15열(퍼센트) × 31행(pt) 표 좌표.
// CSS Grid는 각 셀이 테두리를 따로 그리다 보니 인접 셀 경계에서 두께가 겹치거나
// 서브픽셀 반올림으로 선이 비는 문제가 있었다(특히 인쇄 해상도에서). 진짜 <table>의
// border-collapse는 이 문제를 브라우저가 표준적으로 해결해주므로 표로 다시 그린다.
const RX_COL_WIDTHS_PCT = [7.083, 2.710, 2.710, 8.801, 3.737, 11.248, 2.336, 2.953, 5.419, 6.316, 3.625, 7.343, 11.211, 11.342, 13.173];
const RX_ROW_HEIGHTS_PT = [24, 34, 27.5, 25.3, 20, 20.1, 20, 22.7, 20.1, 20, 20, 23.3, 7.5, 21.3, 23.3, 50.2, 50.4, 50.2, 50.3, 11.6, 19.3, 18.3, 18.3, 18.4, 6.8, 30.9, 15.3, 15.4, 15.4, 15.3, 20];

function rxCell(cls, c1, c2, r1, r2, content) {
  return { cls, c1, c2, r1, r2, content };
}

function renderRxTable(cellDefs) {
  const byRow = {};
  cellDefs.forEach(c => { (byRow[c.r1] = byRow[c.r1] || []).push(c); });
  const colgroup = '<colgroup>' + RX_COL_WIDTHS_PCT.map(w => `<col style="width:${w}%">`).join('') + '</colgroup>';
  const rowsHtml = RX_ROW_HEIGHTS_PT.map((h, idx) => {
    const r = idx + 1;
    const rowCells = (byRow[r] || []).sort((a, b) => a.c1 - b.c1);
    const tds = rowCells.map(c =>
      `<td class="rx-td ${c.cls}" colspan="${c.c2 - c.c1}" rowspan="${c.r2 - c.r1}">${c.content}</td>`
    ).join('');
    return `<tr style="height:${h}pt">${tds}</tr>`;
  }).join('');
  return `<table class="rx-table">${colgroup}${rowsHtml}</table>`;
}

function printPrescription(id) {
  const rx = load('prescriptions').find(p => p.id === id);
  if (!rx) return;
  document.getElementById('print-area').innerHTML = buildPrescriptionHtml(rx);
  closeModal('modal-prescription');
  setTimeout(() => window.print(), 200);
}

function buildPrescriptionHtml(rx) {
  const indivMark = rx.scope === 'individual' ? '■' : ' ';
  const groupMark = rx.scope === 'group' ? '■' : ' ';
  const items = rx.items || [];
  const blankItem = { ingredient: '', productName: '', doseLabel: '', usageMethod: '', days: '', quantity: '', note: '', withdrawalDays: null, expiryDate: '' };
  const rows4 = Array.from({ length: RX_MAX_ITEMS }, (_, i) => {
    const it = items[i];
    if (!it) return { ...blankItem, empty: true };
    return { ...it, doseLabel: it.days > 0 ? (it.quantity / it.days).toFixed(2).replace(/\.?0+$/, '') : '-', note: it.note || it.purpose || '-', empty: false };
  });

  const cells = [
    rxCell('topline', 1, 16, 1, 2, '■ 수의사법 시행규칙 [별지 제10호서식]'),
    rxCell('title', 1, 16, 2, 3, '처 방 전'),

    rxCell('metabar', 1, 4, 3, 4, ''),
    rxCell('metabar', 4, 9, 3, 4, rxFormatDateKo(rx.issueDate)),
    rxCell('metabar', 9, 13, 3, 4, '발급 번호'),
    rxCell('metabar', 13, 16, 3, 4, rxFormatDocNo(rx)),

    rxCell('note strong', 1, 5, 4, 5, '처방전 유효기간'),
    rxCell('note strong', 5, 9, 4, 5, '발급일부터 ( 7 )일간'),
    rxCell('note', 9, 12, 4, 5, ''),
    rxCell('note right', 12, 16, 4, 5, '처방전 유효기간 내에 구매해야 합니다.'),

    rxCell('label tight', 1, 2, 5, 9, `개별<br>처방<br>[${indivMark}]`),
    rxCell('label', 2, 5, 5, 6, '동물의 이름'),
    rxCell('value', 5, 9, 5, 6, ''),
    rxCell('label tight', 9, 13, 5, 9, '동물의<br>소유자[■]<br>관리인[ ]'),
    rxCell('label', 13, 14, 5, 6, '성명'),
    rxCell('value', 14, 16, 5, 6, rx.owner || '-'),
    rxCell('label', 2, 5, 6, 7, '동물의 종류'),
    rxCell('value', 5, 9, 6, 7, ''),
    rxCell('label', 13, 14, 6, 7, '전화번호'),
    rxCell('value', 14, 16, 6, 7, rx.phone || '-'),
    rxCell('label', 2, 5, 7, 8, '성별/연령/체중'),
    rxCell('value', 5, 9, 7, 8, '암·수 / 세 / kg / 임신'),
    rxCell('label', 13, 14, 7, 8, '생년월일'),
    rxCell('value', 14, 16, 7, 8, rx.ownerBirth || '-'),
    rxCell('label', 2, 5, 8, 9, ''),
    rxCell('value', 5, 9, 8, 9, ''),
    rxCell('label', 13, 14, 8, 9, '농장명'),
    rxCell('value', 14, 16, 8, 9, rx.farmName),

    rxCell('label tight', 1, 2, 9, 12, `군별<br>처방<br>[${groupMark}]`),
    rxCell('label', 2, 5, 9, 10, '축사번호'),
    rxCell('value', 5, 7, 9, 10, rx.barnRange || '-'),
    rxCell('label center', 7, 9, 9, 10, '동'),
    rxCell('label tight', 9, 13, 9, 12, '동물병원[■]<br>축산농장[ ]'),
    rxCell('label', 13, 14, 9, 10, '명칭'),
    rxCell('value', 14, 16, 9, 10, RX_CLINIC.name),
    rxCell('label', 2, 5, 10, 11, '동물의 종류'),
    rxCell('value', 5, 9, 10, 11, rx.animalType || '-'),
    rxCell('label', 13, 14, 10, 11, '전화번호'),
    rxCell('value', 14, 16, 10, 11, RX_CLINIC.phone),
    rxCell('label', 2, 5, 11, 12, '마릿수'),
    rxCell('value', 5, 9, 11, 12, rx.headCount ? Number(rx.headCount).toLocaleString() + '수' : '-'),
    rxCell('label', 13, 14, 11, 12, '사업자번호'),
    rxCell('value', 14, 16, 11, 12, RX_CLINIC.bizNo),

    rxCell('label', 1, 5, 12, 13, '처방 수의사'),
    rxCell('value stamp-anchor', 5, 9, 12, 13, rxVetSignCell(rx)),
    rxCell('label', 9, 13, 12, 13, '면허번호'),
    rxCell('value', 13, 16, 12, 13, `제 ${RX_CLINIC.licenseNo} 호`),

    rxCell('label', 1, 2, 14, 16, '필/선'),
    rxCell('label', 2, 9, 14, 15, '성분명'),
    rxCell('label', 2, 6, 15, 16, '성분명'),
    rxCell('label', 6, 9, 15, 16, '권장제품명'),
    rxCell('label', 9, 12, 14, 16, '용량<br>(1회투여량)'),
    rxCell('label', 12, 13, 14, 16, '용법'),
    rxCell('label', 13, 14, 14, 16, '처방일수<br>(투약일수)'),
    rxCell('label', 14, 15, 14, 16, '판매수량<br>(포장단위)'),
    rxCell('label', 15, 16, 14, 16, '비고'),

    ...rows4.flatMap((it, i) => {
      const r1 = 16 + i, r2 = r1 + 1;
      return [
        rxCell('value center', 1, 2, r1, r2, it.empty ? '-' : '선'),
        rxCell('value pre', 2, 6, r1, r2, it.empty ? '-' : (it.ingredient || '-')),
        rxCell('value strong', 6, 9, r1, r2, it.empty ? '-' : it.productName),
        rxCell('value center', 9, 12, r1, r2, it.empty ? '-' : it.doseLabel),
        rxCell('value center', 12, 13, r1, r2, it.empty ? '-' : (it.usageMethod || '-')),
        rxCell('value center', 13, 14, r1, r2, it.empty ? '-' : `${it.days}일`),
        rxCell('value center', 14, 15, r1, r2, it.empty ? '-' : it.quantity),
        rxCell('value', 15, 16, r1, r2, it.empty ? '-' : it.note),
      ];
    }),

    rxCell('section-title', 1, 16, 21, 22, '의약품 판매 내용'),

    rxCell('label', 1, 4, 22, 23, '판매기관'),
    rxCell('label', 4, 5, 22, 23, '명칭'),
    rxCell('value', 5, 9, 22, 23, RX_PHARMACY.name),
    rxCell('label', 9, 11, 22, 23, '대표자 성명'),
    rxCell('value center', 11, 16, 22, 23, RX_PHARMACY.ceo),

    rxCell('label', 1, 4, 23, 24, '판매 약사'),
    rxCell('label', 4, 5, 23, 24, '성명'),
    rxCell('value stamp-anchor', 5, 9, 23, 24, `${RX_PHARMACY.pharmacistName}<img class="rx-stamp rx-stamp-pharmacist" src="img/rx-stamp-pharmacist.png" alt="">`),
    rxCell('label', 9, 11, 23, 24, '면허번호'),
    rxCell('value center', 11, 16, 23, 24, RX_PHARMACY.pharmacistLicenseNo),

    rxCell('label', 1, 4, 24, 25, '판매 연월일'),
    rxCell('value', 4, 9, 24, 25, rx.issueDate),
    rxCell('label', 9, 11, 24, 25, '비고'),
    rxCell('value', 11, 16, 24, 25, ''),

    rxCell('label', 1, 2, 26, 27, '필/선'),
    rxCell('label', 2, 7, 26, 27, '판매제품명(제조사)'),
    rxCell('label', 7, 10, 26, 27, '규격<br>(포장단위)'),
    rxCell('label', 10, 13, 26, 27, '판매량'),
    rxCell('label', 13, 14, 26, 27, '유통기한'),
    rxCell('label', 14, 15, 26, 27, '휴약기간'),
    rxCell('label', 15, 16, 26, 27, '비고'),

    ...rows4.flatMap((it, i) => {
      const r1 = 27 + i, r2 = r1 + 1;
      return [
        rxCell('value center', 1, 2, r1, r2, it.empty ? '-' : '선'),
        rxCell('value strong', 2, 7, r1, r2, it.empty ? '-' : it.productName),
        rxCell('value center', 7, 10, r1, r2, it.empty ? '-' : '개'),
        rxCell('value center', 10, 13, r1, r2, it.empty ? '-' : Math.round(it.quantity)),
        rxCell('value center', 13, 14, r1, r2, it.empty ? '-' : (it.expiryDate || '-')),
        rxCell('value center', 14, 15, r1, r2, it.empty ? '-' : (it.withdrawalDays != null ? it.withdrawalDays + '일' : '-')),
        rxCell('value', 15, 16, r1, r2, it.empty ? '-' : it.note),
      ];
    }),

    rxCell('footer', 1, 16, 31, 32, '210㎜×297㎜(일반용지 60g/㎡(재활용품))'),
  ];

  return `<div class="print-page">${renderRxTable(cells)}</div>`;
}
