// ─── 입추(사육배치) 관리 ────────────────────────────────────────────────
let currentBatchId = null;

function computeDayAge(placementDate) {
  const start = new Date(placementDate + 'T00:00:00');
  const today = new Date(); today.setHours(0,0,0,0);
  return Math.floor((today - start) / 86400000) + 1;
}

// 육계는 35일령 전후로 출하되므로 35일령을 넘긴(36일령부터) 육계 계군은 사육완료로 본다.
// 예전에는 화면에만 "출하완료"로 보이고 status는 'active'로 남겨 두었는데, 그러면
// status==='active'를 그대로 쓰는 대시보드(농장별 일령·사육중 입추 수)·농장 목록 등에는
// 몇 달 전 계군이 계속 "사육중"으로 나왔다(예: 충청농장 9/11 계군 102일령).
// 이제 status 자체를 'completed'로 바꾼다:
//  - 서버: 매일 KST 00:05 pg_cron이 auto_complete_broiler_batches()를 돌려 바꾸고
//    batch_auto_complete_log에 기록한다(supabase/schema.sql).
//  - 앱: 저장할 때 이미 35일령을 넘긴 육계 계군(지난 입추를 뒤늦게 입력한 경우)은 바로 사육완료로 저장한다.
// 아래 '출하완료'는 자정이 지나 36일령이 됐는데 아직 00:05 작업 전인 몇 분 사이에만 보인다.
const BROILER_SHIP_AGE = 35;
function isBroilerPastShipAge(species, placementDate) {
  return species === '육계' && !!placementDate && computeDayAge(placementDate) > BROILER_SHIP_AGE;
}

function computeBatchDisplayStatus(b) {
  if (b.status === 'completed') return { label: '사육완료', badgeClass: 'badge-teal' };
  if (isBroilerPastShipAge(b.species, b.placementDate)) {
    return { label: '출하완료', badgeClass: 'badge-purple' };
  }
  return { label: '사육중', badgeClass: 'badge-green' };
}

function populateProgramSelectForFarm(selectId, farmId, val) {
  const programs = load('programs').filter(p => p.farmId === farmId);
  const sel = document.getElementById(selectId);
  if (!sel) return;
  sel.innerHTML = '<option value="">투약 프로그램 선택 (선택)</option>' + programs.map(p =>
    `<option value="${p.id}"${p.id===val?' selected':''}>${p.name}</option>`
  ).join('');
}

function onBatchFarmChange() {
  const farmId = document.getElementById('b-farm').value;
  populateProgramSelectForFarm('b-program', farmId, '');
  const farm = load('farms').find(f => f.id === farmId);
  if (farm && farm.count && !document.getElementById('b-count').value) {
    document.getElementById('b-count').value = farm.count;
  }
  if (farm && farm.type && !document.getElementById('b-species').value) {
    // 농장 축종이 목록에 없는 값(예: 예전 '오리')이면 그대로 넣었을 때 선택이 풀려
    // 축종이 빈 값으로 저장되므로, 먼저 임시 option을 확보한다.
    ensureSelectOption(document.getElementById('b-species'), farm.type);
    document.getElementById('b-species').value = farm.type;
    populateBatchBreedSelect(farm.type, '');
  }
  const houseSel = document.getElementById('b-house');
  const curHouse = houseSel.value === '__custom__' ? document.getElementById('b-house-custom-input').value : houseSel.value;
  populateBatchHouseSelect(farmId, curHouse);
}

