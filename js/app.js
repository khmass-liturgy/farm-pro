// ─── 네비게이션 / 부팅 ──────────────────────────────────────────────────────
const PAGE_TITLES = {
  home: '일령 · 출하전검사',
  dashboard: '대시보드',
  'pb-polcon': '가금컨설팅',
  preshipment: '출하전검사',
  movepermit: '이동승인서 발급',
  henshipment: '산란성계 출하대장',
  necropsy: '부검소견서(검안서)',
  placement: '입식신고',
  'vet-entries': '입력대장',
  'vet-workreport': '근무상황보고서',
  'vet-invoice': '여비청구서/활동수당 청구서',
  'vet-patrol': '예찰내역',
  'vet-diary': '예찰일지',
  'vet-trip': '출장일지',
  'vet-daily': '일자별 근무내용',
  'vet-photos': '사진자료실',
  clinical: '계군 임상평가',
  rodent: '구서작업 컨설팅 평가',
  farms: '농장 등록/관리',
  programs: '투약 프로그램',
  batches: '입추(사육배치) 관리',
  'batch-detail': '입추 상세',
  medconsult: '투약상담 및 처방',
  prescriptions: '처방전 발급',
  schedule: '투약 일정',
  reports: '통계/리포트',
  drugsearch: '동물약품 검색',
  drugs: '약품 등록',
  drugstatements: '약품 거래명세표',
  'rx-products': '처방전용 제품',
  vaccines: '백신 관리',
  feeds: '사료첨가제 관리',
  backup: '백업 / 복원',
};
const START_PAGE_BTN = `<button class="btn btn-outline" onclick="openStartPageModal()" title="앱을 켤 때 처음 보여줄 화면">⚙️ 시작 화면</button>`;
const PAGE_ACTIONS = {
  home: START_PAGE_BTN + `<button class="btn btn-primary" onclick="openPreShipmentModal()">+ 출하전검사 작성</button>`,
  dashboard: START_PAGE_BTN,
  farms: `<button class="btn btn-outline" onclick="exportFarmsExcel()">📤 엑셀로 내보내기</button><button class="btn btn-primary" onclick="openFarmModal()">+ 농장 추가</button>`,
  programs: `<button class="btn btn-primary" onclick="openProgramModal()">+ 프로그램 추가</button>`,
  batches: `<button class="btn btn-primary" onclick="openBatchModal()">+ 입추 등록</button>`,
  clinical: `<button class="btn btn-primary" onclick="openClinicalModal()">+ 계군 임상평가 입력</button>`,
  rodent: `<button class="btn btn-primary" onclick="openRodentModal()">+ 구서 평가 입력</button>`,
  medconsult: `<button class="btn btn-primary" onclick="openConsultLogModal()">+ 진료기록 추가</button>`,
  prescriptions: `<button class="btn btn-primary" onclick="openRxPrescriptionModal()">+ 처방전 발급</button>`,
  preshipment: `<button class="btn btn-primary" onclick="openPreShipmentModal()">+ 출하전검사 작성</button>`,
  movepermit: `<button class="btn btn-primary" onclick="openMovePermitModal()">+ 이동승인서 발급</button>`,
  henshipment: `<button class="btn btn-primary" onclick="openHenShipmentModal()">+ 출하대장 작성</button>`,
  necropsy: `<button class="btn btn-primary" onclick="openNecropsyModal()">+ 부검소견서 작성</button>`,
  placement: `<button class="btn btn-primary" onclick="openPlacementReportModal()">+ 입식신고 작성</button>`,
  'vet-invoice': `<button class="btn btn-outline" onclick="openVetOfficeInfoModal()">⚙️ 사무실 정보</button>`,
  'vet-photos': `<button class="btn btn-primary" onclick="openVetPhotoUpload()">📷 사진 올리기</button>`,
  'vet-entries': `<button class="btn btn-outline" onclick="openVetOfficeInfoModal()">⚙️ 사무실 정보</button><button class="btn btn-primary" onclick="openVetEntryModal()">+ 방문 기록 추가</button>`,
  drugs: `<button class="btn btn-primary" onclick="openDrugModal()">+ 약품 추가</button>`,
  drugstatements: `<button class="btn btn-outline" onclick="openDrugStatementModalBlank()">+ 직접 입력</button><button class="btn btn-primary" onclick="dstPickFiles()">📷 명세표 스캔</button>`,
  'rx-products': `<button class="btn btn-primary" onclick="openRxProductModal()">+ 제품 추가</button>`,
  vaccines: `<button class="btn btn-primary" onclick="openVaccineModal()">+ 백신 추가</button>`,
  feeds: `<button class="btn btn-primary" onclick="openFeedModal()">+ 사료첨가제 추가</button>`,
};

let currentPage = 'dashboard';

