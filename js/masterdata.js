// ─── 약품 관리 ────────────────────────────────────────────────────────────
// 기본 분류 + 이미 등록된 약품들이 쓰고 있는 분류(직접입력으로 추가된 것 포함)를
// 합쳐서 보여준다. 새 분류는 별도 테이블 없이 "이미 그 분류로 저장된 약품이
// 있다"는 사실 자체로 선택지에 계속 남는다.
const DRUG_TYPE_BASE = ['항생제','콕시듐제','백신','영양제','소독제','성장촉진제','대사촉진제','기타'];
function collectDrugTypes() {
  const used = load('drugs').map(d => d.type).filter(Boolean);
  const extra = [...new Set(used)].filter(t => !DRUG_TYPE_BASE.includes(t)).sort();
  return [...DRUG_TYPE_BASE, ...extra];
}
function populateDrugTypeSelect(selectedType) {
  const sel = document.getElementById('d-type');
  sel.innerHTML = collectDrugTypes().map(t => `<option value="${t}"${t===selectedType?' selected':''}>${t}</option>`).join('')
    + `<option value="__custom__">✏️ 직접 입력</option>`;
  document.getElementById('d-type-custom').style.display = 'none';
  document.getElementById('d-type-custom-input').value = '';
}
function onDrugTypeChange() {
  document.getElementById('d-type-custom').style.display = document.getElementById('d-type').value === '__custom__' ? '' : 'none';
}
function populateDrugTypeFilter() {
  const sel = document.getElementById('drug-filter-type');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">전체 분류</option>' + collectDrugTypes().map(t =>
    `<option value="${t}"${t===cur?' selected':''}>${t}</option>`
  ).join('');
}