// 농장의 "동수"만큼 1동~N동 선택지를 만들고, 현재 값이 그 범위 밖이면(다른 농장에서
// 넘어왔거나 자유롭게 적어둔 값) "직접 입력" 옵션으로 유지한다.
function populateBatchHouseSelect(farmId, selectedHouse) {
  const farm = load('farms').find(f => f.id === farmId);
  const n = farm?.houses ? Number(farm.houses) : 0;
  const opts = [];
  for (let i = 1; i <= n; i++) opts.push(`${i}동`);
  const isCustom = !!selectedHouse && !opts.includes(selectedHouse);
  const sel = document.getElementById('b-house');
  sel.innerHTML = '<option value="">동 선택</option>'
    + opts.map(o => `<option value="${o}"${o===selectedHouse?' selected':''}>${o}</option>`).join('')
    + `<option value="__custom__"${isCustom?' selected':''}>✏️ 직접 입력</option>`;
  document.getElementById('b-house-custom').style.display = isCustom ? '' : 'none';
  document.getElementById('b-house-custom-input').value = isCustom ? selectedHouse : '';
}
function onBatchHouseSelectChange() {
  document.getElementById('b-house-custom').style.display = document.getElementById('b-house').value === '__custom__' ? '' : 'none';
}

// 축종이 육계/산란계일 때만 CONSULT_BREEDS(js/breedStandards.js)의 품종 목록을 채운다.
// 그 외 축종은 표준 매뉴얼 자체가 없어 대시보드 요약 대상에서 자연히 빠진다.
function populateBatchBreedSelect(species, selectedBreed) {
  const sel = document.getElementById('b-breed');
  const hint = document.getElementById('b-breed-hint');
  if (species === '삼계') {
    sel.disabled = false;
    hint.style.display = 'none';
    sel.innerHTML = '<option value="">품종 선택</option>' + SAMGYE_BREEDS.map(name =>
      `<option value="${name}"${name === selectedBreed ? ' selected' : ''}>${name}</option>`).join('');
    return;
  }
  const speciesKey = species === '육계' ? 'broiler' : species === '산란계' ? 'layer' : null;
  if (!speciesKey) {
    sel.innerHTML = '<option value="">-</option>';
    sel.disabled = true;
    hint.style.display = species ? '' : 'none';
    return;
  }
  sel.disabled = false;
  hint.style.display = 'none';
  const breeds = CONSULT_BREEDS[speciesKey].breeds;
  sel.innerHTML = '<option value="">품종 선택</option>' + Object.entries(breeds).map(([key, b]) =>
    `<option value="${key}"${key===selectedBreed?' selected':''}>${b.name}</option>`
  ).join('');
}
function onBatchSpeciesChange() {
  populateBatchBreedSelect(document.getElementById('b-species').value, '');
}

// 중추로 들여온 계군은 병아리 입식일을 모를 수 있다. 중추 입식일과 그날의 일령(입식일이 1일령)으로
// 거꾸로 계산해 입추일 칸에 채운다. 입추일은 그대로 일령 계산의 기준이므로 저장 구조는 바뀌지 않는다.
const MID_AGE_KEY = 'batch_mid_age';

function calcBatchPlacementFromMid() {
  const midDate = document.getElementById('b-mid-date').value;
  const age = Number(document.getElementById('b-mid-age').value);
  const hint = document.getElementById('b-mid-hint');
  if (!midDate || !Number.isInteger(age) || age < 1) {
    hint.textContent = '중추 입식일과 그날의 일령을 입력하면 병아리 입식일(입추일)을 거꾸로 계산해 위 입추일에 채웁니다.';
    return;
  }
  const [y, m, d] = midDate.split('-').map(Number);
  const placement = new Date(Date.UTC(y, m - 1, d - (age - 1))).toISOString().slice(0, 10);
  document.getElementById('b-placement-date').value = placement;
  hint.textContent = `중추 입식일 ${midDate}(${age}일령) → 병아리 입식일 ${placement} 로 계산해 입추일에 넣었습니다.`;
  try { localStorage.setItem(MID_AGE_KEY, String(age)); } catch (e) { /* 기억 못 해도 계산엔 지장 없음 */ }
}