// ─── 시작 화면 ──────────────────────────────────────────────────────────────
// 앱을 켤 때 처음 여는 화면. 기기(브라우저)마다 localStorage에 둔다 — 폰은 일령·출하전검사, PC는 대시보드처럼
// 따로 고를 수 있게. 값: 'home' | 'dashboard' | 'last'(마지막에 보던 화면) | 메뉴 이름(PAGE_TITLES의 키).
// 처음(설정 안 함)은 'home'.
const START_PAGE_KEY = 'start_page';
const LAST_PAGE_KEY = 'last_page';
// 시작 화면으로 고를 수 없는 화면: 다른 화면에서 대상을 골라 들어오는 상세 화면.
const START_PAGE_EXCLUDE = new Set(['batch-detail']);
function startPageValid(name) { return !!name && !START_PAGE_EXCLUDE.has(name) && (PAGE_TITLES[name] || pbpmCategoryOf(name)) && !!document.getElementById(PB_TABS[name] ? 'page-pb' : pbpmCategoryOf(name) ? 'page-pbpm' : 'page-' + name); }
function getStartPageSetting() { try { return localStorage.getItem(START_PAGE_KEY) || 'home'; } catch (_) { return 'home'; } }
function resolveStartPage() {
  let v = getStartPageSetting();
  if (v === 'last') { try { v = localStorage.getItem(LAST_PAGE_KEY) || 'home'; } catch (_) { v = 'home'; } }
  return startPageValid(v) ? v : 'home';
}
function openStartPageModal() {
  const v = getStartPageSetting();
  const other = document.getElementById('start-page-other');
  other.innerHTML = Object.entries(PAGE_TITLES)
    .filter(([k]) => !['home', 'dashboard'].includes(k) && startPageValid(k))
    .map(([k, t]) => `<option value="${k}">${t}</option>`).join('');
  const kind = ['home', 'dashboard', 'last'].includes(v) ? v : 'other';
  if (kind === 'other') other.value = v;
  document.querySelectorAll('input[name="start-page"]').forEach(r => { r.checked = r.value === kind; });
  openModal('modal-start-page');
}
function saveStartPage() {
  const kind = document.querySelector('input[name="start-page"]:checked')?.value || 'home';
  const v = kind === 'other' ? document.getElementById('start-page-other').value : kind;
  try { localStorage.setItem(START_PAGE_KEY, v); } catch (_) { alert('이 브라우저에는 설정을 저장할 수 없습니다(사생활 보호 모드 등).'); return; }
  closeModal('modal-start-page');
  const label = v === 'last' ? '마지막에 보던 화면' : (PAGE_TITLES[v] || v);
  alert(`다음부터 앱을 켜면 「${label}」 화면이 먼저 나옵니다.`);
}

// 출하전검사 목록 묶음(#ps-panel)을 지금 여는 화면 쪽으로 옮긴다(시작 화면 ↔ 출하전검사 화면이 같은 목록을 쓴다).
function placePsPanel(name) {
  const panel = document.getElementById('ps-panel');
  const slot = document.getElementById(name === 'home' ? 'home-ps-slot' : 'page-preshipment');
  if (panel && slot && panel.parentElement !== slot) slot.prepend(panel);
}

// ─── 사이드바 접기/펼치기 ────────────────────────────────────────────────
// 가금컨설팅·데이터·시스템은 매일 들어가는 곳이 아니라 기본으로 접어둔다.
// 펼침 상태는 브라우저에 남겨 다음 방문에도 그대로 유지한다.
// pbpm = 가금컨설팅 안의 「💼 유료서비스」 분류 묶음(그 안에서 한 번 더 접힌다).
const COLLAPSIBLE_SECTIONS = ['consult', 'pbpm', 'vet', 'vetreport', 'farm', 'data', 'system'];
// 공수의 업무·농장 관리는 매일 쓰는 묶음이라 처음엔 펼쳐 두고, 사용자가 접은 것만 따로 기억한다
// (예전부터 저장된 "펼친 묶음" 목록에는 이 둘이 없으므로 같은 목록을 쓰면 다들 접힌 채로 보이게 된다).
const DEFAULT_OPEN_SECTIONS = ['vet', 'farm'];
const SIDEBAR_CLOSED_KEY = 'sidebar_closed_sections';
const SIDEBAR_STATE_KEY = 'sidebar_open_sections';

function loadOpenSections() {
  try {
    const s = localStorage.getItem(SIDEBAR_STATE_KEY);
    if (s) return new Set(JSON.parse(s));
  } catch (e) { /* 저장값이 깨졌으면 기본값(전부 접힘)으로 */ }
  return new Set();
}

function setSidebarSection(key, open) {
  const items = document.getElementById('sidebar-items-' + key);
  const chevron = document.getElementById('sidebar-chevron-' + key);
  if (!items) return;
  items.classList.toggle('open', open);
  chevron?.closest('button')?.setAttribute('aria-expanded', String(open));
}

function loadClosedSections() {
  try { const s = localStorage.getItem(SIDEBAR_CLOSED_KEY); if (s) return new Set(JSON.parse(s)); } catch (e) { /* 기본값 */ }
  return new Set();
}