function openDrugModal(id) {
  editingId.drug = id || null;
  const drug = id ? load('drugs').find(d => d.id === id) : null;
  document.getElementById('modal-drug-title').textContent = id ? '약품 편집' : '약품 등록';
  ['name','ingredient','maker','dose','withdrawal','indication','notes'].forEach(k => {
    const el = document.getElementById('d-'+k);
    if(el) el.value = drug ? (drug[k]||'') : '';
  });
  populateDrugTypeSelect(drug ? (drug.type || '항생제') : '항생제');
  document.getElementById('d-dose-basis').value = '';
  document.getElementById('d-dose-amount').value = '';
  document.getElementById('d-dose').dataset.autoValue = ''; // 선택기가 마지막으로 채운 값(수동 입력과 구분용)
  document.getElementById('d-name-search-results').innerHTML = '';
  openModal('modal-drug');
}
// 표준 용법/용량 선택 시 "표준 용량/방법" 입력칸을 채워준다(직접 수정 가능한 보조 선택기).
// 사용자가 이미 직접 값을 입력/수정했다면(선택기가 채운 값과 다르면) 덮어쓰지 않는다.
function applyDoseSelects() {
  const doseEl = document.getElementById('d-dose');
  const basis = document.getElementById('d-dose-basis').value;
  const amount = document.getElementById('d-dose-amount').value;
  if (!basis && !amount) return;
  if (doseEl.value !== '' && doseEl.value !== doseEl.dataset.autoValue) return;
  // '기타'는 값이 아니라 "직접 입력하겠다"는 뜻이므로 기준만 채우고 커서를 넘겨준다.
  if (amount === '기타') {
    doseEl.value = basis;
    doseEl.dataset.autoValue = basis;
    doseEl.focus();
    return;
  }
  const combined = [basis, amount].filter(Boolean).join(' ');
  doseEl.value = combined;
  doseEl.dataset.autoValue = combined;
}
async function saveDrug() {
  const name = document.getElementById('d-name').value.trim();
  if (!name) { alert('약품명은 필수입니다.'); return; }
  const typeSel = document.getElementById('d-type').value;
  const type = typeSel === '__custom__' ? document.getElementById('d-type-custom-input').value.trim() : typeSel;
  if (!type) { alert('분류를 선택하거나 직접 입력해주세요.'); return; }
  const data = {
    name,
    type,
    ingredient: document.getElementById('d-ingredient').value.trim(),
    maker: document.getElementById('d-maker').value.trim(),
    dose: document.getElementById('d-dose').value.trim(),
    withdrawal: document.getElementById('d-withdrawal').value.trim(),
    indication: document.getElementById('d-indication').value.trim(),
    notes: document.getElementById('d-notes').value.trim(),
  };
  try {
    if (editingId.drug) await updateRow('drugs', editingId.drug, data);
    else await insertRow('drugs', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  closeModal('modal-drug');
  renderDrugs();
}
async function deleteDrug(id) {
  if (!confirm('삭제하시겠습니까?')) return;
  try { await deleteRow('drugs', id); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  renderDrugs();
}
// 약품 목록 정렬(사용자 요청): 약품명·분류·성분명·휴약기간 열 제목을 누르면 그 기준으로 정렬하고,
// 같은 제목을 한 번 더 누르면 오름차순↔내림차순이 바뀐다. 값이 비어 있는 약품은 방향과 상관없이 맨 아래에 둔다.
// 정렬 상태는 이 화면을 쓰는 동안만 기억한다(새로고침하면 등록 순서로 돌아간다).
const drugSort = { key: null, dir: 1 };
const DRUG_SORT_KEYS = ['name', 'type', 'ingredient', 'withdrawal'];
function sortDrugsBy(key) {
  if (drugSort.key === key) drugSort.dir = -drugSort.dir;
  else { drugSort.key = key; drugSort.dir = 1; }
  renderDrugs();
}
// 휴약기간은 「3일」「16일」처럼 적혀 있어 글자 순서로 하면 16일이 2일보다 앞에 온다 — 숫자로 바꿔 비교한다.
function drugSortValue(d, key) {
  if (key === 'withdrawal') {
    const m = String(d.withdrawal || '').match(/\d+(\.\d+)?/);
    return m ? Number(m[0]) : null;
  }
  const v = String(d[key] || '').trim();
  return v || null;
}
function compareDrugs(a, b) {
  const { key, dir } = drugSort;
  const va = drugSortValue(a, key), vb = drugSortValue(b, key);
  if (va == null && vb == null) return String(a.name || '').localeCompare(String(b.name || ''), 'ko', { numeric: true });
  if (va == null) return 1;
  if (vb == null) return -1;
  const c = typeof va === 'number' && typeof vb === 'number'
    ? va - vb
    : String(va).localeCompare(String(vb), 'ko', { numeric: true });
  return c * dir || String(a.name || '').localeCompare(String(b.name || ''), 'ko', { numeric: true });
}
function updateDrugSortHeaders() {
  DRUG_SORT_KEYS.forEach(k => {
    const th = document.getElementById(`drug-th-${k}`);
    if (!th) return;
    const active = drugSort.key === k;
    th.classList.toggle('active', active);
    const ind = th.querySelector('.sort-ind');
    if (ind) ind.textContent = active ? (drugSort.dir === 1 ? '▲' : '▼') : '⇅';
    th.title = active ? `${drugSort.dir === 1 ? '오름차순' : '내림차순'} 정렬 중 — 누르면 방향이 바뀝니다` : '눌러서 정렬';
  });
}

function renderDrugs() {
  populateDrugTypeFilter();
  const q = document.getElementById('drug-search')?.value||'';
  const ft = document.getElementById('drug-filter-type')?.value||'';
  let drugs = load('drugs').filter(d =>
    searchMatchAny([d.name, d.ingredient], q) &&
    (!ft || d.type === ft)
  );
  if (drugSort.key) drugs = drugs.slice().sort(compareDrugs);
  updateDrugSortHeaders();
  const tbody = document.getElementById('drug-tbody');
  const empty = document.getElementById('drug-empty');
  const typeColors = { '항생제':'badge-blue', '콕시듐제':'badge-green', '영양제':'badge-amber', '소독제':'badge-teal', '성장촉진제':'badge-purple', '대사촉진제':'badge-red', '기타':'badge-red' };
  if (!drugs.length) { tbody.innerHTML=''; empty.style.display=''; return; }
  empty.style.display='none';
  // 행 어디를 눌러도 편집 창이 바로 열린다(사용자 요청). 삭제 버튼은 행 클릭으로 번지지 않게 막는다.
  tbody.innerHTML = drugs.map(d => `
    <tr class="row-click" onclick="openDrugModal('${d.id}')" title="눌러서 편집">
      <td><strong>${d.name}</strong></td>
      <td><span class="badge ${typeColors[d.type]||'badge-blue'}">${d.type}</span></td>
      <td style="color:var(--text-secondary)">${d.ingredient||'-'}</td>
      <td>${d.dose||'-'}</td>
      <td>${d.withdrawal ? '<span class="badge badge-red">'+d.withdrawal+'</span>' : '-'}</td>
      <td>${d.indication||'-'}</td>
      <td style="color:var(--text-secondary)">${d.notes||'-'}</td>
      <td><div class="flex-gap">
        <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openDrugModal('${d.id}')">편집</button>
        <button class="btn btn-danger btn-sm" onclick="event.stopPropagation();deleteDrug('${d.id}')">삭제</button>
      </div></td>
    </tr>`).join('');
}

// ─── 백신 관리 ────────────────────────────────────────────────────────────
function openVaccineModal(id) {
  editingId.vaccine = id || null;
  const v = id ? load('vaccines').find(x => x.id === id) : null;
  document.getElementById('modal-vacc-title').textContent = id ? '백신 편집' : '백신 등록';
  // 스키마를 실행하기 전 데이터에는 species가 없다. 그때는 '공통'으로 봐서 어디서든 보이게 한다.
  ensureSelectOption(document.getElementById('v-species'), v ? (v.species||'') : '');
  ['name','disease','method','age','dilution','maker','ingredient','species','notes'].forEach(k => {
    const el = document.getElementById('v-'+k);
    if(el) el.value = v ? (v[k]||'') : '';
  });
  if(v) document.getElementById('v-method').value = v.method||'음수백신';
  document.getElementById('v-species').value = v ? (v.species||'공통') : '공통';
  document.getElementById('v-name-search-results').innerHTML = '';
  openModal('modal-vaccine');
}
async function saveVaccine() {
  const name = document.getElementById('v-name').value.trim();
  if (!name) { alert('백신명은 필수입니다.'); return; }
  const data = {
    name,
    disease: document.getElementById('v-disease').value.trim(),
    method: document.getElementById('v-method').value,
    age: document.getElementById('v-age').value.trim(),
    dilution: document.getElementById('v-dilution').value.trim(),
    maker: document.getElementById('v-maker').value.trim(),
    ingredient: document.getElementById('v-ingredient').value.trim(),
    species: document.getElementById('v-species').value || '공통',
    notes: document.getElementById('v-notes').value.trim(),
  };
  try {
    if (editingId.vaccine) await updateRow('vaccines', editingId.vaccine, data);
    else await insertRow('vaccines', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  closeModal('modal-vaccine');
  renderVaccines();
}
async function deleteVaccine(id) {
  if (!confirm('삭제하시겠습니까?')) return;
  try { await deleteRow('vaccines', id); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  renderVaccines();
}
function renderVaccines() {
  const q = document.getElementById('vacc-search')?.value||'';
  const fs = document.getElementById('vacc-filter-species')?.value||'';
  let vaccines = load('vaccines').filter(v =>
    searchMatchAny([v.name, v.disease], q) &&
    (!fs || (v.species||'공통') === fs)
  );
  const tbody = document.getElementById('vacc-tbody');
  const empty = document.getElementById('vacc-empty');
  const methodColors = { '음수백신':'badge-blue', '분무백신':'badge-green', '점안':'badge-amber', '근육주사':'badge-red', '기타':'badge-purple' };
  const speciesColors = { '육계':'badge-blue', '산란계':'badge-red', '공통':'badge-purple' };
  if (!vaccines.length) { tbody.innerHTML=''; empty.style.display=''; return; }
  empty.style.display='none';
  // 행 어디를 눌러도 편집 창이 바로 열린다(약품 등록과 같은 방식). 삭제 버튼은 행 클릭으로 번지지 않게 막는다.
  tbody.innerHTML = vaccines.map(v => `
    <tr class="row-click" onclick="openVaccineModal('${v.id}')" title="눌러서 편집">
      <td><strong>${v.name}</strong></td>
      <td><span class="badge ${speciesColors[v.species||'공통']||'badge-purple'}">${v.species||'공통'}</span></td>
      <td>${v.maker||'-'}</td>
      <td style="color:var(--text-secondary)">${v.ingredient||'-'}</td>
      <td>${v.disease||'-'}</td>
      <td><span class="badge ${methodColors[v.method]||'badge-blue'}">${v.method}</span></td>
      <td>${v.age||'-'}</td>
      <td>${v.dilution||'-'}</td>
      <td style="color:var(--text-secondary)">${v.notes||'-'}</td>
      <td><div class="flex-gap">
        <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openVaccineModal('${v.id}')">편집</button>
        <button class="btn btn-danger btn-sm" onclick="event.stopPropagation();deleteVaccine('${v.id}')">삭제</button>
      </div></td>
    </tr>`).join('');
}

// ─── 사료첨가제 관리 ──────────────────────────────────────────────────────
function openFeedModal(id) {
  editingId.feed = id || null;
  const f = id ? load('feeds').find(x => x.id === id) : null;
  document.getElementById('modal-feed-title').textContent = id ? '사료첨가제 편집' : '사료첨가제 등록';
  // 표준 첨가량은 "사료 1톤당 N kg" 선택지로 고정돼 있다. 예전에 자유 입력으로
  // 저장된 값(예: '사료톤당 2kg')은 목록에 없으므로 임시 option으로 살려둔다.
  ensureSelectOption(document.getElementById('fd-dose'), f ? (f.dose||'') : '');
  ensureSelectOption(document.getElementById('fd-type'), f ? (f.type||'') : '');
  ['name','type','ingredient','maker','dose','period','effect','notes'].forEach(k => {
    const el = document.getElementById('fd-'+k);
    if(el) el.value = f ? (f[k]||'') : '';
  });
  if(f) document.getElementById('fd-type').value = f.type||'영양제·비타민';
  document.getElementById('fd-name-search-results').innerHTML = '';
  openModal('modal-feed');
}
async function saveFeed() {
  const name = document.getElementById('fd-name').value.trim();
  if (!name) { alert('제품명은 필수입니다.'); return; }
  const data = {
    name,
    type: document.getElementById('fd-type').value,
    ingredient: document.getElementById('fd-ingredient').value.trim(),
    maker: document.getElementById('fd-maker').value.trim(),
    dose: document.getElementById('fd-dose').value.trim(),
    period: document.getElementById('fd-period').value.trim(),
    effect: document.getElementById('fd-effect').value.trim(),
    notes: document.getElementById('fd-notes').value.trim(),
  };
  try {
    if (editingId.feed) await updateRow('feeds', editingId.feed, data);
    else await insertRow('feeds', data);
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  closeModal('modal-feed');
  renderFeeds();
}
async function deleteFeed(id) {
  if (!confirm('삭제하시겠습니까?')) return;
  try { await deleteRow('feeds', id); } catch (e) { alert('삭제 실패: ' + e.message); return; }
  renderFeeds();
}
function renderFeeds() {
  const q = document.getElementById('feed-search')?.value||'';
  const ft = document.getElementById('feed-filter-type')?.value||'';
  let feeds = load('feeds').filter(f =>
    searchMatchAny([f.name, f.ingredient], q) &&
    (!ft || f.type === ft)
  );
  const tbody = document.getElementById('feed-tbody');
  const empty = document.getElementById('feed-empty');
  const typeColors = {'영양제·비타민':'badge-amber','성장촉진제':'badge-purple','항곰팡이제':'badge-red','소화효소제':'badge-green','유산균·프로바이오틱':'badge-teal','면역증강제':'badge-blue','콕시듐예방':'badge-green','기타':'badge-blue'};
  if (!feeds.length) { tbody.innerHTML=''; empty.style.display=''; return; }
  empty.style.display='none';
  // 행 어디를 눌러도 편집 창이 바로 열린다(약품 등록과 같은 방식). 삭제 버튼은 행 클릭으로 번지지 않게 막는다.
  tbody.innerHTML = feeds.map(f => `
    <tr class="row-click" onclick="openFeedModal('${f.id}')" title="눌러서 편집">
      <td><strong>${f.name}</strong></td>
      <td><span class="badge ${typeColors[f.type]||'badge-blue'}">${f.type}</span></td>
      <td style="color:var(--text-secondary)">${f.ingredient||'-'}</td>
      <td><strong>${f.dose||'-'}</strong></td>
      <td style="color:var(--text-secondary)">${f.period||'-'}</td>
      <td style="color:var(--text-secondary)">${f.maker||'-'}</td>
      <td style="color:var(--text-secondary)">${f.notes||'-'}</td>
      <td><div class="flex-gap">
        <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openFeedModal('${f.id}')">편집</button>
        <button class="btn btn-danger btn-sm" onclick="event.stopPropagation();deleteFeed('${f.id}')">삭제</button>
      </div></td>
    </tr>`).join('');
}
