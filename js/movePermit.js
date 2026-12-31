// ─── 공수의 업무: 이동승인서 발급 ──────────────────────────────────────────
// 원본 서식: AI-이동승인서.xlsx의 「이동승인서출력」(일반)과 「종계장이동승인서」(종계장).
// 두 서식은 11칸 × 16줄 표의 같은 자리를 쓰고, 아래 세 줄만 내용이 다르다.
//   일반   : 시료채취일 · 정밀검사 결과 / 출하처 · 반출일 / 일령 · 운송인 성명
//   종계장 : 정밀검사 16·36·56주령 실시여부 / 출하수수 · MG백신 / 운송인(구매자) · 전화
// 그래서 입력 화면도 인쇄도 한 벌로 두고 서식 종류에 따라 그 칸만 바꿔 끼운다.
//
// 한 농장에서 차량이 여러 대 나가면 승인서도 대수만큼 발급한다(운송인·차량번호만 다름).
// 그래서 "이 건 복제" 버튼으로 방금 발급분을 그대로 복사해 차량 정보만 고치게 한다.

const MP_FORM_TYPES = { general: '일반 (검사증명서)', breeder: '종계장' };

// 원본 서식 임상검사 칸의 체크 항목(순서 그대로)
const MP_CLINICAL_SIGNS = ['사료섭취감소', '침울', '설사', '기침 등 호흡기 증상', '안면부종', '벼슬·육수의 청색증'];

// 운반차량 준수사항 — 서식에 인쇄되는 고정 문구
const MP_VEHICLE_RULES = [
  '출하 및 하차시 : 차량 내·외부 철저한 세척 및 소독실시',
  '차량적재함 바닥 : 분뇨 등 오물이 새지 않도록 오염방지',
  '운반차량 준비물 : 소독약품, 휴대용 소독장비',
];

// ─── 목록 ───────────────────────────────────────────────────────────────────
function populateMpFarmFilter() {
  const sel = document.getElementById('mp-filter-farm');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">전체 농장</option>' + farmsByOwner().map(f =>
    `<option value="${f.id}"${f.id === cur ? ' selected' : ''}>${f.name} (${f.owner})</option>`
  ).join('');
}

function mpDocNo(mp) {
  if (!mp.docNoPrefix && mp.docNoSerial == null) return '-';
  return `제 ${mp.docNoPrefix || ''} - ${mp.docNoSerial ?? ''} 호`;
}

// 목록 왼쪽 체크박스로 고른 여러 건을 인쇄·삭제에 함께 쓴다(처방전 발급과 같은 패턴).
// 복제·편집은 한 건에만 뜻이 있어 정확히 하나 골랐을 때만 활성화한다.
let mpSelectedIds = new Set();

function toggleMpSelectAll(checked) {
  // 화면에 보이는 건만 고른다 — 기간·검색으로 감춰진 건까지 선택되면 모르는 채 삭제·인쇄된다.
  mpSelectedIds = checked ? new Set(mpVisibleList().map(m => m.id)) : new Set();
  renderMovePermits();
}
function toggleMpSelect(id, checked) {
  if (checked) mpSelectedIds.add(id); else mpSelectedIds.delete(id);
  renderMovePermits();
}

// 검색어·농장 필터에 맞는 건(기간 필터 적용 전). 최근 발급일이 위로, 같은 날은 발급번호가 큰 것(8호→1호)이 위로.
// 발급번호가 같거나 없으면 나중에 등록한 것이 위로 온다(저장소는 등록 순이라 먼저 뒤집은 뒤 안정 정렬).
function mpMatchedList() {
  const q = document.getElementById('mp-search')?.value || '';
  const ff = document.getElementById('mp-filter-farm')?.value || '';
  return load('movePermits').filter(m =>
    searchMatchAny([m.farmName, m.carrierName, m.vehicleNo, m.shipTo], q) &&
    (!ff || m.farmId === ff)
  ).reverse().sort((a, b) => mpSortDate(b).localeCompare(mpSortDate(a)) ||
    (b.docNoPrefix || '').localeCompare(a.docNoPrefix || '') || (b.docNoSerial ?? -1) - (a.docNoSerial ?? -1));
}
// 발급일을 비워 둔 빈 양식은 만든 날로 줄 세운다(맨 아래로 가라앉아 못 찾는 일이 없게).
function mpSortDate(m) { return m.issueDate || String(m.createdAt || '').slice(0, 10); }
// 지금 화면에 보이는 건. 처음 열면 최근 1개월(발급일 기준)만 — 발급일이 없는 건은 감추지 않는다.
function mpVisibleList() {
  const from = periodFromMonths(document.getElementById('mp-filter-period')?.value);
  return mpMatchedList().filter(m => !from || !m.issueDate || m.issueDate >= from);
}
function showAllMpPeriod() {
  const sel = document.getElementById('mp-filter-period');
  if (sel) sel.value = '';
  renderMovePermits();
}