function toggleSidebarSection(key) {
  const items = document.getElementById('sidebar-items-' + key);
  if (!items) return;
  const open = !items.classList.contains('open');
  setSidebarSection(key, open);
  const defaultOpen = DEFAULT_OPEN_SECTIONS.includes(key);
  const set = defaultOpen ? loadClosedSections() : loadOpenSections();
  (open !== defaultOpen) ? set.add(key) : set.delete(key);
  try { localStorage.setItem(defaultOpen ? SIDEBAR_CLOSED_KEY : SIDEBAR_STATE_KEY, JSON.stringify([...set])); } catch (e) { /* 저장 실패해도 동작엔 지장 없음 */ }
}

function initSidebarSections() {
  const open = loadOpenSections(), closed = loadClosedSections();
  COLLAPSIBLE_SECTIONS.forEach(k => setSidebarSection(k, DEFAULT_OPEN_SECTIONS.includes(k) ? !closed.has(k) : open.has(k)));
}

// 접힌 묶음 안의 메뉴로 이동하면 그 묶음을 펼쳐 어디에 있는지 보이게 한다.
// (저장된 펼침 상태는 건드리지 않는다 — 사용자가 직접 접어둔 선택을 덮지 않기 위해.)
function revealSectionOfActiveItem(activeItem) {
  // 유료서비스처럼 접히는 묶음 안에 또 접히는 묶음이 있으므로 바깥쪽까지 모두 펼친다.
  let items = activeItem?.closest('.sidebar-section-items');
  while (items) {
    if (!items.classList.contains('open')) setSidebarSection(items.id.replace('sidebar-items-', ''), true);
    items = items.parentElement?.closest('.sidebar-section-items');
  }
}

// 좁은 화면에서는 메뉴 항목을 누르면 본문이 전체 화면을 덮는다(모바일 레이아웃,
// css/styles.css 참고). closeMobileNav()의 ✕ 버튼으로 다시 메뉴로 돌아간다.
function closeMobileNav() {
  document.body.classList.remove('mobile-nav-open');
}

function showPage(name) {
  currentPage = name;
  if (startPageValid(name)) { try { localStorage.setItem(LAST_PAGE_KEY, name); } catch (_) { /* 저장 못 해도 동작엔 지장 없음 */ } }
  if (name === 'home' || name === 'preshipment') placePsPanel(name);
  document.body.classList.add('mobile-nav-open');
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.sidebar-item').forEach(i => i.classList.remove('active'));
  // pb 메뉴는 page-pb(iframe)를 쓴다.
  // pbpm-*(가금컨설팅 › 유료서비스 분류)는 한 화면(page-pbpm)을 분류만 바꿔 같이 쓴다(js/pbPremium.js).
  const pbpmCat = pbpmCategoryOf(name);
  document.getElementById(PB_TABS[name] ? 'page-pb' : pbpmCat ? 'page-pbpm' : 'page-' + name).classList.add('active');
  document.querySelectorAll('.sidebar-item').forEach(i => {
    if (i.getAttribute('onclick') && i.getAttribute('onclick').includes("'" + name + "'")) {
      i.classList.add('active');
      revealSectionOfActiveItem(i);
    }
  });
  document.getElementById('topbar-title').textContent = PAGE_TITLES[name] || (pbpmCat ? '유료서비스 · ' + pbpmCat.name : name);
  document.getElementById('topbar-actions').innerHTML = PAGE_ACTIONS[name] || '';
  if (name === 'dashboard') renderDashboard();
  if (name === 'home') { renderFarmDayAgeCard('home-farm-age'); populatePsFarmFilter(); renderPreShipments(); }
  if (name === 'farms') renderFarms();
  if (name === 'programs') { populateFarmFilter(); renderPrograms(); }
  if (name === 'batches') renderBatches();
  if (name === 'batch-detail') renderBatchDetail();
  if (name === 'clinical') { populateClinicalFarmFilter(); renderClinicalAssessments(); }
  if (name === 'rodent') { populateRodentFarmFilter(); renderRodentAssessments(); }
  if (name === 'medconsult') populateConsultFilters();
  if (name === 'prescriptions') { populateRxFarmFilter(); renderPrescriptions(); }
  if (name === 'preshipment') { populatePsFarmFilter(); renderPreShipments(); }
  if (name === 'movepermit') { populateMpFarmFilter(); renderMovePermits(); }
  if (name === 'henshipment') { populateHsFarmFilter(); renderHenShipments(); }
  if (name === 'necropsy') { populateNcFarmFilter(); renderNecropsyReports(); }
  if (name === 'placement') { populatePrFarmFilter(); renderPlacementReports(); }
  if (name === 'vet-entries') renderVetEntries();
  if (name === 'vet-workreport') renderVetWorkReportSummary();
  if (name === 'vet-invoice') renderVetInvoiceSummary();
  if (name === 'vet-patrol') renderVetPatrolSummary();
  if (name === 'vet-diary') renderVetDiaryList();
  if (name === 'vet-trip') renderVetTripSummary();
  if (name === 'vet-daily') renderVetDaily();
  if (name === 'vet-photos') showVetPhotosPage();
  if (name === 'schedule') populateScheduleSelects();
  if (name === 'reports') renderReports();
  if (name === 'drugs') renderDrugs();
  if (name === 'drugstatements') showDrugStatementsPage();
  if (name === 'rx-products') renderRxProducts();
  if (name === 'vaccines') renderVaccines();
  if (name === 'feeds') renderFeeds();
  if (name === 'drugsearch') renderDsearch();
  if (PB_TABS[name]) showPbTab(PB_TABS[name]);
  if (pbpmCat) renderPbPremiumPage(name);
}