// 입추일을 직접 고치면 앞서 계산에 쓴 중추 입력과 어긋나므로 중추 칸은 비운다.
function onBatchPlacementManual() {
  document.getElementById('b-mid-date').value = '';
  document.getElementById('b-mid-hint').textContent = '중추 입식일과 그날의 일령을 입력하면 병아리 입식일(입추일)을 거꾸로 계산해 위 입추일에 채웁니다.';
}

function openBatchModal(id) {
  editingId.batch = id || null;
  const b = id ? load('batches').find(x => x.id === id) : null;
  document.getElementById('modal-batch-title').textContent = id ? '입추 편집' : '입추 등록';
  populateFarmSelect('b-farm', b?.farmId || '');
  populateProgramSelectForFarm('b-program', b?.farmId || '', b?.programId || '');
  // 축종 목록에서 '오리'를 뺐으므로, 이미 그 값으로 저장된 배치는 임시 option으로 살려둔다.
  ensureSelectOption(document.getElementById('b-species'), b?.species || '');
  document.getElementById('b-species').value = b?.species || '';
  populateBatchBreedSelect(b?.species || '', b?.breed || '');
  populateBatchHouseSelect(b?.farmId || '', b?.house || '');
  document.getElementById('b-placement-date').value = b?.placementDate || new Date().toISOString().slice(0,10);
  document.getElementById('b-count').value = b?.birdCount || '';
  document.getElementById('b-mid-date').value = '';
  let lastMidAge = '';
  try { lastMidAge = localStorage.getItem(MID_AGE_KEY) || ''; } catch (e) { /* 저장값 없이 진행 */ }
  document.getElementById('b-mid-age').value = lastMidAge;
  document.getElementById('b-mid-hint').textContent = '중추 입식일과 그날의 일령을 입력하면 병아리 입식일(입추일)을 거꾸로 계산해 위 입추일에 채웁니다.';
  document.getElementById('b-notes').value = b?.notes || '';
  const statusWrap = document.getElementById('b-status-wrap');
  statusWrap.style.display = id ? '' : 'none';
  document.getElementById('b-status').value = b?.status || 'active';
  openModal('modal-batch');
}