function renderMovePermits() {
  const list = mpVisibleList();
  const hidden = mpMatchedList().length - list.length;
  // 기간 때문에 안 보이는 건이 있으면 몇 건인지와 전체 보기 링크를 남긴다.
  const note = document.getElementById('mp-period-note');
  if (note) {
    note.style.display = hidden ? '' : 'none';
    note.innerHTML = hidden
      ? `선택한 기간보다 이전 기록 <strong>${hidden}건</strong>은 감춰져 있습니다. <a href="#" onclick="showAllMpPeriod(); return false;">전체 기간 보기</a>`
      : '';
  }
  const liveIds = new Set(load('movePermits').map(m => m.id));
  mpSelectedIds.forEach(id => { if (!liveIds.has(id)) mpSelectedIds.delete(id); });

  const printBtn = document.getElementById('mp-print-btn');
  const dupBtn = document.getElementById('mp-dup-btn');
  const pdfBtn = document.getElementById('mp-pdf-btn');
  const emailBtn = document.getElementById('mp-email-btn');
  if (pdfBtn) pdfBtn.disabled = mpSelectedIds.size === 0;
  if (emailBtn) emailBtn.disabled = mpSelectedIds.size === 0;
  const editBtn = document.getElementById('mp-edit-btn');
  const deleteBtn = document.getElementById('mp-delete-btn');
  if (printBtn) printBtn.disabled = mpSelectedIds.size === 0;
  if (dupBtn) dupBtn.disabled = mpSelectedIds.size !== 1;
  if (editBtn) editBtn.disabled = mpSelectedIds.size !== 1;
  if (deleteBtn) deleteBtn.disabled = mpSelectedIds.size === 0;

  const tbody = document.getElementById('mp-tbody');
  const empty = document.getElementById('mp-empty');
  const checkAll = document.getElementById('mp-check-all');
  if (!list.length) {
    tbody.innerHTML = ''; empty.style.display = '';
    const emptyMsg = empty.querySelector('p');
    if (emptyMsg) {
      if (!emptyMsg.dataset.default) emptyMsg.dataset.default = emptyMsg.textContent;
      emptyMsg.textContent = hidden
        ? '선택한 기간에는 발급한 이동승인서가 없습니다. 위의 "전체 기간 보기"를 누르면 이전 기록이 나옵니다.'
        : emptyMsg.dataset.default;
    }
    if (checkAll) checkAll.checked = false;
    return;
  }
  empty.style.display = 'none';
  if (checkAll) checkAll.checked = list.every(m => mpSelectedIds.has(m.id));
  // 줄을 누르면 바로 편집 화면을 연다(row-click = 손가락 커서). 체크박스 칸은 클릭이 줄로
  // 번지지 않게 막아서, 인쇄·PDF·이메일·삭제할 건을 체크할 때 편집창이 열리지 않게 한다.
  tbody.innerHTML = list.map(m => `
    <tr class="row-click" onclick="openMovePermitModal('${m.id}')">
      <td style="text-align:center" onclick="event.stopPropagation()"><input type="checkbox" ${mpSelectedIds.has(m.id) ? 'checked' : ''} onchange="toggleMpSelect('${m.id}', this.checked)"></td>
      <td>${m.issueDate || '<span class="text-muted" style="font-size:11px" title="발급일을 비워 둔 빈 양식 — 인쇄물에 빈칸으로 나옵니다">빈칸</span>'}</td>
      <td>${mpDocNo(m)}</td>
      <td><span class="badge ${m.formType === 'breeder' ? 'badge-purple' : 'badge-blue'}">${m.formType === 'breeder' ? '종계장' : '일반'}</span></td>
      <td><strong>${m.farmName}</strong><div style="font-size:11px;color:var(--text-secondary)">${m.owner || ''}</div></td>
      <td>${m.species || '-'}</td>
      <td>${m.shipTo || '-'}</td>
      <td>${m.carrierName || '-'}<div style="font-size:11px;color:var(--text-secondary)">${m.vehicleNo || ''}</div></td>
      <td>${m.releaseDate || '-'}</td>
      <td style="text-align:center">${mpSignBadge(m)}</td>
    </tr>`).join('');
}

function duplicateSelectedMovePermit() {
  if (mpSelectedIds.size !== 1) return;
  duplicateMovePermit([...mpSelectedIds][0]);
}

function editSelectedMovePermit() {
  if (mpSelectedIds.size !== 1) return;
  openMovePermitModal([...mpSelectedIds][0]);
}

async function deleteSelectedMovePermits() {
  if (!mpSelectedIds.size) return;
  if (!confirm(`선택한 이동승인서 ${mpSelectedIds.size}건을 삭제하시겠습니까?`)) return;
  try {
    for (const id of mpSelectedIds) await deleteRow('movePermits', id);
  } catch (e) { alert('삭제 실패: ' + e.message); return; }
  mpSelectedIds.clear();
  renderMovePermits();
}

// ─── 입력/편집 ─────────────────────────────────────────────────────────────
// 서식 종류에 따라 쓰지 않는 칸을 감춘다. 값은 지우지 않는다 — 종류를 잘못 골랐다가
// 되돌렸을 때 적어둔 내용이 사라지면 안 되기 때문이다(저장 때 그 서식의 칸만 쓴다).
function onMpFormTypeChange() {
  const isBreeder = document.getElementById('mp-form-type').value === 'breeder';
  document.querySelectorAll('.mp-general-only').forEach(el => { el.style.display = isBreeder ? 'none' : ''; });
  document.querySelectorAll('.mp-breeder-only').forEach(el => { el.style.display = isBreeder ? '' : 'none'; });
}

// ─── 운송인 명단 (성명 → 차량번호·전화번호 자동 입력) ───────────────────────
const mpEscapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mpCarrierKey = s => String(s || '').replace(/\s+/g, '');

function mpCarriersByName(name) {
  const n = mpCarrierKey(name);
  return n ? load('carriers').filter(c => mpCarrierKey(c.name) === n) : [];
}

function refreshMpCarrierLists() {
  const names = [...new Set(load('carriers').map(c => c.name))];
  document.getElementById('mp-carrier-list').innerHTML = names.map(n => `<option value="${mpEscapeHtml(n)}">`).join('');
}

// 성명을 입력/선택할 때 저장된 명단에서 차량번호·전화번호를 채운다.
// - 성명이 바뀌면 자동으로 채웠던 차량번호·전화는 새 사람 것으로 바로 바꾼다(직접 적은 값은 그대로 둔다).
// - 한 사람에게 차량이 여러 대면 자동으로 고르지 않고 「차량 선택」 단추를 띄워 고르게 한다(최근 사용 표시).
// - 승인서를 편집하려고 열 때는 저장된 값을 건드리지 않는다(mpCarrierInit).
let mpCarrierState = { key: '', name: '', autoVeh: null, autoPhone: null };

function mpCarrierVehicles(name) {
  const hits = mpCarriersByName(name).filter(c => c.vehicleNo);
  const seen = new Map();
  hits.forEach(c => { const k = mpCarrierKey(c.vehicleNo); if (!seen.has(k)) seen.set(k, c); });
  // 지난 승인서에서 이 사람이 가장 최근에 쓴 차량
  const key = mpCarrierKey(name);
  const last = load('movePermits').filter(m => mpCarrierKey(m.carrierName) === key && m.vehicleNo)
    .sort((x, y) => (y.issueDate || '').localeCompare(x.issueDate || ''))[0];
  return { list: [...seen.values()], recent: last ? mpCarrierKey(last.vehicleNo) : '' };
}

function renderMpVehicleChoices() {
  const box = document.getElementById('mp-vehicle-choices');
  const name = document.getElementById('mp-carrier-name').value;
  const { list, recent } = mpCarrierVehicles(name);
  document.getElementById('mp-vehicle-list').innerHTML = list.map(c => `<option value="${mpEscapeHtml(c.vehicleNo)}">`).join('');
  if (list.length < 2) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const cur = mpCarrierKey(document.getElementById('mp-vehicle-no').value);
  const picked = list.some(c => mpCarrierKey(c.vehicleNo) === cur);
  box.style.display = '';
  box.innerHTML = `<span class="mp-veh-choices-label">${picked ? '차량 선택' : '⚠ 차량을 골라주세요'} — ${mpEscapeHtml(name.trim())} 님 차량 ${list.length}대:</span>` +
    list.map((c, i) => {
      const k = mpCarrierKey(c.vehicleNo);
      return `<button type="button" class="mp-veh-chip${k === cur ? ' on' : ''}" onmousedown="event.preventDefault()" onclick="mpPickVehicle(${i})">${mpEscapeHtml(c.vehicleNo)}${k === recent ? ' <small>최근</small>' : ''}${c.phone ? ` <small>${mpEscapeHtml(c.phone)}</small>` : ''}</button>`;
    }).join('');
}