// ─── 농장동물 컨설팅 = polcon.cc 임베드 ─────────────────────────────────────
// 날씨·환기가이드·육계/산란계 컨설팅·양계질병·AI 발생예측통계는 polcon.cc(pb 저장소의 배포본)가
// 자기 탭으로 갖고 있다. 메뉴를 다섯으로 쪼개지 않고 사이드바 항목 하나로 사이트를 통째로 띄우며,
// 사이트 안의 탭 이동은 polcon.cc 화면에서 한다. 내용을 복사해 오지 않으므로 그쪽이 바뀌면
// 여기에도 바로 반영된다. 처음 들어갈 때만 불러온다(앱을 켤 때마다 미리 받지 않도록).
const PB_BASE_URL = 'https://polcon.cc/';
const PB_TABS = { 'pb-polcon': true };

function showPbTab() {
  const frame = document.getElementById('pb-frame');
  // polcon.cc는 10분간 브라우저에 보관돼 사이트가 바뀌어도 낡은 화면이 남는다 → 5분 단위 값을 붙여 새로 받는다.
  if (frame && !frame.getAttribute('src')) frame.src = PB_BASE_URL + '?_=' + Math.floor(Date.now() / 300000);
}

// 사이드바 "바로가기" — 이 앱과 별개로 배포된 대한가축약품 사이트로 나간다.
// showPage()를 거치지 않으므로 현재 화면·입력 중이던 내용이 그대로 남는다.
function openDaehanSite() {
  window.open('https://khmass-liturgy.github.io/daehan/', '_blank', 'noopener');
}

// ─── 모달 ───────────────────────────────────────────────────────────────────
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

// 선택지 목록을 바꾼 뒤에도 예전에 저장된 값이 사라지지 않게 한다.
// select에 없는 값을 .value로 넣으면 선택이 해제(selectedIndex = -1)되고, 그 상태로
// 저장하면 빈 문자열이 써져 기존 데이터가 조용히 지워진다. 그래서 편집 모달을 열 때
// 저장된 값이 목록에 없으면 "(기존 값)" 표시를 달아 임시 option으로 끼워 넣는다.
// 농장 선택 드롭다운은 농장주 이름순으로 정렬한다.
// STORE는 created_at 순이라 등록한 순서대로 나와서 농장이 늘어나면 찾기 어렵다.
// 한글 정렬을 DB collation에 맡기지 않고 localeCompare('ko')로 맞추며,
// 농장주가 같으면 농장명으로 한 번 더 정렬한다.
// 정렬본을 새 배열로 만드는 것이 중요하다 — STORE.farms를 제자리에서 뒤집으면
// 농장 관리 목록 등 다른 화면의 순서까지 딸려 바뀐다.
function farmsByOwner() {
  return [...load('farms')].sort((a, b) =>
    (a.owner || '').localeCompare(b.owner || '', 'ko') ||
    (a.name || '').localeCompare(b.name || '', 'ko')
  );
}

// 모달은 한 번 만들어진 DOM을 계속 재사용하므로, 먼저 지난번에 끼워 넣은 option을
// 걷어내야 다른 레코드를 열 때마다 찌꺼기가 쌓이지 않는다.
function ensureSelectOption(el, value) {
  if (!el) return;
  [...el.options].forEach(o => { if (o.dataset.legacyOption) o.remove(); });
  if (!value) return;
  if ([...el.options].some(o => o.value === value)) return;
  const opt = document.createElement('option');
  opt.value = value;
  opt.textContent = value + ' (기존 값)';
  opt.dataset.legacyOption = '1';
  el.appendChild(opt);
}

// ─── 새로고침 (동시 편집 대비 수동 재조회) ─────────────────────────────────
async function manualRefresh() {
  try { await refreshAllStores(); } catch (e) { alert('새로고침 실패: ' + e.message); return; }
  showPage(currentPage);
}

// 데이터는 앱을 열 때 한 번 읽어 둔다. 그래서 휴대폰에서 저장한 것을 미리 열어 둔 PC 화면에서는(또는 그 반대)
// 「🔄 새로고침」을 누르기 전까지 볼 수 없었다. 다른 앱·탭에 다녀와 이 화면으로 돌아오면(30초 이상 떠나 있었을 때)
// 조용히 다시 읽고, 바뀐 것이 있을 때만 지금 화면을 다시 그린다. 입력창이 열려 있으면 입력 중인 내용을 건드리지 않게 건너뛴다.
let autoRefreshHiddenAt = 0, autoRefreshBusy = false;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') { autoRefreshHiddenAt = Date.now(); return; }
  if (!autoRefreshHiddenAt || Date.now() - autoRefreshHiddenAt < 30000 || autoRefreshBusy) return;
  autoRefreshHiddenAt = 0;
  if (typeof currentPage === 'undefined' || document.querySelector('[id^="modal-"].open')) return;
  autoRefreshBusy = true;
  try {
    const before = JSON.stringify(STORE);
    await refreshAllStores();
    if (JSON.stringify(STORE) !== before && !document.querySelector('[id^="modal-"].open')) showPage(currentPage);
  } catch (e) {
    console.warn('[farm-pro] 자동 새로고침 실패(「🔄 새로고침」으로 다시 시도할 수 있습니다):', e);
  } finally { autoRefreshBusy = false; }
});