async function saveBatch() {
  const farmId = document.getElementById('b-farm').value;
  const placementDate = document.getElementById('b-placement-date').value;
  if (!farmId || !placementDate) { alert('농장과 입추일은 필수입니다.'); return; }
  const programId = document.getElementById('b-program').value || null;
  const programName = programId ? (load('programs').find(p => p.id === programId)?.name || '') : '';
  const houseSel = document.getElementById('b-house').value;
  const house = houseSel === '__custom__' ? document.getElementById('b-house-custom-input').value.trim() : houseSel;
  const data = {
    farmId, programId, programName,
    house,
    placementDate,
    birdCount: document.getElementById('b-count').value,
    species: document.getElementById('b-species').value || null,
    breed: document.getElementById('b-breed').value || null,
    notes: document.getElementById('b-notes').value.trim(),
    status: editingId.batch ? (document.getElementById('b-status').value || 'active') : 'active',
  };
  // 35일령을 넘긴 육계는 사육중으로 둘 수 없다(서버 작업이 밤에 어차피 사육완료로 바꾼다) — 저장할 때 바로 맞춘다.
  if (data.status === 'active' && isBroilerPastShipAge(data.species, placementDate)) {
    data.status = 'completed';
    alert(`육계 ${computeDayAge(placementDate)}일령 — 35일령을 넘겨 사육완료로 저장합니다.`);
  }
  try {
    if (editingId.batch) await updateRow('batches', editingId.batch, data);
    else await insertRow('batches', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  closeModal('modal-batch');
  renderBatches();
}

async function deleteBatch(id) {
  if (!confirm('이 입추 기록을 삭제하시겠습니까? 연결된 투약 이력도 함께 삭제됩니다.')) return;
  try { await deleteRow('batches', id); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  renderBatches();
}

// 행 클릭은 이미 상세 화면 이동에 쓰이고 있어서(openBatchDetail), 진료기록처럼
// 행 전체를 눌러 고르게 하면 편집·삭제를 누르기도 전에 상세로 넘어가 버린다.
// 그래서 여기는 행 왼쪽의 작은 체크박스로만 고른다(체크박스 칸은 클릭이 상세
// 이동으로 안 번지게 stopPropagation) — 나머지 행 클릭은 그대로 상세로 이동한다.
let batchSelectedId = null;

function renderBatches() {
  const batches = load('batches');
  // 필터가 바뀌었거나 삭제돼서 골라둔 항목이 더 이상 목록에 없으면 선택을 비운다.
  if (batchSelectedId && !batches.some(b => b.id === batchSelectedId)) batchSelectedId = null;
  const editBtn = document.getElementById('batch-edit-btn');
  const deleteBtn = document.getElementById('batch-delete-btn');
  if (editBtn) editBtn.disabled = !batchSelectedId;
  if (deleteBtn) deleteBtn.disabled = !batchSelectedId;

  const tbody = document.getElementById('batch-tbody');
  const empty = document.getElementById('batch-empty');
  const farms = load('farms');
  const programs = load('programs');
  // 검색칸: 농장명·농장주·프로그램·동·축종/품종·입추일(초성 가능 — app.js의 searchMatchAny).
  const q = (document.getElementById('batch-search')?.value || '').trim();
  const shown = !q ? batches : batches.filter(b => {
    const farm = farms.find(f => f.id === b.farmId);
    const prog = programs.find(p => p.id === b.programId);
    const sk = b.species === '육계' ? 'broiler' : b.species === '산란계' ? 'layer' : null;
    const breed = sk && b.breed ? (CONSULT_BREEDS[sk].breeds[b.breed]?.name || b.breed) : '';
    return searchMatchAny([farm?.name, farm?.owner, prog?.name || b.programName, b.house, b.species, breed, b.placementDate], q);
  });
  const msg = document.getElementById('batch-empty-msg');
  if (msg) msg.textContent = batches.length ? '검색어에 맞는 입추 기록이 없습니다.' : '등록된 입추 기록이 없습니다. 입추를 등록해주세요.';
  if (!shown.length) { tbody.innerHTML=''; empty.style.display=''; return; }
  empty.style.display='none';
  tbody.innerHTML = shown.map(b => {
    const farm = farms.find(f => f.id === b.farmId);
    const prog = programs.find(p => p.id === b.programId);
    const dayAge = computeDayAge(b.placementDate);
    const dayAgeLabel = dayAge < 1 ? '입추 예정' : `${dayAge}일령`;
    const displayStatus = computeBatchDisplayStatus(b);
    const statusBadge = `<span class="badge ${displayStatus.badgeClass}">${displayStatus.label}</span>`;
    const speciesKey = b.species === '육계' ? 'broiler' : b.species === '산란계' ? 'layer' : null;
    const breedName = speciesKey && b.breed ? (CONSULT_BREEDS[speciesKey].breeds[b.breed]?.name || b.breed) : '-';
    const selected = b.id === batchSelectedId;
    return `<tr style="cursor:pointer${selected ? ';background:var(--accent-light)' : ''}" onclick="openBatchDetail('${b.id}')">
      <td onclick="event.stopPropagation()" style="text-align:center">
        <input type="checkbox" ${selected ? 'checked' : ''} onchange="selectBatchRow('${b.id}')" title="선택해서 편집·삭제">
      </td>
      <td><strong>${farm?.name || '(삭제된 농장)'}</strong></td>
      <td>${prog ? prog.name : (b.programName || '-')}</td>
      <td>${b.placementDate}</td>
      <td><strong>${dayAgeLabel}</strong></td>
      <td>${b.birdCount ? Number(b.birdCount).toLocaleString()+'수' : '-'}</td>
      <td>${b.house || '-'}</td>
      <td>${b.species ? `${b.species}${breedName !== '-' ? ' · '+breedName : ''}` : '-'}</td>
      <td>${statusBadge}</td>
    </tr>`;
  }).join('');
}

// 같은 행을 다시 체크하면 선택을 해제한다(다시 눌러 접을 수 있게).
function selectBatchRow(id) {
  batchSelectedId = batchSelectedId === id ? null : id;
  renderBatches();
}

function editSelectedBatch() {
  if (!batchSelectedId) return;
  openBatchModal(batchSelectedId);
}

function deleteSelectedBatch() {
  if (!batchSelectedId) return;
  deleteBatch(batchSelectedId);
}

function openBatchDetail(id) {
  currentBatchId = id;
  showPage('batch-detail');
}

function renderBatchDetail() {
  const wrap = document.getElementById('batch-detail-body');
  const b = load('batches').find(x => x.id === currentBatchId);
  if (!b) { wrap.innerHTML = '<div class="empty-state"><p>입추 기록을 찾을 수 없습니다.</p></div>'; return; }
  const farm = load('farms').find(f => f.id === b.farmId);
  const prog = b.programId ? load('programs').find(p => p.id === b.programId) : null;
  const dayAge = computeDayAge(b.placementDate);
  const logs = load('medicationLogs').filter(l => l.batchId === b.id);

  document.getElementById('topbar-title').textContent = `입추 상세 · ${farm?.name || ''}`;

  let rowsHtml = '';
  if (prog) {
    for (let i = 1; i <= prog.duration; i++) {
      const d = prog.days.find(x => x.day === i);
      const hasPlan = d && ((d.drugs && d.drugs.length) || d.vaccine);
      const isToday = i === dayAge, isFuture = i > dayAge;
      // 계획일의 상태는 세 가지다: 투약함 / 안 하기로 함(미투약) / 아직 기록 안 함.
      // 계획대로 투약하지 않는 날도 있으므로, 미투약을 기록으로 남길 수 있어야
      // "잊어버려서 비어 있는 것"과 구분된다.
      const loggedForDay = logs.filter(l => l.programDay === i);
      const givenForDay = loggedForDay.filter(l => l.administered !== false);
      const skippedForDay = loggedForDay.filter(l => l.administered === false);
      let statusCell = '<span class="text-muted">-</span>';
      if (hasPlan) {
        if (givenForDay.length) {
          statusCell = '<span class="badge badge-green">투약</span>';
        } else if (skippedForDay.length) {
          const reason = skippedForDay[0].note || '';
          statusCell = `<span class="badge badge-amber">미투약</span>` +
            (reason && reason !== '미투약' ? `<div style="font-size:10px;color:var(--text-secondary);margin-top:2px">${reason}</div>` : '');
        } else if (i <= dayAge) {
          statusCell = `<span class="badge badge-red">미기록</span>
            <div class="flex-gap" style="margin-top:4px;gap:4px">
              <button class="btn btn-outline btn-sm" onclick="openMedicationLogModal('${b.id}',${i})">투약</button>
              <button class="btn btn-outline btn-sm" onclick="recordNotAdministered('${b.id}',${i})">미투약</button>
            </div>`;
        } else {
          statusCell = '<span class="text-muted">예정</span>';
        }
      }
      // 계획이 없는 날에도 버튼을 둔다 — 빈 날에 약품/백신을 새로 넣는 통로이기도 하다.
      rowsHtml += `<div class="day-plan-row ${isToday?'today':''} ${isFuture?'future':''}">
        <div class="program-cell num">${i}일<div style="font-size:10px;color:var(--text-secondary);font-weight:400">${programDayDateShort(b.placementDate, i)}</div></div>
        <div class="program-cell">${dayDrugPillsHtml(d)}</div>
        <div class="program-cell">${dayVaccinePillHtml(d)}</div>
        <div class="program-cell" style="color:var(--text-secondary);font-size:11px">${d?.note||''}</div>
        <div class="program-cell">${statusCell}</div>
        <div class="program-cell" style="text-align:center">
          <button class="btn btn-outline btn-sm" onclick="openDayPlanModal('${b.programId}',${i},'${b.placementDate}')" title="${i}일령의 투약 프로그램 계획을 고칩니다">변경</button>
        </div>
      </div>`;
    }
  }

  // 이 배치에 입력된 품종을 기준으로, 표준 매뉴얼에서 사육 전 기간의 목표 온·습도를
  // 찾아 구간표로 정리한다. 오늘 해당하는 구간은 따로 표시해 현장에서 바로 보게 한다.
  const envHtml = buildBatchEnvHtml(b, dayAge);

  const logsHtml = logs.length ? `<div class="tbl-wrap"><table><thead><tr><th>일령</th><th>날짜</th><th>구분</th><th>약품</th><th>백신</th><th>메모</th><th>기록자</th><th>관리</th></tr></thead><tbody>
    ${logs.slice().sort((a,b2)=>(b2.programDay||0)-(a.programDay||0)).map(l => `<tr>
      <td>${l.programDay ? l.programDay+'일' : '-'}</td>
      <td>${l.logDate}</td>
      <td>${l.administered === false ? '<span class="badge badge-amber">미투약</span>' : '<span class="badge badge-green">투약</span>'}</td>
      <td>${l.drugName||'-'}</td>
      <td>${l.vaccineName||'-'}</td>
      <td style="color:var(--text-secondary)">${l.note||'-'}</td>
      <td style="color:var(--text-secondary);font-size:11px">${l.administeredByEmail||'-'}</td>
      <td><button class="btn btn-danger btn-sm" onclick="deleteMedicationLog('${l.id}')">삭제</button></td>
    </tr>`).join('')}
  </tbody></table></div>` : '<div class="empty-state"><p>기록된 투약 이력이 없습니다.</p></div>';

  wrap.innerHTML = `
    <button class="btn btn-outline btn-sm mb-16" onclick="showPage('batches')">← 목록으로</button>
    <div class="batch-hero">
      <div class="stat-card"><div class="stat-label">현재 일령</div><div class="stat-value big">${dayAge<1?'예정':dayAge+'일'}</div><div class="stat-sub">${b.status==='completed'?'사육 종료':computeBatchDisplayStatus(b).label}</div></div>
      <div class="stat-card"><div class="stat-label">농장</div><div class="stat-value" style="font-size:16px">${farm?.name||'-'}</div><div class="stat-sub">${b.house?b.house+' · ':''}${farm?.address||''}</div></div>
      <div class="stat-card"><div class="stat-label">프로그램</div><div class="stat-value" style="font-size:16px">${prog?prog.name:(b.programName||'-')}</div><div class="stat-sub">${prog?prog.duration+'일령 프로그램':''}</div></div>
      <div class="stat-card"><div class="stat-label">입추수수</div><div class="stat-value" style="font-size:16px">${b.birdCount?Number(b.birdCount).toLocaleString()+'수':'-'}</div><div class="stat-sub">입추일 ${b.placementDate}</div></div>
    </div>
    <div class="card mb-16">
      <div class="card-header"><div class="card-title">일자별 계획 대비 실적</div></div>
      ${prog ? `<div style="border:1px solid var(--border);border-radius:8px;overflow-x:auto">
        <div class="day-plan-row" style="background:var(--bg)">
          <div class="program-cell head" style="text-align:center">일령</div>
          <div class="program-cell head">💊 약품투약</div>
          <div class="program-cell head">💉 백신사항</div>
          <div class="program-cell head">⚠️ 중요사항</div>
          <div class="program-cell head">기록상태</div>
          <div class="program-cell head" style="text-align:center">계획</div>
        </div>
        ${rowsHtml}
      </div>` : '<div class="empty-state"><p>연결된 투약 프로그램이 없습니다. 편집에서 프로그램을 선택하세요.</p></div>'}
    </div>
    ${envHtml}
    <div class="card">
      <div class="card-header"><div class="card-title">투약 이력</div></div>
      ${logsHtml}
    </div>
  `;
}

// 배치에 등록된 품종 → 표준 매뉴얼의 일령/주령별 목표 온·습도 구간표.
// 품종이 없거나 매뉴얼이 없는 축종(오리·토종닭 등)이면 안내만 띄운다.
function buildBatchEnvHtml(b, dayAge) {
  const speciesKey = speciesKeyOf(b.species);
  const breed = speciesKey ? CONSULT_BREEDS[speciesKey]?.breeds[b.breed] : null;
  if (!speciesKey || !breed) {
    return `<div class="card mb-16">
      <div class="card-header"><div class="card-title">🌡️ 계사 목표 온·습도</div></div>
      <p class="text-muted">${b.species && !speciesKey
        ? `${b.species}는 육종회사 표준 온·습도 매뉴얼이 등록돼 있지 않습니다(육계·산란계만 지원).`
        : '이 배치에 축종·품종이 입력되어 있지 않습니다. 편집에서 품종을 선택하면 매뉴얼 기준 온·습도가 표시됩니다.'}</p>
    </div>`;
  }
  const isBroiler = speciesKey === 'broiler';
  const table = isBroiler ? BROILER_ENV_DEFAULT : LAYER_ENV_DEFAULT;
  const curAge = isBroiler ? dayAge : Math.ceil(dayAge / 7);
  const curBand = dayAge >= 1 ? lookupEnvStandard(speciesKey, b.breed, curAge) : null;

  let prev = 0;
  const rows = table.map(band => {
    const key = isBroiler ? 'maxDay' : 'maxWeek';
    const lo = prev + 1;
    const hi = band[key];
    prev = hi;
    const label = hi >= 999 ? `${lo}${isBroiler ? '일령' : '주령'}~` : `${lo}~${hi}${isBroiler ? '일령' : '주령'}`;
    const isNow = curBand && band.stage === curBand.stage && curAge >= lo && (hi >= 999 || curAge <= hi);
    return `<tr${isNow ? ' style="background:var(--accent-light);font-weight:700"' : ''}>
      <td>${label}${isNow ? ' <span class="badge badge-blue">현재</span>' : ''}</td>
      <td>${band.stage}</td>
      <td><strong style="color:var(--accent)">${band.tMin}~${band.tMax}℃</strong> <span class="text-muted">(목표 ${band.t}℃)</span></td>
      <td>${band.rhMin}~${band.rhMax}%</td>
    </tr>`;
  }).join('');

  const nowLine = curBand
    ? `<div class="mb-16" style="font-size:13px">오늘 <strong>${isBroiler ? dayAge + '일령' : curAge + '주령'}</strong> ·
        목표 온도 <strong style="color:var(--accent)">${curBand.tRange}</strong> ·
        목표 습도 <strong>${curBand.rhRange}</strong> <span class="text-muted">(${curBand.stage})</span></div>`
    : '<div class="mb-16 text-muted" style="font-size:13px">아직 입추 전이라 현재 구간이 없습니다.</div>';

  return `<div class="card mb-16">
    <div class="card-header"><div class="card-title">🌡️ 계사 목표 온·습도 — ${breed.name}</div></div>
    ${nowLine}
    <div class="tbl-wrap"><table>
      <thead><tr><th>구간</th><th>단계</th><th>목표 온도</th><th>목표 습도</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="text-muted mt-16" style="font-size:11px">
      출처: ${curBand ? curBand.source : ENV_SOURCE[speciesKey]}<br>
      계사 내부 기준값입니다. 온도계 수치보다 계군의 행동(헐떡임·웅크림·분산)을 최종 판단 기준으로 삼고,
      농장이 보유한 매뉴얼 판본과 다르면 그 값을 우선하세요.
    </p>
  </div>`;
}