function mpPickVehicle(i) {
  const c = mpCarrierVehicles(document.getElementById('mp-carrier-name').value).list[i];
  if (!c) return;
  const veh = document.getElementById('mp-vehicle-no'), ph = document.getElementById('mp-carrier-phone');
  veh.value = c.vehicleNo; mpCarrierState.autoVeh = c.vehicleNo;
  if (c.phone && (!ph.value || ph.value === mpCarrierState.autoPhone)) { ph.value = c.phone; mpCarrierState.autoPhone = c.phone; }
  renderMpVehicleChoices();
}

// 승인서 입력창을 열 때: 지금 칸의 값(저장된 값)을 기준으로 삼고 바꾸지 않는다.
function mpCarrierInit() {
  const name = document.getElementById('mp-carrier-name').value;
  mpCarrierState = { key: mpCarrierKey(name), name, autoVeh: null, autoPhone: null };
  renderMpVehicleChoices();
}

// 차량번호·전화를 직접 고치면 그 값은 사용자가 정한 값이 된다(성명을 바꿔도 덮어쓰지 않음).
function onMpVehicleInput() {
  if (document.getElementById('mp-vehicle-no').value !== mpCarrierState.autoVeh) mpCarrierState.autoVeh = null;
  renderMpVehicleChoices();
}
function onMpCarrierPhoneInput() {
  if (document.getElementById('mp-carrier-phone').value !== mpCarrierState.autoPhone) mpCarrierState.autoPhone = null;
}

function onMpCarrierInput() {
  const name = document.getElementById('mp-carrier-name').value;
  const key = mpCarrierKey(name);
  if (key === mpCarrierState.key) return; // 같은 사람(포커스만 빠짐 등) — 다시 그리면 「차량 선택」 클릭이 씹힌다
  const prevName = mpCarrierState.name;
  mpCarrierState.key = key; mpCarrierState.name = name;
  const veh = document.getElementById('mp-vehicle-no'), ph = document.getElementById('mp-carrier-phone');
  // 비어 있거나, 자동으로 채웠거나, 바뀌기 전 운송인의 차량·전화였던 칸만 바꾼다(직접 입력한 값은 유지).
  const prevRecs = prevName ? mpCarriersByName(prevName) : [];
  const vehFree = !veh.value || veh.value === mpCarrierState.autoVeh ||
    prevRecs.some(c => c.vehicleNo && mpCarrierKey(c.vehicleNo) === mpCarrierKey(veh.value));
  const phFree = !ph.value || ph.value === mpCarrierState.autoPhone ||
    prevRecs.some(c => c.phone && mpCarrierKey(c.phone) === mpCarrierKey(ph.value));
  const hits = mpCarriersByName(name);
  const { list } = mpCarrierVehicles(name);
  const mine = list.some(c => mpCarrierKey(c.vehicleNo) === mpCarrierKey(veh.value));
  let pickedRec = null;
  if (vehFree && !mine) {
    if (list.length === 1) { veh.value = list[0].vehicleNo; mpCarrierState.autoVeh = veh.value; pickedRec = list[0]; }
    else { veh.value = ''; mpCarrierState.autoVeh = ''; } // 여러 대(또는 명단에 없는 사람)면 비우고 아래 「차량 선택」에서 고르게
  } else if (mine) {
    pickedRec = list.find(c => mpCarrierKey(c.vehicleNo) === mpCarrierKey(veh.value));
  }
  if (phFree) {
    const p = (pickedRec && pickedRec.phone) ? pickedRec.phone : (hits.find(c => c.phone)?.phone || '');
    ph.value = p; mpCarrierState.autoPhone = p;
  }
  renderMpVehicleChoices();
}

// 발급 저장 시 호출: 명단에 없으면 추가, 같은 (성명, 차량)인데 전화가 다르면 갱신.
// note: 비고(축산차량등록번호 등) — 새로 추가할 때, 또는 기존 줄의 비고가 비어 있을 때만 채운다.
async function rememberMpCarrier(name, vehicleNo, phone, note) {
  if (!name) return;
  const hits = mpCarriersByName(name);
  const same = hits.find(c => mpCarrierKey(c.vehicleNo) === mpCarrierKey(vehicleNo));
  try {
    if (same) {
      const fillNote = note && !same.note;
      if ((phone && phone !== same.phone) || fillNote) {
        await updateRow('carriers', same.id, { ...same, phone: phone || same.phone, note: fillNote ? note : same.note });
      }
    } else if (vehicleNo) {
      // 차량 없이 등록돼 있던 사람이면 그 줄을 채워 주고, 아니면 새 차량으로 추가
      const blank = hits.find(c => !c.vehicleNo);
      if (blank) await updateRow('carriers', blank.id, { ...blank, vehicleNo, phone: phone || blank.phone, note: blank.note || note || null });
      else await insertRow('carriers', { name, vehicleNo, phone, note: note || null });
    } else if (!hits.length) {
      await insertRow('carriers', { name, vehicleNo: '', phone, note: note || null });
    }
  } catch (e) { console.warn('[farm-pro] 운송인 명단 저장 실패(발급은 완료됨):', e); }
}