// ─── 농장 선택칸 검색 (모든 메뉴 공통) ─────────────────────────────────────
// 농장이 많아지면 드롭다운만으로는 스크롤이 불편해서, 농장 선택칸마다 앞에 검색칸을 붙인다. 드롭다운은 그대로 쓸 수
// 있고, 검색칸에 농장명·농장주를 치면(띄어쓰기 무시, 초성 "ㄷㅎㄴㅈ"·섞어 쓴 "대ㅎ"도 됨) 드롭다운 목록이 그에 맞는 농장만으로 줄어든다.
// 맞는 농장이 하나뿐이면 바로 선택되고, Enter를 누르면 맨 위 농장이 선택된다(둘 다 원래 onchange가 그대로 실행됨).
// 선택칸의 목록은 각 화면 코드가 열 때마다 새로 채우므로, 새로 채워지면(MutationObserver) 그 목록을 원본으로 다시 잡고
// 검색칸을 비운다. 지금 선택된 농장은 검색어와 안 맞아도 목록에 남겨, 거르는 동안 선택이 몰래 풀리지 않게 한다.
const FARM_SEARCH_SELECT_IDS = [
  // 입력·편집 모달
  'ml-farm-sel', 'p-farm', 'b-farm', 'rx-farm', 'ca-farm', 'rc-farm', 'ps-farm', 'mp-farm', 'mpbulk-farm', 'hs-farm', 'nc-farm', 'vetentry-farm', 'dst-farm', 'pr-farm', 'vph-up-farm', 'vph-edit-farm',
  // 목록 필터
  'mc-farm-filter', 'prog-filter-farm', 'rx-filter-farm', 'ca-filter-farm', 'rc-filter-farm', 'ps-filter-farm', 'mp-filter-farm',
  'hs-filter-farm', 'nc-filter-farm', 'sched-farm-select', 'pr-filter-farm', 'vph-filter-farm',
];
const HANGUL_CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const HANGUL_JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
// 겹자음 → 두 자음. 한글 자판에서 자음만 이어 치면 ㄴ+ㅈ이 "ㄵ" 한 글자로 합쳐진다(ㄷㅎㄴㅈ로 "대한농장"을 찾으려 해도
// 실제로는 "ㄷㅎㄵ"가 들어온다). 그래서 검색어의 겹자음은 두 초성으로 풀어서 비교한다.
const HANGUL_PAIR = { 'ㄳ': 'ㄱㅅ', 'ㄵ': 'ㄴㅈ', 'ㄶ': 'ㄴㅎ', 'ㄺ': 'ㄹㄱ', 'ㄻ': 'ㄹㅁ', 'ㄼ': 'ㄹㅂ', 'ㄽ': 'ㄹㅅ', 'ㄾ': 'ㄹㅌ', 'ㄿ': 'ㄹㅍ', 'ㅀ': 'ㄹㅎ', 'ㅄ': 'ㅂㅅ' };
// 치는 중인 모음(ㅗ 다음 ㅏ → ㅘ): 마지막 글자가 "고"일 때 "과"에도 맞게.
const HANGUL_JUNG_NEXT = { 8: [9, 10, 11], 13: [14, 15, 16], 18: [19] };   // ㅗ→ㅘㅙㅚ, ㅜ→ㅝㅞㅟ, ㅡ→ㅢ
function hangulSplit(ch) {
  const c = ch.charCodeAt(0) - 0xAC00;
  return c >= 0 && c < 11172 ? { cho: Math.floor(c / 588), jung: Math.floor((c % 588) / 28), jong: c % 28 } : null;
}
function hangulChosung(t) {
  return [...t].map(ch => { const d = hangulSplit(ch); return d ? HANGUL_CHO[d.cho] : ch; }).join('');
}
// 검색어 글자 q가 대상 글자 t를 "치다 만 모양"인지 — 검색어의 마지막 글자에만 쓴다(입력할 때마다 목록이 바로 줄어들므로).
//   "대하" → "대한"(받침을 아직 안 침) · "고" → "과"(모음을 더 칠 참) · "달" → "닭"(겹받침의 앞쪽)
function hangulTypingPrefix(q, t) {
  const dq = hangulSplit(q), dt = hangulSplit(t);
  if (!dq || !dt || dq.cho !== dt.cho || dq.jong && dq.jung !== dt.jung) return false;
  if (dq.jung !== dt.jung) return (HANGUL_JUNG_NEXT[dq.jung] || []).includes(dt.jung);
  if (!dq.jong || dq.jong === dt.jong) return true;
  const tj = HANGUL_JONG[dt.jong];
  return !!(HANGUL_PAIR[tj] && HANGUL_PAIR[tj][0] === HANGUL_JONG[dq.jong]);
}
// 검색어 글자 q의 받침이 사실은 다음 글자의 초성인지 — 한글 자판은 "대" 다음 ㅎ을 받침으로 붙여 "댛"을 만든다.
//   "댛" → "대"+"한"의 초성 ㅎ · "솔" → "소"+"리"의 초성 ㄹ · "닭" → "달"+"기"의 초성 ㄱ(겹받침 ㄺ을 둘로)
function hangulJongSplits(q, t, next) {
  const dq = hangulSplit(q), dt = hangulSplit(t);
  if (!dq || !dt || !dq.jong || dq.cho !== dt.cho || dq.jung !== dt.jung || next === undefined) return false;
  const qj = HANGUL_JONG[dq.jong], nextCho = hangulChosung(next);
  if (!dt.jong) return nextCho === qj;
  return !!(HANGUL_PAIR[qj] && HANGUL_PAIR[qj][0] === HANGUL_JONG[dt.jong] && HANGUL_PAIR[qj][1] === nextCho);
}
// 농장 검색: 대소문자·띄어쓰기 무시. 한 글자씩 비교해서 검색어 글자가 자음(ㄱ~ㅎ)이면 대상 글자의 초성과,
// 아니면 글자 그대로 비교한다 — 그래서 "ㄷㅎㄴㅈ", "ㄷㅎㄵ", "대ㅎ", "댛", "대한ㄴㅈ", "한농" 모두 "대한농장"에 맞는다.
function farmSearchMatch(text, q) {
  const norm = v => String(v).toLowerCase().replace(/\s+/g, '');
  const t = norm(text);
  const k = norm(q).replace(/[ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ]/g, ch => HANGUL_PAIR[ch]);
  if (!k) return true;
  if (t.includes(k)) return true;
  const tc = [...t], kc = [...k];
  // 검색어 n번째 글자부터가 대상 j번째 글자부터에 맞는가(받침을 다음 글자 초성으로 볼 때는 대상 글자를 두 개 쓴다).
  const from = (n, j) => {
    if (n === kc.length) return true;
    const qc = kc[n], tch = tc[j];
    if (tch === undefined) return false;
    if (qc === tch && from(n + 1, j + 1)) return true;
    if (HANGUL_CHO.includes(qc)) return hangulChosung(tch) === qc && from(n + 1, j + 1);
    if (hangulJongSplits(qc, tch, tc[j + 1]) && from(n + 1, j + 2)) return true;
    return n === kc.length - 1 && hangulTypingPrefix(qc, tch);
  };
  for (let i = 0; i < tc.length; i++) if (from(0, i)) return true;
  return false;
}

// 목록 검색칸 공통 — 값들 중 하나라도 검색어에 맞으면 true(검색어가 비었으면 true). 규칙은 farmSearchMatch와 같다
// (대소문자·띄어쓰기 무시, 초성 ㄷㅎㄴㅈ·자판이 합친 ㄷㅎㄵ·글자와 섞은 대ㅎ도 됨). 각 화면의 renderXxx()가 쓴다.
function searchMatchAny(values, q) {
  if (!String(q || '').trim()) return true;
  return values.some(v => v != null && v !== '' && farmSearchMatch(String(v), q));
}

// 선택칸(select) 앞에 검색칸을 붙인다 — 농장 선택칸과 약품·백신·제품 선택칸이 같이 쓴다.
// 검색어에 맞는 항목만 남기고(farmSearchMatch: 초성 ㅇㄹㅍ·겹자음 ㄷㅎㄵ·섞어 쓴 대ㅎ 가능), 하나만 맞으면 바로 고르고,
// Enter를 누르면 맨 위 항목을 고른다(둘 다 원래 onchange가 그대로 실행됨). 약품·백신 목록처럼 종류별 묶음(optgroup)이
// 있으면 묶음을 유지한 채 맞는 항목이 있는 묶음만 보여준다. "선택..."(값 없음)과 "✏️ 직접 입력..."(__custom__)은
// 검색과 상관없이 늘 남긴다. option을 숨기는(hidden) 대신 실제로 빼고 넣는다 — iOS 사파리는 숨긴 option도 보여주기 때문.
// 선택칸의 목록은 각 화면 코드가 열 때마다 새로 채우므로, 새로 채워지면(MutationObserver) 그 목록을 원본으로 다시 잡고
// 검색칸을 비운다. 지금 선택된 항목은 검색어와 안 맞아도 목록에 남겨, 거르는 동안 선택이 몰래 풀리지 않게 한다.
function attachSelectSearch(sel, { placeholder = '🔍 검색', label = '검색', emptyTitle = '맞는 항목이 없습니다', compact = false } = {}) {
  if (!sel || sel.dataset.farmSearch) return;
  sel.dataset.farmSearch = '1';
  const wrap = document.createElement('div');
  wrap.className = 'farm-search-wrap' + (compact ? ' compact' : '');
  // 선택칸에 직접 준 flex는 감싸는 칸으로 옮기고, 선택칸 자체 너비는 .farm-search-wrap CSS가 정한다.
  if (sel.style.flex) { wrap.style.flex = sel.style.flex; sel.style.flex = ''; }
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'farm-search';
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', label);
  if (compact) input.title = label + ' (초성 가능)';
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(input);
  wrap.appendChild(sel);

  // 화면 코드가 채운 원래 목록: 맨 위 자식(option·optgroup), optgroup마다 그 안의 option, 전체 option.
  // 검색칸을 처음 쓸 때 읽는다(top이 null이면 아직 안 읽음) — 투약 프로그램 500일령이면 선택칸이 1,000개라
  // 만들 때마다 전부 읽고 지켜보면 표를 그리는 데 1초 가까이 더 걸렸다.
  let top = null, kids, all, own, observer = null;
  const snapshot = () => {
    top = [...sel.children];
    kids = new Map(top.filter(n => n.tagName === 'OPTGROUP').map(g => [g, [...g.children]]));
    all = [...sel.options];
    own = new Set([...top, ...all]);
    if (!observer) { observer = new MutationObserver(resync); observer.observe(sel, { childList: true }); }
  };
  let filtered = false;
  // 화면 코드가 목록을 새로 채웠으면 그것을 새 원본으로 삼고 검색칸을 비운다. MutationObserver는 한 박자 늦게
  // 돌기 때문에, 목록을 채운 직후 같은 흐름에서 change가 오면 옛 원본으로 되돌리는 일이 없도록 쓰기 전에도 확인한다.
  const resync = () => {
    if (!top) { snapshot(); return; }
    if ([...sel.children].every(n => own.has(n)) && [...sel.options].every(o => own.has(o))) return;
    snapshot();
    filtered = false;
    input.value = '';
    if (!compact) input.removeAttribute('title');
  };
  const always = o => o.value === '' || o.value === '__custom__';
  // keep: 보여줄 option 집합(null이면 전부). 고른 값은 그대로 둔다.
  const render = keep => {
    const v = sel.value;
    if (!keep) {
      kids.forEach((list, g) => g.replaceChildren(...list));
      sel.replaceChildren(...top);
    } else {
      const shown = [];
      top.forEach(n => {
        if (n.tagName === 'OPTGROUP') {
          const list = kids.get(n).filter(o => keep.has(o));
          n.replaceChildren(...list);
          if (list.length) shown.push(n);
        } else if (keep.has(n)) shown.push(n);
      });
      sel.replaceChildren(...shown);
    }
    filtered = !!keep;
    sel.value = v;
  };
  const pick = opt => {
    const changed = sel.value !== opt.value;
    render(null);
    sel.value = opt.value;
    if (changed) sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const matches = () => all.filter(o => !always(o) && farmSearchMatch(o.textContent, input.value));

  input.addEventListener('input', () => {
    resync();
    if (!input.value.trim()) { render(null); return; }
    const hit = matches();
    if (hit.length === 1) { pick(hit[0]); return; }
    const keep = new Set([...all.filter(always), ...hit]);
    const cur = all.find(o => o.value === sel.value && o.value !== '');
    if (cur) keep.add(cur);
    render(keep);
    if (!hit.length) input.title = emptyTitle;
    else if (!compact) input.removeAttribute('title');
  });
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    resync();
    const hit = matches();
    if (hit.length) pick(hit[0]);
  });
  // 드롭다운에서 직접 고르면 목록을 다시 전체로 돌린다(다음에 열 때 전부 보이게). 검색칸을 아직 안 썼으면 할 일이 없다.
  sel.addEventListener('change', () => { if (!top) return; resync(); if (filtered) render(null); });
}
function attachFarmSearch(sel) {
  attachSelectSearch(sel, { placeholder: '🔍 농장 (초성)', label: '농장 검색 (초성 가능: ㅎㅂ, 행ㅂ)', emptyTitle: '맞는 농장이 없습니다' });
}