// 엑셀 형식: 1열 성명 · 2열 차량번호 · 3열 전화번호 · 4열 비고(운송업 허가번호 등).
async function onMpCarrierFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
    const have = new Set(load('carriers').map(c => mpCarrierKey(c.name) + '|' + mpCarrierKey(c.vehicleNo)));
    const add = [];
    for (const r of rows) {
      const name = String(r[0] ?? '').trim();
      if (!name || /^[\d.\s]+$/.test(name) || name === '성명' || name === '이름') continue;
      const vehicleNo = String(r[1] ?? '').trim();
      const key = mpCarrierKey(name) + '|' + mpCarrierKey(vehicleNo);
      if (have.has(key)) continue;
      have.add(key);
      add.push({ name, vehicle_no: vehicleNo, phone: r[2] ? String(r[2]).trim() : null, note: r[3] ? String(r[3]).trim() : null });
    }
    if (!add.length) { alert('새로 추가할 운송인이 없습니다. (이미 모두 등록되어 있거나 형식이 다릅니다)'); return; }
    if (!confirm(`운송인 ${add.length}명(차량)을 명단에 추가합니다. 진행할까요?`)) return;
    for (let i = 0; i < add.length; i += 200) {
      const { error } = await sb.from('carriers').insert(add.slice(i, i + 200));
      if (error) throw new Error(describeDbError(error));
    }
    await refreshOne('carriers');
    refreshMpCarrierLists();
    mpCarrierState.key = ''; mpCarrierState.name = ''; // 방금 불러온 명단으로 다시 채우게
    onMpCarrierInput();
    alert(`운송인 ${add.length}건을 추가했습니다.`);
  } catch (err) { alert('운송인 명단 불러오기 실패: ' + err.message); }
}

// 이동승인서 품종 칸의 기본값 — 축종별 규칙. 칸은 그대로 열려 있어 직접 고칠 수 있다.
//  육계   → 그 농장 입추(계군) 품종이 아바에이커(Arbor Acres)면 "아바에이커", 그 밖(로스·입추 정보 없음)은 "로쓰"
//  산란계 → 하이라인 / 토종닭 → 한협3호 / 오골계 → 오골계
//  그 밖의 축종(종계·삼계 등)은 입추에 적힌 품종 이름, 없으면 빈칸
// 건별 발급 입력창·엑셀 일괄 발급·공수의 보고서 일자별 근무내용(이동승인서 서식)이 모두 이 함수를 쓴다.
// 이미 발급해 저장된 승인서의 품종은 바꾸지 않는다.
const MP_BREED_BY_SPECIES = { 산란계: '하이라인', 토종닭: '한협3호', 오골계: '오골계' };
function mpBreedFor(species, farmId) {
  const sp = String(species || '').replace(/\s+/g, '');
  if (MP_BREED_BY_SPECIES[sp]) return MP_BREED_BY_SPECIES[sp];
  if (sp === '육계') {
    const d = farmId ? farmBreedDefault(farmId) : null;
    return d && /arbor|아바/i.test(d.breed || '') ? '아바에이커' : '로쓰';
  }
  return farmId ? farmBreedNameFor(farmId) : '';
}

// 축종을 고치면 품종도 따라 바꾼다 — 단, 품종 칸이 비었거나 직전 자동값 그대로일 때만(직접 적은 값은 지키기).
function onMpSpeciesInput() {
  const br = document.getElementById('mp-breed');
  const auto = mpBreedFor(document.getElementById('mp-species').value, document.getElementById('mp-farm').value);
  if (!br.value || br.value === br.dataset.auto) br.value = auto;
  br.dataset.auto = auto;
}

function onMpFarmChange(force) {
  const farm = load('farms').find(f => f.id === document.getElementById('mp-farm').value);
  const info = document.getElementById('mp-farm-info');
  if (!farm) {
    info.textContent = '농장을 선택하면 대표자·주소·사육두수·연락처가 자동으로 채워집니다.';
    return;
  }
  info.textContent = [
    `대표자 ${farm.owner || '-'}`, `연락처 ${farm.phone || '-'}`,
    `사육두수 ${farm.count ? Number(farm.count).toLocaleString() + '수' : '-'}`,
    `생년월일 ${farm.owner_birth || '-'}`,
  ].join(' · ');
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el && (force || !el.value)) el.value = val ?? '';
  };
  set('mp-owner', farm.owner);
  set('mp-address', farm.address);
  set('mp-phone', farm.phone);
  set('mp-head-count', farm.count);
  set('mp-species', farm.type);
  // 주민등록번호 칸에는 서식과 같이 생년월일 6자리만 넣는다(원본도 뒷자리는 비어 있다).
  if (farm.owner_birth) set('mp-owner-birth', farm.owner_birth.replace(/-/g, '').slice(2));
  const b = load('batches')
    .filter(x => x.farmId === farm.id && x.status === 'active')
    .sort((a, c) => (c.placementDate || '').localeCompare(a.placementDate || ''))[0];
  const breedEl = document.getElementById('mp-breed');
  const autoBreed = mpBreedFor(document.getElementById('mp-species').value || farm.type, farm.id);
  if (force || !breedEl.value || breedEl.value === breedEl.dataset.auto) breedEl.value = autoBreed;
  breedEl.dataset.auto = autoBreed;
  if (b) {
    const age = computeDayAge(b.placementDate);
    if (age >= 1) set('mp-age-label', (b.species === '산란계' || b.species === '종계') ? `${Math.ceil(age / 7)}주령` : `${age}일령`);
  }
}

// 발급번호는 "발급일(YYMMDD)-일련번호"(예: 261003-1)로 자동 부여한다(건별·일괄 발급 공통).
// 앞자리는 발급일에서 만들고, 일련번호는 같은 앞자리로 이미 발급한 것 중 가장 큰 번호 + 1이다.
// 칸은 그대로 열어 두어 필요하면 직접 고칠 수 있다.
function mpDocPrefixOf(dateStr) { return (dateStr || '').replace(/-/g, '').slice(2); }

function mpNextSerial(prefix) {
  const used = load('movePermits')
    .filter(m => (m.docNoPrefix || '') === prefix && m.docNoSerial != null)
    .map(m => Number(m.docNoSerial));
  return used.length ? Math.max(...used) + 1 : 1;
}

function onMpPrefixInput() {
  document.getElementById('mp-doc-prefix').dataset.manualEdit = '1';
  const serialEl = document.getElementById('mp-doc-serial');
  // 편집 중이거나 사용자가 번호를 직접 적어둔 상태면 건드리지 않는다.
  if (editingId.movePermit || serialEl.dataset.manualEdit === '1') return;
  serialEl.value = mpNextSerial(document.getElementById('mp-doc-prefix').value.trim());
}

// 발급일을 바꾸면 그 날짜 기준으로 번호를 다시 부여한다. 편집 중이거나 사용자가 번호를
// 직접 고쳐 둔 상태면 건드리지 않는다.
function onMpIssueDateChange() {
  const prefixEl = document.getElementById('mp-doc-prefix');
  const serialEl = document.getElementById('mp-doc-serial');
  if (editingId.movePermit || prefixEl.dataset.manualEdit === '1' || serialEl.dataset.manualEdit === '1') return;
  const date = document.getElementById('mp-issue-date').value;
  if (!date) { prefixEl.value = ''; serialEl.value = ''; return; } // 빈 양식 — 번호도 손으로 적는다
  prefixEl.value = mpDocPrefixOf(date);
  serialEl.value = mpNextSerial(prefixEl.value);
}