// ─── 약품·백신·제품 선택칸 검색 ────────────────────────────────────────────────
// 투약 프로그램 등록(일령별 약품·백신, 사료첨가제), 일령 계획 편집, 투약 기록, 처방전 품목의 선택칸에 검색칸을 붙인다.
// 이 선택칸들은 행·슬롯을 추가할 때마다 새로 만들어지므로, 그 칸들을 담는 곳을 지켜보다(MutationObserver) 새로 생기면 붙인다.
// 일령별 표는 칸이 좁아 작은 검색칸(compact)을 쓴다.
const ITEM_SEARCH_SELECTS = [
  { match: 'select[id^="day-drug-sel-"]', what: '약품', compact: true },
  { match: 'select[id^="day-vaccine-sel-"]', what: '백신', compact: true },
  { match: 'select[id^="fs-sel-"]', what: '제품' },
  { match: 'select[id^="dp-drug-sel-"]', what: '약품' },
  { match: '#dp-vaccine-sel', what: '백신' },
  { match: '#ml-drug-sel', what: '약품' },
  { match: '#ml-vaccine-sel', what: '백신' },
  { match: 'select[id^="rxi-product-"]', what: '제품' },
];
const ITEM_SEARCH_CONTAINERS = ['day-rows-body', 'feed-slots-wrap', 'dp-drug-slots', 'rx-items-wrap'];
function attachItemSearchIn(root) {
  ITEM_SEARCH_SELECTS.forEach(({ match, what, compact }) => {
    const found = root.matches && root.matches(match) ? [root] : [...root.querySelectorAll(match)];
    found.forEach(sel => attachSelectSearch(sel, {
      compact, placeholder: compact ? '🔍검색' : `🔍 ${what} (초성)`, label: `${what} 검색 (초성 가능)`, emptyTitle: `맞는 ${what}이 없습니다`,
    }));
  });
}
function attachAllItemSearch() {
  attachItemSearchIn(document);
  ITEM_SEARCH_CONTAINERS.forEach(id => {
    const box = document.getElementById(id);
    if (!box) { console.warn('[farm-pro] 약품 검색을 붙일 칸을 찾지 못했습니다:', id); return; }
    new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => {
      if (n.nodeType === 1) attachItemSearchIn(n);
    }))).observe(box, { childList: true, subtree: true });
  });
}
function attachAllFarmSearch() {
  FARM_SEARCH_SELECT_IDS.forEach(id => {
    const sel = document.getElementById(id);
    if (sel) attachFarmSearch(sel); else console.warn('[farm-pro] 농장 검색을 붙일 선택칸을 찾지 못했습니다:', id);
  });
  // 농장이 아닌 목록 필터 선택칸(입추·프로그램)도 같은 초성 검색칸을 붙인다.
  [['mc-batch-filter', '입추'], ['sched-prog-select', '프로그램']].forEach(([id, what]) => {
    const sel = document.getElementById(id);
    if (sel) attachSelectSearch(sel, { placeholder: `🔍 ${what} (초성)`, label: `${what} 검색 (초성 가능)`, emptyTitle: `맞는 ${what}이 없습니다` });
  });
}