function renderMpClinicalSigns(selected) {
  const wrap = document.getElementById('mp-clinical-signs');
  wrap.innerHTML = MP_CLINICAL_SIGNS.map((s, i) => `
    <label style="display:inline-flex;align-items:center;gap:5px;margin-right:14px;font-size:12px">
      <input type="checkbox" id="mp-sign-${i}" value="${s}" style="width:auto"${selected.includes(s) ? ' checked' : ''}> ${s}
    </label>`).join('');
}

function collectMpSigns() {
  return MP_CLINICAL_SIGNS.filter((_, i) => document.getElementById(`mp-sign-${i}`)?.checked);
}

// source를 넘기면 그 승인서 내용을 채운 채로 "새 발급" 화면을 연다(복제).
// editingId를 비워 두는 것이 핵심 — 저장하면 update가 아니라 insert로 간다.
function openMovePermitModal(id, source) {
  editingId.movePermit = id || null;
  const mp = id ? load('movePermits').find(x => x.id === id) : (source || null);
  const isDup = !id && !!source;
  document.getElementById('modal-mp-title').textContent =
    id ? '이동승인서 편집' : (isDup ? '이동승인서 발급 (복제)' : '이동승인서 발급');
  document.getElementById('mp-dup-hint').style.display = isDup ? '' : 'none';

  const today = new Date().toISOString().slice(0, 10);
  // 편집·복제는 그 건의 날짜를 그대로(빈 양식이면 빈칸 그대로), 새 발급만 오늘로 채운다.
  const issueDate = mp ? (mp.issueDate || '') : today;
  // 편집은 그 건의 번호를 그대로, 새 발급·복제는 발급일 기준으로 자동 부여한다(발급일이 비면 번호도 빈칸).
  const prefix = id ? (mp?.docNoPrefix ?? '') : mpDocPrefixOf(issueDate);

  document.getElementById('mp-form-type').innerHTML = Object.entries(MP_FORM_TYPES).map(([k, v]) =>
    `<option value="${k}"${(mp?.formType || 'general') === k ? ' selected' : ''}>${v}</option>`).join('');
  const prefixEl = document.getElementById('mp-doc-prefix');
  prefixEl.value = prefix;
  delete prefixEl.dataset.manualEdit;
  const serialEl = document.getElementById('mp-doc-serial');
  serialEl.value = id ? (mp?.docNoSerial ?? '') : (prefix ? mpNextSerial(prefix) : '');
  delete serialEl.dataset.manualEdit;
  document.getElementById('mp-issue-date').value = issueDate;

  populateFarmSelect('mp-farm', mp?.farmId || '');
  document.getElementById('mp-owner').value = mp?.owner || '';
  document.getElementById('mp-address').value = mp?.address || '';
  document.getElementById('mp-phone').value = mp?.phone || '';
  document.getElementById('mp-owner-birth').value = mp?.ownerBirth || '';
  document.getElementById('mp-head-count').value = mp?.headCount ?? '';

  renderMpClinicalSigns(mp?.clinicalSigns || []);
  document.getElementById('mp-dead-count').value = mp?.deadCount ?? '';
  document.getElementById('mp-laying-rate').value = mp?.layingRate ?? '';
  document.getElementById('mp-clinical-result').value = mp?.clinicalResult || '정상';

  document.getElementById('mp-sampling-date').value = mp?.samplingDate || '';
  document.getElementById('mp-test-result').value = mp?.testResult || '음성';
  document.getElementById('mp-test-16w').checked = !!mp?.test16w;
  document.getElementById('mp-test-36w').checked = !!mp?.test36w;
  document.getElementById('mp-test-56w').checked = !!mp?.test56w;
  document.getElementById('mp-mg-vaccine').value = mp?.mgVaccine || '';

  document.getElementById('mp-ship-to').value = mp?.shipTo || '';
  document.getElementById('mp-ship-count').value = mp?.shipCount ?? '';
  document.getElementById('mp-release-date').value = mp ? (mp.releaseDate || '') : today;
  document.getElementById('mp-vehicle-no').value = isDup ? '' : (mp?.vehicleNo || '');
  document.getElementById('mp-species').value = mp?.species || '';
  document.getElementById('mp-breed').value = mp?.breed || '';
  document.getElementById('mp-breed').dataset.auto = mp ? mpBreedFor(mp.species, mp.farmId) : '';
  document.getElementById('mp-age-label').value = mp?.ageLabel || '';
  document.getElementById('mp-carrier-name').value = isDup ? '' : (mp?.carrierName || '');
  document.getElementById('mp-carrier-phone').value = isDup ? '' : (mp?.carrierPhone || '');
  document.getElementById('mp-note').value = mp?.note || '';

  onMpFormTypeChange();
  onMpFarmChange(false);
  refreshMpCarrierLists();
  mpCarrierInit();
  openModal('modal-move-permit');
  // 확인자 서명: 편집·복제는 그 건을 따르고(예전 건은 도장), 새 건은 이 기기에서 마지막으로 쓴 방식.
  // 손 서명칸에는 그 건의 서명을, 없으면(새 건·도장이던 건) 이 기기에서 마지막으로 쓴 손 서명을 깔아 둔다.
  const dflt = mpDefaultSign();
  const mode = mp ? mpSignModeOf(mp) : dflt.signMode;
  mpPad.reset(mp && mode === 'sign' ? (mp.signature || null) : mpLastSignature());
  setMpSignMode(mode);
  if (isDup) document.getElementById('mp-carrier-name').focus();
}

// 같은 농장에서 차량만 바꿔 이어서 발급할 때. 운송인·차량번호는 비운 채로 연다.
function duplicateMovePermit(id) {
  const mp = load('movePermits').find(x => x.id === id);
  if (!mp) { alert('이동승인서를 찾을 수 없습니다.'); return; }
  openMovePermitModal(null, mp);
}