// ─── 저장 버튼 중복 클릭 방지 (모든 등록 화면 공통) ─────────────────────────
// 저장은 서버를 한두 번 오가느라 1~2초 걸리는데, 그동안 버튼이 그대로 눌리는 상태라 반응이 없는 줄 알고
// 한 번 더 누르거나(휴대폰 두 번 탭) 하면 같은 건이 두 번 저장됐다(출하전검사에서 처음 확인).
// 아래 목록의 함수는 한 번 실행되는 동안 다시 들어오지 못하게 막고, 누른 버튼을 비활성화해 "저장 중..."으로
// 보여준다. 끝나면(성공·실패·입력 오류 모두) 버튼을 원래대로 돌린다. 새 등록 화면을 만들면 여기에 이름을 더한다.
const SAVE_GUARDED_FUNCTIONS = [
  'saveFarm', 'saveBatch', 'saveProgram', 'saveDayPlan', 'saveDrug', 'saveVaccine', 'saveFeed', 'saveRxProduct',
  'saveMedicationLog', 'recordNotAdministered', 'saveRxPrescription', 'saveClinicalAssessment', 'saveRodentAssessment',
  'savePreShipment', 'saveMovePermit', 'issueMpBulk', 'saveHenShipment', 'saveNecropsy',
  'saveVetEntry', 'saveVetImport', 'saveVetOfficeInfo', 'saveVetWorkEtcCustom',
];
const saveRunning = new Set();
function guardSave(name, fn) {
  return async function (...args) {
    if (saveRunning.has(name)) return;
    saveRunning.add(name);
    // 인라인 onclick에서 불리면 그 순간의 클릭 이벤트로 누른 버튼을 찾는다. 못 찾으면 같은 함수를 부르는 버튼 전부.
    const ev = window.event;
    const clicked = ev && ev.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : ev?.target?.closest?.('button');
    const btns = clicked ? [clicked] : [...document.querySelectorAll(`button[onclick^="${name}("]`)];
    const prev = btns.map(b => ({ b, disabled: b.disabled, html: b.innerHTML }));
    btns.forEach(b => { b.disabled = true; b.textContent = '저장 중...'; });
    try { return await fn.apply(this, args); }
    finally {
      saveRunning.delete(name);
      prev.forEach(({ b, disabled, html }) => { b.disabled = disabled; b.innerHTML = html; });
    }
  };
}
SAVE_GUARDED_FUNCTIONS.forEach(name => {
  if (typeof window[name] === 'function') window[name] = guardSave(name, window[name]);
  else console.warn('[farm-pro] 중복 저장 방지 대상 함수를 찾지 못했습니다:', name);
});

// ─── 부팅 ───────────────────────────────────────────────────────────────────
async function boot() {
  const session = await requireAuth();
  if (!session) return;
  watchAuthState();
  initSidebarSections();
  attachAllFarmSearch();
  attachAllItemSearch();
  document.getElementById('sidebar-user-email').textContent = await currentUserEmail();
  try {
    await refreshAllStores();
  } catch (e) {
    alert('데이터를 불러오지 못했습니다. js/config.js의 Supabase 설정을 확인하세요.\n' + e.message);
    return;
  }
  showPage(resolveStartPage());
}

boot();