async function saveMovePermit() {
  const farmId = document.getElementById('mp-farm').value;
  const issueDate = document.getElementById('mp-issue-date').value || null; // 비우면 빈 양식(인쇄물에 빈칸)
  if (!farmId) { alert('농장을 선택해주세요.'); return; }
  const farm = load('farms').find(f => f.id === farmId);
  { const nm = document.getElementById('mp-carrier-name').value;
    const n = mpCarrierVehicles(nm).list.length;
    if (n > 1 && !document.getElementById('mp-vehicle-no').value.trim() &&
        !confirm(`${nm.trim()} 님은 차량이 ${n}대 등록되어 있는데 운송차량 번호가 비어 있습니다.\n차량 없이 저장할까요? (취소하면 차량을 고를 수 있습니다)`)) return; }
  const val = id => document.getElementById(id).value.trim();
  const numVal = id => { const v = document.getElementById(id).value; return v === '' ? null : Number(v); };
  const data = {
    formType: document.getElementById('mp-form-type').value,
    docNoPrefix: val('mp-doc-prefix'), docNoSerial: numVal('mp-doc-serial'),
    issueDate, farmId, farmName: farm.name,
    owner: val('mp-owner'), address: val('mp-address'), phone: val('mp-phone'),
    ownerBirth: val('mp-owner-birth'), headCount: numVal('mp-head-count'),
    clinicalSigns: collectMpSigns(), deadCount: numVal('mp-dead-count'),
    layingRate: numVal('mp-laying-rate'), clinicalResult: val('mp-clinical-result') || '정상',
    samplingDate: document.getElementById('mp-sampling-date').value || null,
    testResult: val('mp-test-result'),
    test16w: document.getElementById('mp-test-16w').checked,
    test36w: document.getElementById('mp-test-36w').checked,
    test56w: document.getElementById('mp-test-56w').checked,
    mgVaccine: val('mp-mg-vaccine'),
    shipTo: val('mp-ship-to'), shipCount: numVal('mp-ship-count'),
    releaseDate: document.getElementById('mp-release-date').value || null,
    vehicleNo: val('mp-vehicle-no'),
    species: val('mp-species'), breed: val('mp-breed'), ageLabel: val('mp-age-label'),
    carrierName: val('mp-carrier-name'), carrierPhone: val('mp-carrier-phone'),
    note: val('mp-note'),
    signMode: mpSignMode,
    signature: mpSignMode === 'sign' ? mpPad.exportPng() : null,
    issuedByEmail: await currentUserEmail(),
  };
  let saved;
  try {
    if (editingId.movePermit) saved = await updateRow('movePermits', editingId.movePermit, data);
    else saved = await insertRow('movePermits', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  await rememberMpCarrier(data.carrierName, data.vehicleNo, data.carrierPhone);
  mpRememberSign(data);
  const isNew = !editingId.movePermit;
  editingId.movePermit = null;
  closeModal('modal-move-permit');
  populateMpFarmFilter();
  renderMovePermits();
  if (isNew && confirm('이동승인서를 발급했습니다. 지금 인쇄하시겠습니까?')) printMovePermit(saved.id);
}

// ─── 빈 양식 ────────────────────────────────────────────────────────────────
// 농장 정보만 넣고, 현장에서 손으로 적을 칸(발급일·시료채취일·반출일·운송인·차량번호)은 비워서 인쇄한다.
// 발급번호는 발급일에서 만들므로 같이 비운다(필요하면 직접 적을 수 있다).
function clearMpHandwriteFields() {
  ['mp-issue-date', 'mp-doc-prefix', 'mp-doc-serial', 'mp-sampling-date', 'mp-release-date',
   'mp-carrier-name', 'mp-carrier-phone', 'mp-vehicle-no'].forEach(id => { document.getElementById(id).value = ''; });
  delete document.getElementById('mp-doc-prefix').dataset.manualEdit;
  delete document.getElementById('mp-doc-serial').dataset.manualEdit;
  mpCarrierInit();
}

// ─── 확인자 서명(✍️ 손 서명 / 🔴 도장) ───────────────────────────────────────
// 입식신고·출하대장과 같은 방식(서명칸은 js/signature.js 공용). 도장은 지금까지 찍던 병원 직인 그림이다.
// sign_mode가 없는 예전 건은 도장(원래 찍히던 대로). 확인자는 늘 같은 수의사라, 손 서명은 이 기기에
// 기억해 두었다가 다음 승인서(일괄 발급 포함)에 그대로 쓴다.
const MP_STAMP_SRC = 'img/rx-stamp-hospital.png';
const mpPad = sigPadCreate('mp-sig-canvas', { modalId: 'modal-move-permit', onChange: () => mpSigUpdateState() });
let mpSignMode = 'seal';
function mpSignModeOf(mp) { return mp && mp.signMode === 'sign' ? 'sign' : 'seal'; }
function mpLastSignature() { try { return localStorage.getItem('mpSignature') || null; } catch (_) { return null; } }
// 새 건·일괄 발급에 쓸 서명 — 이 기기에서 마지막으로 쓴 방식(처음엔 도장)과 마지막 손 서명.
function mpDefaultSign() {
  let mode = 'seal';
  try { mode = localStorage.getItem('mpSignMode') === 'sign' ? 'sign' : 'seal'; } catch (_) {}
  return { signMode: mode, signature: mode === 'sign' ? mpLastSignature() : null };
}
function mpRememberSign(data) {
  try {
    localStorage.setItem('mpSignMode', data.signMode);
    if (data.signMode === 'sign' && data.signature) localStorage.setItem('mpSignature', data.signature);
  } catch (_) { /* 저장 공간이 없으면 기억만 못 한다 */ }
}
function mpSignLabel(s) {
  return s.signMode === 'sign' ? (s.signature ? '✍️ 손 서명(지난번 서명)' : '✍️ 손 서명 — 저장된 서명이 없어 빈칸') : '🔴 도장(병원 직인)';
}

function setMpSignMode(mode) {
  mpSignMode = mode === 'sign' ? 'sign' : 'seal';
  document.querySelectorAll('input[name="mp-sign-mode"]').forEach(r => { r.checked = r.value === mpSignMode; });
  document.getElementById('mp-sig-draw').hidden = mpSignMode === 'seal';
  document.getElementById('mp-seal-box').hidden = mpSignMode !== 'seal';
  document.getElementById('mp-sig-clear').hidden = mpSignMode === 'seal';
  if (mpSignMode === 'sign') requestAnimationFrame(() => mpPad.redraw()); // 숨겨져 있던 캔버스는 폭이 0이었다
  mpSigUpdateState();
}

function mpSigUpdateState() {
  const el = document.getElementById('mp-sig-state');
  if (!el) return;
  const has = mpSignMode === 'seal' || mpPad.hasInk();
  el.textContent = mpSignMode === 'seal' ? '✓ 도장 — 「(인 또는 서명)」 위에 병원 직인이 찍힙니다'
    : has ? '✓ 서명됨' : '서명 없음 — 비워 두면 서명칸이 빈 채로 인쇄되어 직접 서명할 수 있습니다';
  el.className = has ? 'pr-sig-state ok' : 'pr-sig-state';
}

function clearMpSignature() { mpPad.clear(); }

function mpSignBadge(m) {
  if (mpSignModeOf(m) === 'seal') return '<span class="badge badge-red" title="병원 직인">도장</span>';
  return m.signature ? '<span class="badge badge-green">서명</span>'
    : '<span class="text-muted" style="font-size:11px" title="손 서명을 고르고 비워 둔 승인서입니다 — 종이에 직접 서명하세요">없음</span>';
}

// 「(인 또는 서명)」 자리. 크기는 em(서명란 글자 크기 기준)으로 정해, 공수의 보고서에 작게 넣은 서식에서도
// 같이 줄어들게 한다. 9.5pt에서 1em ≈ 3.35mm — 손 서명 높이 약 13mm, 폭은 40mm까지. 손 서명은 칸을 서명
// 폭만큼 넓혀 앞의 「○○○ 수의사」를 덮지 않게 한다. show=false(보고서의 도장 없는 서식)면 글자만.
function mpSignSlot(mp, show) {
  const hint = '(인 또는 서명)';
  if (!show) return `<span class="mp-signer-seal">${hint}</span>`;
  if (mpSignModeOf(mp) === 'seal') return `<span class="mp-signer-seal">${hint}<img class="mp-stamp" src="${MP_STAMP_SRC}" alt=""></span>`;
  if (!mp.signature) return `<span class="mp-signer-seal">${hint}</span>`;
  const size = sigPngSize(mp.signature);
  let h = 3.9, w = size ? h * size.w / size.h : 9;
  if (w > 12) { h = h * 12 / w; w = 12; }
  return `<span class="mp-signer-seal" style="min-width:${(w + 0.3).toFixed(2)}em;text-align:center">${hint}<img class="mp-sig-img" src="${mpEscapeHtml(mp.signature)}" alt="" style="width:${w.toFixed(2)}em;height:${h.toFixed(2)}em;margin-left:${(-w / 2).toFixed(2)}em;margin-top:${(-h / 2).toFixed(2)}em"></span>`;
}

// ─── A4 인쇄 (원본 서식의 11칸 × 16줄 배치를 그대로 옮김) ───────────────────
function mpCheck(on) { return on ? '■' : '□'; }

// 서식 안에서 날짜가 나오는 자리마다 표기 방식이 다르다(원본 엑셀의 서로 다른
// 셀 서식을 그대로 옮김) — 하나로 통일하면 실제 서식과 달라진다.
//   문서번호 줄  : "0716"      — 월일만, 구분자 없음(제 26-3-45 0716 호)
//   시료채취일 등: "07월 16일" — 월일만, 앞자리 0 유지
//   확인 서명란 : "2026년 7월 16일" — 연도 포함, 앞자리 0 없음(rxFormatDateKo와 동일)
function mpFormatMMDD(dateStr) {
  if (!dateStr) return '';
  const [, m, d] = dateStr.split('-');
  return `${m}${d}`;
}
function mpFormatDateMD(dateStr) {
  if (!dateStr) return '';
  const [, m, d] = dateStr.split('-');
  return `${m}월 ${d}일`;
}

// buildMovePermitHtml()은 한 건의 .print-page 마크업만 만든다. printMovePermit()
// (한 건)과 printSelectedMovePermits()(여러 건, 출하전검사와 같은 패턴)가
// 이걸 이어붙여 인쇄 대화상자를 한 번만 띄운다.
// 굵은 외곽선 안쪽(제목~서명란)은 buildMovePermitFrameHtml()이 만들고, 공수의 보고서
// 「일자별 근무내용」의 관련자료에도 같은 서식을 도장까지 그대로 넣는다(opts.stamp=false면 도장 없이).
function buildMovePermitHtml(mp) {
  return `
  <div class="print-page">
    <div class="mp-docno">제 ${mp.docNoPrefix || '　　　　'} - ${mp.docNoSerial ?? '　　'} ${mpFormatMMDD(mp.issueDate) || '　　　'} 호</div>
    ${buildMovePermitFrameHtml(mp)}
    ${mp.note ? `<div class="mp-note">비고 : ${mp.note}</div>` : ''}
  </div>`;
}

// 운송차량번호 칸은 서식의 한 칸(1/11)이라 "서울87아6081"을 한 줄에 다 넣으면 잘린다.
// 번호판처럼 두 줄(앞: 지역·숫자·한글 "서울87아" / 뒤: 네 자리 "6081")로 나눠 찍는다.
// 모양이 다른 번호(예전 형식·직접 적은 메모)는 그대로 두되 칸 안에서 줄이 바뀌게 한다.
function mpVehicleHtml(v) {
  const raw = String(v || '').trim();
  const m = raw.replace(/\s+/g, '').match(/^(.*[가-힣])(\d{4})$/);
  const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return m ? `${esc(m[1])}<br>${esc(m[2])}` : esc(raw);
}

function buildMovePermitFrameHtml(mp, opts = {}) {
  const stamp = opts.stamp !== false;
  const isBreeder = mp.formType === 'breeder';
  const signs = mp.clinicalSigns || [];
  const sign = s => `${mpCheck(signs.includes(s))} ${s}`;
  const n = v => (v == null || v === '' ? '' : Number(v).toLocaleString());
  // 품종이 비어 저장된 승인서(예전에 발급한 것)도 축종 규칙(mpBreedFor)으로 채워 찍는다. 적힌 값이 있으면 그대로.
  const breed = mp.breed || mpBreedFor(mp.species, mp.farmId) || '';

  // 7~9행만 서식에 따라 달라진다(위 주석의 표 참고).
  // 값 칸 정렬: 정밀검사결과·일령·운송인성명처럼 한두 단어로 끝나는 짧은 값은 전부
  // 가운데 정렬로 통일한다(같은 줄의 임상관찰결과만 왼쪽에 남아 있으면 줄 안에서
  // 정렬이 어긋나 보인다). 농장명·주소·대표자·주민등록번호처럼 길어질 수 있는
  // 텍스트만 왼쪽 정렬로 남겨 둔다.
  const row7 = isBreeder
    ? `<td class="lbl" colspan="3">임상관찰결과</td><td colspan="2" class="ctr">${mp.clinicalResult || ''}</td>
       <td class="lbl" colspan="3">정밀검사실시여부</td>
       <td class="ctr">${mpCheck(mp.test16w)}16주령</td><td class="ctr">${mpCheck(mp.test36w)}36주령</td><td class="ctr">${mpCheck(mp.test56w)}56주령</td>`
    : `<td class="lbl" colspan="3">임상관찰결과</td><td colspan="2" class="ctr">${mp.clinicalResult || ''}</td>
       <td class="lbl" colspan="3">시료채취일</td><td class="date">${mpFormatDateMD(mp.samplingDate)}</td>
       <td class="lbl">정밀검사<br>결과</td><td class="ctr">${mp.testResult || ''}</td>`;

  const row8 = isBreeder
    ? `<td class="lbl" colspan="2">출 하<br>수수(개수)</td><td colspan="2" class="ctr">${n(mp.shipCount)}</td>
       <td class="lbl" colspan="3">MG 백신 사용여부<br>(MG 백신명/접종일자)</td><td class="ctr">${mp.mgVaccine || ''}</td>
       <td class="lbl">운송차량<br>번　　호</td><td class="ctr mp-veh">${mpVehicleHtml(mp.vehicleNo)}</td>`
    : `<td class="lbl" colspan="2">출 하</td><td colspan="2" class="ctr">${mp.shipTo || ''}</td>
       <td class="lbl" colspan="3">반출일</td><td class="date">${mpFormatDateMD(mp.releaseDate)}</td>
       <td class="lbl">운송차량<br>번호</td><td class="ctr mp-veh">${mpVehicleHtml(mp.vehicleNo)}</td>`;

  const row9 = isBreeder
    ? `<td class="lbl" colspan="2">축 종</td><td class="ctr">${mp.species || ''}</td>
       <td class="lbl">품종</td><td colspan="2" class="ctr">${breed}</td>
       <td class="lbl">운송인 성명<br>(구매자)</td><td class="ctr">${mp.carrierName || ''}</td>
       <td class="lbl">전화번호</td><td class="ctr">${mp.carrierPhone || ''}</td>`
    : `<td class="lbl" colspan="2">축 종</td><td class="ctr">${mp.species || ''}</td>
       <td class="lbl">품종</td><td colspan="2" class="ctr">${breed}</td>
       <td class="lbl">일령</td><td class="ctr">${mp.ageLabel || ''}</td>
       <td class="lbl">운송인<br>성명</td><td class="ctr">${mp.carrierName || ''}</td>`;

  const closing = isBreeder
    ? ['상기 가축은 가축전염병예방법에 의거 임상 관찰, 정밀검사 결과 특이 증상이 없고, 정밀검사',
       '3회를 적절히 받았으며, 운반차량이 관련 규정에 의거 적절하게 청소·소독되었음을 확인합니다.']
    : ['상기 가축은 가축전염병예방법에 의거 임상 관찰, 정밀검사 결과 특이 증상이 없고',
       '운반차량이 관련 규정에 의거 적절하게 청소·소독되었음을 확인합니다.'];

  // 문서번호만 굵은 테두리 밖에 떠 있고, 제목부터 맺음말·날짜·서명란까지는 전부 하나의
  // 굵은 외곽선(mp-frame) 안에 들어간다. 표를 감싸는 별도 div가 굵은 외곽선을 담당한다
  // — border-collapse에서는 table 자신의 border가 칸 border와의 충돌에서 안정적으로
  // 이기지 않아(실측 확인), table에 직접 굵은 테두리를 주는 방식은 외곽선이 전혀 안
  // 보이는 문제가 있었다.
  return `
    <div class="mp-frame">
    <div class="mp-title">${isBreeder ? '가금류 이동 승인서' : '검사증명서(가금류 이동 승인서)'}</div>
    <table class="mp-table">
      <colgroup>${'<col style="width:9.09%">'.repeat(11)}</colgroup>
      <tr>
        <td class="lbl" rowspan="2">농장<br>현황</td>
        <td class="lbl">농장명</td><td colspan="2">${mp.farmName || ''}</td>
        <td class="lbl" colspan="2">주소</td><td colspan="3">${mp.address || ''}</td>
        <td class="lbl">사육두수</td><td class="ctr">${n(mp.headCount)}</td>
      </tr>
      <tr>
        <td class="lbl">대표자</td><td colspan="2">${mp.owner || ''}</td>
        <td class="lbl" colspan="2">주민등록번호</td><td colspan="3">${mp.ownerBirth || ''}</td>
        <td class="lbl">전화번호</td><td class="ctr">${mp.phone || ''}</td>
      </tr>
      <tr>
        <td class="lbl" rowspan="2">임상<br>검사</td>
        <td colspan="10" class="mp-signs">${[MP_CLINICAL_SIGNS[0], MP_CLINICAL_SIGNS[1], MP_CLINICAL_SIGNS[2], MP_CLINICAL_SIGNS[3], MP_CLINICAL_SIGNS[4]].map(sign).join('　')}</td>
      </tr>
      <tr>
        <td colspan="10" class="mp-signs">${sign(MP_CLINICAL_SIGNS[5])}　□ 최근 15일이내 폐사 수수 ( ${mp.deadCount ?? '　'} 수)　□ 산란율( ${mp.layingRate ?? '　'} %)</td>
      </tr>
      <tr>${row7}</tr>
      <tr>
        <td class="lbl" rowspan="3">출하<br><br>및<br><br>운송</td>
        ${row8}
      </tr>
      <tr>${row9}</tr>
      <tr>
        <td class="lbl" colspan="2">운 반<br>차 량</td>
        <td colspan="8" class="mp-rule">${MP_VEHICLE_RULES.map(rule => `■ ${rule}`).join('<br>')}</td>
      </tr>
    </table>
    <div class="mp-closing">${closing[0]}</div>
    <div class="mp-closing">${closing[1]}</div>
    <div class="mp-date">${mp.issueDate ? rxFormatDateKo(mp.issueDate) : '　　　　년　　　월　　　일'}</div>
    <div class="mp-signer">
      <span class="mp-signer-label">확 인 자(가축방역관 소속 및 성명)</span>
      <span class="mp-signer-name">${RX_CLINIC.name} ${RX_CLINIC.vetName} 수의사</span>
      ${mpSignSlot(mp, stamp)}
    </div>
    </div>`;
}

function printMovePermit(id) {
  const mp = load('movePermits').find(x => x.id === id);
  if (!mp) return;
  document.getElementById('print-area').innerHTML = buildMovePermitHtml(mp);
  setTimeout(() => window.print(), 200);
}

function printSelectedMovePermits() {
  const list = mpSelectedPermits(); // PDF와 같이 발급번호 순(1호→)으로 인쇄
  if (!list.length) { alert('인쇄할 항목을 먼저 체크해주세요.'); return; }
  document.getElementById('print-area').innerHTML = list.map(buildMovePermitHtml).join('');
  setTimeout(() => window.print(), 200);
}
