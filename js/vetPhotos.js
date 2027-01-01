// ─── 공수의 보고서: 사진자료실 ─────────────────────────────────────────────────
// 농장에서 찍은 사진을 촬영일·농장·분류(부검·간이키트·환경·기타 + 직접 입력)·내용과 함께 모아 두고,
// 보고서에 쓸 사진을 골라 「사진대지」(A4 한 장에 6·4·2장, 사진마다 일자·분류·장소·내용)로 인쇄·PDF 저장한다.
//
// 나중에 다른 보고서가 가져다 쓰기 쉽도록(사용자 요청 「나중에 보고서용으로 쓸 수 있도록 준비」):
//  · 파일은 일자별 근무내용 관련자료 사진과 같은 비공개 버킷(necropsy-photos = VY_BUCKET)의 vet-library/YYYY-MM/ 아래에
//    둔다. 그래서 이 경로를 vet_report_entries.photos에 그대로 넣어도 그 보고서의 인쇄·저장본 코드가 그대로 읽는다.
//  · vetPhotosFor({ from, to, farmId, category })로 기간·농장·분류별 사진 목록을 꺼낸다(촬영일 순).
//  · 저장소 파일을 지울 때는 vetPhotoPathInUse()로 다른 곳(입력대장 관련자료)이 아직 쓰는지 먼저 본다.
// 사진은 긴 변 1600px JPEG(인쇄용, path)와 긴 변 480px 미리보기(목록용, thumb_path) 두 벌을 올린다 —
// 목록에 인쇄용 원본을 그대로 띄우면 휴대폰에서 한 달 치만 열어도 수십 MB를 받게 된다.
// 분류 목록은 기본 네 가지 + 지금까지 사진에 적힌 분류(직접 입력한 것)다 — 한 번 적은 분류는 다음부터 목록에 남는다.
// 사진마다 여러 사람이 💬 코멘트를 달 수 있다(vet_photo_comments 표, 작성자·시각과 함께). 「내용」(caption)은 사진대지에
// 찍히는 한 줄 설명이고, 코멘트는 메모·의견을 쌓아 두는 곳이다. 사진대지에는 「💬 코멘트 함께」를 켰을 때만 찍힌다.
// 일자별 근무내용 관련자료 창의 「🗂️ 사진자료실에서 가져오기」(openVphPicker)로 자료실 사진을 그날 기록에 넣는다.
// 파일을 복사하지 않고 같은 경로를 vet_report_entries.photos에 넣으므로, 자료실 카드에는 어느 날 근무내용에 들어갔는지
// 표시하고(vphUsageMap), 어느 한쪽에서 지워도 다른 쪽이 쓰는 파일은 저장소에 남긴다(vetPhotoPathInUse).

const VPH_DEFAULT_CATS = ['부검', '간이키트', '환경', '기타'];
const VPH_CUSTOM = '__custom__';
const VPH_LAST_CAT_KEY = 'vph_last_category';
let vphSelectedIds = new Set();
let vphUpFiles = [];     // 올리기 창에서 고른 사진: { file, date, url }
let vphEditIds = [];     // 정보 수정 창이 고치는 사진 id(여러 장이면 일괄 수정)
let vphUploading = false;
let vphPickEntryId = null; // 가져오기 창이 사진을 넣을 일자별 근무내용 기록
let vphPickIds = new Set();

function vphEsc(t) {
  return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function vphPad(n) { return String(n).padStart(2, '0'); }
function vphLocalYmd(ms) { const d = new Date(ms); return `${d.getFullYear()}-${vphPad(d.getMonth() + 1)}-${vphPad(d.getDate())}`; }
function vphDateLabel(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const w = '일월화수목금토'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}. ${m}. ${d}. (${w})`;
}

// ── 다른 보고서에서 쓰는 도우미 ──
// 기간(from·to는 'YYYY-MM-DD', 둘 다 포함)·농장·분류로 사진을 고른다. 촬영일 → 올린 순.
function vetPhotosFor({ from, to, farmId, category } = {}) {
  return load('vetPhotos').filter(p =>
    (!from || (p.takenDate || '') >= from) && (!to || (p.takenDate || '') <= to) &&
    (!farmId || p.farmId === farmId) && (!category || p.category === category)
  ).sort(vphChrono);
}
function vphChrono(a, b) {
  return (a.takenDate || '').localeCompare(b.takenDate || '') || (a.createdAt || '').localeCompare(b.createdAt || '') ||
    (a.fileName || '').localeCompare(b.fileName || '', 'ko', { numeric: true });
}
// 저장소 파일이 사진자료실·입력대장 관련자료 어디선가 아직 쓰이는가(지워도 되는지 판단용).
function vetPhotoPathInUse(path, { exceptPhotoIds } = {}) {
  if (!path) return false;
  return load('vetReportEntries').some(e => (e.photos || []).includes(path)) ||
    load('vetPhotos').some(p => !(exceptPhotoIds && exceptPhotoIds.has(p.id)) && (p.path === path || p.thumbPath === path));
}

// 저장소 경로 → 그 사진이 들어간 일자별 근무내용 기록들(방문일 순).
function vphUsageMap() {
  const m = new Map();
  load('vetReportEntries').forEach(e => (e.photos || []).forEach(path => {
    if (!m.has(path)) m.set(path, []);
    m.get(path).push(e);
  }));
  m.forEach(list => list.sort((a, b) => (a.visitDate || '').localeCompare(b.visitDate || '')));
  return m;
}
function vphShortDate(ymd) { return ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : ''; }
function vphUsedBadge(entries) {
  if (!entries?.length) return '';
  const days = [...new Set(entries.map(e => vphShortDate(e.visitDate)))];
  return `<div class="vph-used" title="일자별 근무내용 관련자료로 쓰는 중: ${entries.map(e => e.visitDate).join(', ')}">🗓️ 근무내용 ${days.slice(0, 3).join(', ')}${days.length > 3 ? ` 외 ${days.length - 3}일` : ''}</div>`;
}

// ── 코멘트 ──
// 사진 id → 코멘트들(오래된 것부터).
function vphCommentsByPhoto() {
  const m = new Map();
  load('vetPhotoComments').forEach(c => { if (!m.has(c.photoId)) m.set(c.photoId, []); m.get(c.photoId).push(c); });
  m.forEach(list => list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')));
  return m;
}
function vphWho(email) { return email ? String(email).split('@')[0] : '알 수 없음'; }
function vphWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return `${d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}년 `}${d.getMonth() + 1}월 ${d.getDate()}일 ${vphPad(d.getHours())}:${vphPad(d.getMinutes())}`;
}

// ── 분류 ──
function vphCategories() {
  const extra = [...new Set(load('vetPhotos').map(p => String(p.category || '').trim()))]
    .filter(c => c && !VPH_DEFAULT_CATS.includes(c))
    .sort((a, b) => a.localeCompare(b, 'ko'));
  return [...VPH_DEFAULT_CATS, ...extra];
}
// keepLabel: 일괄 수정 창의 「(그대로)」 — 값 ''이 "바꾸지 않음"이 된다.
function vphFillCategorySelect(prefix, selected, keepLabel) {
  const sel = document.getElementById(`${prefix}-cat`);
  const cats = vphCategories();
  if (selected && !cats.includes(selected)) cats.push(selected);
  sel.innerHTML = (keepLabel ? `<option value="">${keepLabel}</option>` : '') +
    cats.map(c => `<option value="${vphEsc(c)}"${c === selected ? ' selected' : ''}>${vphEsc(c)}</option>`).join('') +
    `<option value="${VPH_CUSTOM}">✏️ 직접 입력...</option>`;
  if (!keepLabel && !selected) sel.value = cats[0];
  const custom = document.getElementById(`${prefix}-cat-custom`);
  custom.value = '';
  custom.style.display = 'none';
}
function onVphCatChange(prefix) {
  const isCustom = document.getElementById(`${prefix}-cat`).value === VPH_CUSTOM;
  const custom = document.getElementById(`${prefix}-cat-custom`);
  custom.style.display = isCustom ? '' : 'none';
  if (isCustom) custom.focus();
}
// 고른 분류(직접 입력이면 적은 글자). 직접 입력인데 비어 있으면 null — 저장 전에 막는다.
function vphReadCategory(prefix) {
  const v = document.getElementById(`${prefix}-cat`).value;
  if (v !== VPH_CUSTOM) return v;
  const t = document.getElementById(`${prefix}-cat-custom`).value.trim().replace(/\s+/g, ' ');
  return t || null;
}

// ── 촬영일: 사진 파일(EXIF)에 적힌 촬영 날짜 → 없으면 파일 날짜 ──
// 휴대폰 JPEG는 EXIF DateTimeOriginal(0x9003)에 찍은 시각이 들어 있다. 파일 날짜(lastModified)는 메신저로 받거나
// 복사한 사진이면 받은 날이 되기 쉬워, EXIF를 먼저 본다. 앞부분 256KB만 읽는다(EXIF는 파일 맨 앞에 있다).
async function vphExifDate(file) {
  try {
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null;
    let off = 2;
    while (off + 10 <= v.byteLength) {
      const marker = v.getUint16(off);
      if ((marker & 0xFF00) !== 0xFF00) break;
      const len = v.getUint16(off + 2);
      if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) {   // 'Exif'
        const t = off + 10;                                              // TIFF 머리
        const le = v.getUint16(t) === 0x4949;
        const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
        const ascii = (o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = v.getUint8(t + o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
        const tag = (ifd, id) => { const n = u16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === id) return e; } return null; };
        const ifd0 = u32(4);
        let dt = '';
        const exifPtr = tag(ifd0, 0x8769);
        if (exifPtr != null) {
          const e = tag(u32(exifPtr + 8), 0x9003) ?? tag(u32(exifPtr + 8), 0x9004);
          if (e != null) dt = ascii(u32(e + 8), 19);
        }
        if (!dt) { const e = tag(ifd0, 0x0132); if (e != null) dt = ascii(u32(e + 8), 19); }
        const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(dt);
        return m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]}` : null;
      }
      off += 2 + len;
    }
  } catch (e) { /* 읽지 못하면 파일 날짜로 */ }
  return null;
}
async function vphGuessDate(file) {
  return (await vphExifDate(file)) || (file.lastModified ? vphLocalYmd(file.lastModified) : vphLocalYmd(Date.now()));
}

// ── 목록 ──
function vphFiltered() {
  const ym = document.getElementById('vph-month')?.value || '';
  const cat = document.getElementById('vph-filter-cat')?.value || '';
  const farm = document.getElementById('vph-filter-farm')?.value || '';
  const q = document.getElementById('vph-search')?.value || '';
  const cmts = q ? vphCommentsByPhoto() : null;
  return load('vetPhotos').filter(p =>
    (!ym || (p.takenDate || '').startsWith(ym)) && (!cat || p.category === cat) && (!farm || p.farmId === farm) &&
    searchMatchAny([p.caption, p.farmName, p.owner, p.category, p.fileName, ...(cmts?.get(p.id) || []).map(c => c.body)], q)
  );
}

function populateVphFilters() {
  const catSel = document.getElementById('vph-filter-cat');
  const cur = catSel.value;
  const counts = {};
  load('vetPhotos').forEach(p => { counts[p.category] = (counts[p.category] || 0) + 1; });
  catSel.innerHTML = '<option value="">전체 분류</option>' + vphCategories().map(c =>
    `<option value="${vphEsc(c)}"${c === cur ? ' selected' : ''}>${vphEsc(c)}${counts[c] ? ` (${counts[c]})` : ''}</option>`).join('');
  const farmSel = document.getElementById('vph-filter-farm');
  const curFarm = farmSel.value;
  farmSel.innerHTML = '<option value="">전체 농장</option>' + farmsByOwner().map(f =>
    `<option value="${f.id}"${f.id === curFarm ? ' selected' : ''}>${vphEsc(f.name)} (${vphEsc(f.owner)})</option>`).join('');
}

function showVetPhotosPage() {
  const monthEl = document.getElementById('vph-month');
  if (!monthEl.dataset.init) { monthEl.value = vphLocalYmd(Date.now()).slice(0, 7); monthEl.dataset.init = '1'; }
  populateVphFilters();
  renderVetPhotos();
}

function vphShowAllPeriod() {
  document.getElementById('vph-month').value = '';
  renderVetPhotos();
}

async function renderVetPhotos() {
  const notice = document.getElementById('vph-notice');
  // 이 기능의 표(vet_photos)가 데이터베이스에 없으면(schema.sql 미실행) 부팅 때 그 표만 못 읽는다 — 이유를 화면에 남긴다.
  notice.innerHTML = STORE_FAILED.has('vetPhotos')
    ? `<div class="alert-row red" style="display:block;margin:0 16px 12px">데이터베이스에 사진자료실 표(vet_photos)가 아직 없어 사진을 불러오거나 올릴 수 없습니다.
       Supabase SQL Editor에서 <strong>supabase/schema.sql</strong>을 다시 실행한 뒤 새로고침하세요.</div>` : '';
  const list = vphFiltered().sort((a, b) => vphChrono(b, a));   // 최근 사진이 위로
  const live = new Set(list.map(p => p.id));
  vphSelectedIds.forEach(id => { if (!live.has(id)) vphSelectedIds.delete(id); });
  vphUpdateButtons(list);

  const ym = document.getElementById('vph-month').value;
  const byCat = {};
  list.forEach(p => { byCat[p.category] = (byCat[p.category] || 0) + 1; });
  document.getElementById('vph-summary').textContent =
    `— ${ym ? `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월` : '전체 기간'} ${list.length}장` +
    (list.length ? ` · ${Object.entries(byCat).map(([c, n]) => `${c} ${n}`).join(' · ')}` : '');

  const box = document.getElementById('vph-list');
  const empty = document.getElementById('vph-empty');
  if (!list.length) {
    box.innerHTML = '';
    empty.style.display = '';
    document.getElementById('vph-empty-text').textContent = load('vetPhotos').length
      ? '조건에 맞는 사진이 없습니다. 위의 기간(「전체 기간」)·분류·농장·검색어를 바꿔 보세요.'
      : '아직 올린 사진이 없습니다. 오른쪽 위 「📷 사진 올리기」로 올려주세요.';
    return;
  }
  empty.style.display = 'none';
  const usage = vphUsageMap();
  const cmts = vphCommentsByPhoto();
  const groups = [];
  list.forEach(p => {
    const g = groups[groups.length - 1];
    if (g && g.date === p.takenDate) g.items.push(p); else groups.push({ date: p.takenDate, items: [p] });
  });
  box.innerHTML = groups.map(g => {
    const allOn = g.items.every(p => vphSelectedIds.has(p.id));
    return `<div class="vph-group">
      <label class="vph-group-head"><input type="checkbox" ${allOn ? 'checked' : ''} onchange="toggleVphGroup('${g.date}', this.checked)">
        <strong>${vphDateLabel(g.date)}</strong> <span class="text-muted">${g.items.length}장</span></label>
      <div class="vph-grid">${g.items.map(p => vphCardHtml(p, usage, cmts)).join('')}</div>
    </div>`;
  }).join('');
  await vphLoadThumbs(box);
}

function vphCardHtml(p, usage, cmts) {
  const cs = cmts?.get(p.id) || [];
  const last = cs[cs.length - 1];
  const on = vphSelectedIds.has(p.id);
  const farm = p.farmName ? `${vphEsc(p.farmName)}${p.owner ? ` <span class="text-muted">(${vphEsc(p.owner)})</span>` : ''}` : '<span class="text-muted">농장 없음</span>';
  return `<div class="vph-card${on ? ' selected' : ''}">
    <button type="button" class="vph-thumb" onclick="openVphEdit(['${p.id}'])" title="크게 보기·정보 수정">
      <img data-path="${vphEsc(p.thumbPath || p.path)}" alt="${vphEsc(p.caption || p.category)}" loading="lazy">
    </button>
    <label class="vph-check" title="사진대지·일괄 수정에 쓸 사진으로 선택"><input type="checkbox" ${on ? 'checked' : ''} onchange="toggleVphSelect('${p.id}', this.checked)"></label>
    <div class="vph-meta">
      <span class="vph-cat">${vphEsc(p.category)}</span> ${farm}
      ${p.caption ? `<div class="vph-caption">${vphEsc(p.caption)}</div>` : ''}
      ${vphUsedBadge(usage?.get(p.path))}
      ${cs.length ? `<button type="button" class="vph-cmt-badge" onclick="openVphEdit(['${p.id}'], true)" title="${vphEsc(cs.map(c => `${vphWho(c.createdByEmail)}: ${c.body}`).join('\n'))}">💬 ${cs.length} <span>${vphEsc(last.body)}</span></button>`
        : `<button type="button" class="vph-cmt-badge empty" onclick="openVphEdit(['${p.id}'], true)">💬 코멘트 달기</button>`}
    </div>
  </div>`;
}

async function vphLoadThumbs(root) {
  const imgs = [...root.querySelectorAll('img[data-path]')];
  if (!imgs.length) return;
  const urls = await vetPhotoUrls([...new Set(imgs.map(i => i.dataset.path))]);
  imgs.forEach(img => {
    const u = urls[img.dataset.path];
    if (u) img.src = u; else img.closest('.vph-thumb')?.classList.add('broken');
  });
}

function vphUpdateButtons(list) {
  const n = vphSelectedIds.size;
  ['vph-print-btn', 'vph-pdf-btn', 'vph-edit-btn', 'vph-delete-btn'].forEach(id => {
    const b = document.getElementById(id);
    if (b && !b.dataset.busy) b.disabled = n === 0;
  });
  const count = document.getElementById('vph-sel-count');
  if (count) count.textContent = n ? `${n}장 선택` : '';
  const all = document.getElementById('vph-check-all');
  if (all) all.checked = !!list.length && list.every(p => vphSelectedIds.has(p.id));
}

function toggleVphSelect(id, on) {
  if (on) vphSelectedIds.add(id); else vphSelectedIds.delete(id);
  renderVetPhotos();
}
function toggleVphGroup(date, on) {
  vphFiltered().filter(p => p.takenDate === date).forEach(p => on ? vphSelectedIds.add(p.id) : vphSelectedIds.delete(p.id));
  renderVetPhotos();
}
function toggleVphSelectAll(on) {
  vphFiltered().forEach(p => on ? vphSelectedIds.add(p.id) : vphSelectedIds.delete(p.id));
  renderVetPhotos();
}

// ── 사진 올리기 ──
function openVetPhotoUpload() {
  if (vphUploading) { openModal('modal-vph-upload'); return; }
  vphClearUpFiles();
  let last = '';
  try { last = localStorage.getItem(VPH_LAST_CAT_KEY) || ''; } catch (_) { /* 기억 못 해도 지장 없음 */ }
  vphFillCategorySelect('vph-up', vphCategories().includes(last) ? last : '');
  populateFarmSelect('vph-up-farm', document.getElementById('vph-filter-farm')?.value || '');
  const farmSel = document.getElementById('vph-up-farm');
  if (farmSel.options[0]) farmSel.options[0].textContent = '농장 없음(선택 안 함)';
  document.getElementById('vph-up-caption').value = '';
  document.getElementById('vph-up-alldate').value = '';
  document.getElementById('vph-up-status').textContent = '';
  renderVphUpList();
  openModal('modal-vph-upload');
}
function closeVphUpload() {
  if (vphUploading) { alert('사진을 올리는 중입니다. 끝날 때까지 기다려 주세요.'); return; }
  vphClearUpFiles();
  closeModal('modal-vph-upload');
}
function vphClearUpFiles() {
  vphUpFiles.forEach(f => URL.revokeObjectURL(f.url));
  vphUpFiles = [];
}

async function onVphUpFiles(input) {
  const collator = new Intl.Collator('ko', { numeric: true });
  const files = [...input.files].sort((a, b) => collator.compare(a.name, b.name));
  input.value = '';
  if (!files.length) return;
  document.getElementById('vph-up-status').textContent = '촬영일 읽는 중...';
  for (const file of files) vphUpFiles.push({ file, date: await vphGuessDate(file), url: URL.createObjectURL(file) });
  document.getElementById('vph-up-status').textContent = '';
  renderVphUpList();
}

function renderVphUpList() {
  const box = document.getElementById('vph-up-list');
  const btn = document.getElementById('vph-up-save');
  btn.textContent = vphUpFiles.length ? `올리기 (${vphUpFiles.length}장)` : '올리기';
  btn.disabled = !vphUpFiles.length || vphUploading;
  if (!vphUpFiles.length) { box.innerHTML = '<div class="text-muted" style="font-size:12px">「🖼️ 사진 고르기」로 사진을 골라주세요. 여러 장을 한 번에 고를 수 있습니다.</div>'; return; }
  box.innerHTML = vphUpFiles.map((f, i) => `
    <div class="vph-up-item">
      <img src="${f.url}" alt="">
      <input type="date" min="1900-01-01" max="2999-12-31" value="${f.date}" onchange="vphUpFiles[${i}].date = this.value" title="촬영일(사진에 적힌 날짜로 채움)">
      <button type="button" class="vph-up-x" onclick="removeVphUpFile(${i})" title="이 사진 빼기">✕</button>
    </div>`).join('');
}
function removeVphUpFile(i) {
  const [f] = vphUpFiles.splice(i, 1);
  if (f) URL.revokeObjectURL(f.url);
  renderVphUpList();
}
function vphApplyAllDate() {
  const v = document.getElementById('vph-up-alldate').value;
  if (!v) { alert('적용할 날짜를 먼저 고르세요.'); return; }
  vphUpFiles.forEach(f => { f.date = v; });
  renderVphUpList();
}

function vphFarmSnapshot(farmId) {
  const farm = farmId ? load('farms').find(f => f.id === farmId) : null;
  return { farmId: farm?.id || null, farmName: farm?.name || null, owner: farm?.owner || null };
}

async function saveVphUpload() {
  if (vphUploading || !vphUpFiles.length) return;
  const category = vphReadCategory('vph-up');
  if (!category) { alert('직접 입력할 분류 이름을 적어주세요.'); document.getElementById('vph-up-cat-custom').focus(); return; }
  if (vphUpFiles.some(f => !f.date)) { alert('촬영일이 비어 있는 사진이 있습니다. 날짜를 넣어주세요.'); return; }
  const farm = vphFarmSnapshot(document.getElementById('vph-up-farm').value);
  const caption = document.getElementById('vph-up-caption').value.trim();
  const email = await currentUserEmail().catch(() => null);
  const status = document.getElementById('vph-up-status');
  const btn = document.getElementById('vph-up-save');
  vphUploading = true;
  btn.disabled = true;
  const n = vphUpFiles.length;
  let ok = 0;
  const failed = [];
  const dates = [];
  for (let i = 0; i < n; i++) {
    const { file, date } = vphUpFiles[i];
    status.textContent = `사진 올리는 중 ${i + 1}/${n}...`;
    const base = sanitizeFileNameForStorage(file.name).replace(/\.[^.]*$/, '') || 'photo';
    const stem = `vet-library/${date.slice(0, 7)}/${Date.now()}_${i}_${base}`;
    const uploaded = [];
    try {
      const [full, thumb] = await Promise.all([vetResizeImage(file, 1600), vetResizeImage(file, 480)]);
      for (const [path, blob] of [[`${stem}.jpg`, full], [`${stem}_t.jpg`, thumb]]) {
        const { error } = await sb.storage.from(VY_BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg' });
        if (error) throw error;
        uploaded.push(path);
      }
      await insertRow('vetPhotos', { takenDate: date, ...farm, category, caption, path: uploaded[0], thumbPath: uploaded[1], fileName: file.name, createdByEmail: email });
      ok++;
      dates.push(date);
    } catch (e) {
      console.warn('사진자료실 올리기 실패', file.name, e);
      failed.push(`${file.name}: ${e.message || e}`);
      if (uploaded.length) { try { await sb.storage.from(VY_BUCKET).remove(uploaded); } catch (_) { /* 남아도 목록엔 안 보인다 */ } }
    }
  }
  vphUploading = false;
  try { localStorage.setItem(VPH_LAST_CAT_KEY, category); } catch (_) { /* 기억 못 해도 지장 없음 */ }
  if (failed.length) {
    status.textContent = '';
    alert(`사진 ${n}장 중 ${ok}장을 올렸고 ${failed.length}장은 올리지 못했습니다.\n\n${failed.slice(0, 5).join('\n')}${failed.length > 5 ? '\n…' : ''}`);
    // 실패한 사진만 창에 남겨 다시 올릴 수 있게 한다.
    const failedNames = new Set(failed.map(f => f.split(': ')[0]));
    vphUpFiles.filter(f => !failedNames.has(f.file.name)).forEach(f => URL.revokeObjectURL(f.url));
    vphUpFiles = vphUpFiles.filter(f => failedNames.has(f.file.name));
    renderVphUpList();
  } else {
    vphClearUpFiles();
    closeModal('modal-vph-upload');
  }
  // 올린 사진이 지금 고른 달에 하나도 없으면 그 달로 옮겨서 바로 보이게 한다.
  const monthEl = document.getElementById('vph-month');
  if (dates.length && monthEl.value && !dates.some(d => d.startsWith(monthEl.value))) monthEl.value = dates.sort().pop().slice(0, 7);
  populateVphFilters();
  renderVetPhotos();
  btn.disabled = !vphUpFiles.length;
}

// ── 정보 수정(한 장 / 여러 장 일괄) ──
async function openVphEdit(ids, focusComment) {
  const photos = ids.map(id => load('vetPhotos').find(p => p.id === id)).filter(Boolean);
  if (!photos.length) return;
  vphEditIds = photos.map(p => p.id);
  const single = photos.length === 1 ? photos[0] : null;
  document.getElementById('vph-edit-title').textContent = single ? `사진 정보 — ${vphDateLabel(single.takenDate)}` : `선택한 사진 ${photos.length}장 한꺼번에 고치기`;
  document.getElementById('vph-edit-hint').style.display = single ? 'none' : '';
  document.getElementById('vph-edit-delete').textContent = single ? '삭제' : `${photos.length}장 삭제`;
  document.getElementById('vph-edit-date').value = single?.takenDate || '';
  document.getElementById('vph-edit-caption').value = single?.caption || '';
  document.getElementById('vph-edit-caption').placeholder = single ? '사진대지의 「내용」 칸' : '(비워 두면 그대로)';
  vphFillCategorySelect('vph-edit', single?.category || '', single ? '' : '(그대로)');
  populateFarmSelect('vph-edit-farm', single?.farmId || '');
  const farmSel = document.getElementById('vph-edit-farm');
  if (single) farmSel.options[0].textContent = '농장 없음(선택 안 함)';
  else {
    farmSel.options[0].textContent = '(그대로)';
    farmSel.options[0].insertAdjacentHTML('afterend', '<option value="__none__">— 농장 없음으로 —</option>');
  }
  const preview = document.getElementById('vph-edit-preview');
  preview.innerHTML = single ? '<div class="text-muted" style="font-size:12px">사진 불러오는 중...</div>' : '';
  preview.style.display = single ? '' : 'none';
  document.getElementById('vph-cmt-wrap').style.display = single ? '' : 'none';
  document.getElementById('vph-cmt-input').value = '';
  if (single) {
    renderVphComments();
    if (!vphMyEmail) currentUserEmail().then(e => { vphMyEmail = e || null; if (vphEditIds[0] === single.id) renderVphComments(); }).catch(() => {});
  }
  openModal('modal-vph-edit');
  if (single && focusComment) setTimeout(() => document.getElementById('vph-cmt-input').focus(), 50);
  if (single) {
    const urls = await vetPhotoUrls([single.path]);
    const u = urls[single.path];
    if (vphEditIds[0] !== single.id) return;   // 그 사이에 다른 사진을 열었다
    preview.innerHTML = u
      ? `<a href="${u}" target="_blank" rel="noopener" title="새 창에서 원본 크기로 보기"><img src="${u}" alt=""></a>
         <div class="text-muted" style="font-size:11px;margin-top:4px">${vphEsc(single.fileName || '')}${single.createdByEmail ? ` · 올린 사람 ${vphEsc(single.createdByEmail)}` : ''}</div>
         ${vphUsageLine(single)}`
      : '<div class="text-muted" style="font-size:12px">사진을 불러오지 못했습니다(인터넷 연결 확인).</div>';
  }
}

function renderVphComments() {
  const id = vphEditIds.length === 1 ? vphEditIds[0] : null;
  const list = id ? (vphCommentsByPhoto().get(id) || []) : [];
  const me = vphMyEmail;
  document.getElementById('vph-cmt-count').textContent = list.length ? `${list.length}개` : '';
  const box = document.getElementById('vph-cmt-list');
  const missing = STORE_FAILED.has('vetPhotoComments');
  document.getElementById('vph-cmt-add').disabled = missing;
  if (missing) {
    box.innerHTML = '<div class="alert-row red" style="display:block">데이터베이스에 코멘트 표(vet_photo_comments)가 아직 없어 코멘트를 달 수 없습니다. Supabase SQL Editor에서 supabase/schema.sql을 다시 실행한 뒤 새로고침하세요.</div>';
    return;
  }
  box.innerHTML = list.length ? list.map(c => `
    <div class="vph-cmt">
      <div class="vph-cmt-head"><strong title="${vphEsc(c.createdByEmail || '')}">${vphEsc(vphWho(c.createdByEmail))}</strong> <span class="text-muted">${vphEsc(vphWhen(c.createdAt))}</span>
        ${!c.createdByEmail || !me || c.createdByEmail === me ? `<button type="button" class="vph-cmt-x" onclick="deleteVphComment('${c.id}')" title="이 코멘트 지우기">✕</button>` : ''}</div>
      <div class="vph-cmt-body">${vphEsc(c.body)}</div>
    </div>`).join('')
    : '<div class="text-muted" style="font-size:12px">아직 코멘트가 없습니다. 아래에 적고 「코멘트 달기」를 누르세요.</div>';
  box.scrollTop = box.scrollHeight;
}

let vphMyEmail = null;   // 내가 단 코멘트만 지울 수 있게(✕) 내 로그인 이메일을 한 번 읽어 둔다
async function addVphComment() {
  const id = vphEditIds.length === 1 ? vphEditIds[0] : null;
  const input = document.getElementById('vph-cmt-input');
  const body = input.value.trim();
  if (!id) return;
  if (!body) { input.focus(); return; }
  const btn = document.getElementById('vph-cmt-add');
  btn.disabled = true;
  try {
    if (!vphMyEmail) vphMyEmail = await currentUserEmail().catch(() => null);
    await insertRow('vetPhotoComments', { photoId: id, body, createdByEmail: vphMyEmail });
    input.value = '';
  } catch (e) { alert('코멘트를 저장하지 못했습니다: ' + e.message); }
  finally { btn.disabled = false; }
  renderVphComments();
  renderVetPhotos();
}
function onVphCommentKey(ev) {
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); addVphComment(); }
}
async function deleteVphComment(cid) {
  if (!confirm('이 코멘트를 지울까요?')) return;
  try { await deleteRow('vetPhotoComments', cid); } catch (e) { alert('지우지 못했습니다: ' + e.message); return; }
  renderVphComments();
  renderVetPhotos();
}

function vphUsageLine(p) {
  const used = vphUsageMap().get(p.path);
  if (!used?.length) return '';
  return `<div style="font-size:12px;margin-top:4px">🗓️ 일자별 근무내용 관련자료로 쓰는 중: ${used.map(e => `${vphEsc(e.visitDate)} ${vphEsc(vetEntryView(e).owner || '')}`).join(', ')}</div>`;
}

async function saveVphEdit() {
  const photos = vphEditIds.map(id => load('vetPhotos').find(p => p.id === id)).filter(Boolean);
  if (!photos.length) { closeModal('modal-vph-edit'); return; }
  const single = photos.length === 1;
  const date = document.getElementById('vph-edit-date').value;
  const catSel = document.getElementById('vph-edit-cat').value;
  const category = vphReadCategory('vph-edit');
  if (catSel === VPH_CUSTOM && !category) { alert('직접 입력할 분류 이름을 적어주세요.'); document.getElementById('vph-edit-cat-custom').focus(); return; }
  if (single && !date) { alert('촬영일을 넣어주세요.'); return; }
  const farmVal = document.getElementById('vph-edit-farm').value;
  const caption = document.getElementById('vph-edit-caption').value.trim();
  const btn = document.getElementById('vph-edit-save');
  btn.disabled = true;
  try {
    for (const p of photos) {
      const next = { ...p };
      if (date) next.takenDate = date;
      if (category) next.category = category;
      if (single || farmVal) Object.assign(next, vphFarmSnapshot(farmVal === '__none__' ? '' : farmVal));
      if (single || caption) next.caption = caption;
      await updateRow('vetPhotos', p.id, next);
    }
  } catch (e) { alert('저장 실패: ' + e.message); return; }
  finally { btn.disabled = false; }
  closeModal('modal-vph-edit');
  populateVphFilters();
  renderVetPhotos();
}

async function vphDelete(ids) {
  const photos = ids.map(id => load('vetPhotos').find(p => p.id === id)).filter(Boolean);
  if (!photos.length) return false;
  const usage = vphUsageMap();
  const usedN = photos.filter(p => usage.has(p.path)).length;
  const usedNote = usedN ? `\n\n${photos.length === 1 ? '이 사진은' : `이 중 ${usedN}장은`} 일자별 근무내용 관련자료에 들어가 있어, 그쪽에는 그대로 남습니다.` : '';
  if (!confirm((photos.length === 1 ? '이 사진을 사진자료실에서 삭제할까요? 되돌릴 수 없습니다.' : `선택한 사진 ${photos.length}장을 삭제할까요? 되돌릴 수 없습니다.`) + usedNote)) return false;
  const gone = new Set();
  let failed = 0;
  for (const p of photos) {
    try { await deleteRow('vetPhotos', p.id); gone.add(p.id); vphSelectedIds.delete(p.id); }
    catch (e) { failed++; console.warn('사진자료실 삭제 실패', e); }
  }
  // 코멘트는 데이터베이스가 사진과 함께 지운다(on delete cascade). 화면의 목록에서도 뺀다.
  STORE.vetPhotoComments = load('vetPhotoComments').filter(c => !gone.has(c.photoId));
  // 목록에서 빠진 사진의 파일을 저장소에서 치운다. 입력대장 관련자료 등 다른 곳이 같은 파일을 쓰면 남긴다.
  const paths = photos.filter(p => gone.has(p.id)).flatMap(p => [p.path, p.thumbPath]).filter(Boolean).filter(path => !vetPhotoPathInUse(path));
  if (paths.length) { try { await sb.storage.from(VY_BUCKET).remove(paths); } catch (_) { /* 남은 파일은 목록에 안 보인다 */ } }
  if (failed) alert(`${failed}장은 삭제하지 못했습니다. 잠시 후 다시 시도해주세요.`);
  populateVphFilters();
  renderVetPhotos();
  return true;
}
async function deleteVphFromEdit() {
  if (await vphDelete(vphEditIds)) closeModal('modal-vph-edit');
}
function deleteSelectedVetPhotos() { return vphDelete([...vphSelectedIds]); }

// ── 사진대지 인쇄 ──
// 체크한 사진을 촬영일 순으로 A4에 한 장 6장(3×2)·4장(2×2)·2장(2×1)씩 놓고, 사진마다 아래에
// 일자·분류·장소(농장)·내용 칸을 붙인다. 인쇄와 PDF 저장(pdfFromPrint)이 이 함수 하나를 같이 쓴다.
const VPH_SHEET_LAYOUT = { 6: { cols: 2, rows: 3 }, 4: { cols: 2, rows: 2 }, 2: { cols: 1, rows: 2 } };

function vphSheetPeriod(list) {
  const first = list[0].takenDate, last = list[list.length - 1].takenDate;
  const f = d => d.replace(/-/g, '. ') + '.';
  if (first.slice(0, 7) === last.slice(0, 7)) return `${first.slice(0, 4)}년 ${Number(first.slice(5, 7))}월` + (first === last ? ` ${Number(first.slice(8))}일` : '');
  return `${f(first)} ~ ${f(last)}`;
}

function buildVetPhotoSheetHtml(list, urls, per, withComments) {
  const cmts = withComments ? vphCommentsByPhoto() : null;
  const { cols, rows } = VPH_SHEET_LAYOUT[per] || VPH_SHEET_LAYOUT[6];
  const pages = [];
  for (let i = 0; i < list.length; i += per) pages.push(list.slice(i, i + per));
  const period = vphSheetPeriod(list);
  return pages.map((chunk, pi) => `
    <div class="print-page vph-page">
      <div class="vph-sheet-head"><div class="vph-sheet-title">사 진 대 지</div><div class="vph-sheet-period">${vphEsc(period)}</div></div>
      <div class="vph-sheet-grid" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">
        ${chunk.map(p => `
          <div class="vph-sheet-cell">
            <div class="vph-sheet-img">${urls[p.path] ? `<img src="${urls[p.path]}" alt="">` : '<span>사진을 불러오지 못했습니다</span>'}</div>
            <table class="vph-sheet-cap">
              <colgroup><col style="width:14%"><col style="width:36%"><col style="width:14%"><col style="width:36%"></colgroup>
              <tr><th>일 자</th><td>${vphEsc(vphDateLabel(p.takenDate))}</td><th>분 류</th><td>${vphEsc(p.category)}</td></tr>
              <tr><th>장 소</th><td colspan="3">${p.farmName ? `${vphEsc(p.farmName)}${p.owner ? ` (${vphEsc(p.owner)})` : ''}` : ''}</td></tr>
              <tr><th>내 용</th><td colspan="3">${vphEsc(p.caption || '')}</td></tr>
              ${cmts ? `<tr><th>코멘트</th><td colspan="3"><div class="vph-sheet-cmt">${(cmts.get(p.id) || []).map(c => vphEsc(c.body)).join('<br>')}</div></td></tr>` : ''}
            </table>
          </div>`).join('')}
      </div>
      <div class="vph-sheet-foot">${pi + 1} / ${pages.length}</div>
    </div>`).join('');
}

async function printVetPhotoSheet() {
  const list = load('vetPhotos').filter(p => vphSelectedIds.has(p.id)).sort(vphChrono);
  if (!list.length) { alert('사진대지로 인쇄할 사진을 먼저 체크해주세요.'); return; }
  const per = Number(document.getElementById('vph-per-page')?.value) || 6;
  const urls = await vetPhotoUrls(list.map(p => p.path));
  const withComments = !!document.getElementById('vph-print-comments')?.checked;
  document.getElementById('print-area').innerHTML = buildVetPhotoSheetHtml(list, urls, per, withComments);
  // 사진이 다 불려온 뒤에 인쇄 창을 연다(안 그러면 빈 칸으로 인쇄된다).
  const imgs = [...document.querySelectorAll('#print-area img')];
  await Promise.race([
    Promise.all(imgs.map(img => (img.complete ? null : new Promise(res => { img.onload = img.onerror = res; })))),
    new Promise(res => setTimeout(res, 20000)),
  ]);
  setTimeout(() => window.print(), 200);
}

function vphPdfName() {
  const list = load('vetPhotos').filter(p => vphSelectedIds.has(p.id)).sort(vphChrono);
  if (!list.length) return pdfDatedName('사진대지');
  const a = list[0].takenDate, b = list[list.length - 1].takenDate;
  return `사진대지_${a.slice(0, 7) === b.slice(0, 7) ? a.slice(0, 7) : `${a}~${b}`}`;
}

// ── 일자별 근무내용 관련자료로 가져오기 ──
// 관련자료 사진 창(modal-vet-photos)에서 연다. 처음에는 그날·그 농장 사진부터 보여 주고, 없으면 범위를 넓혀
// 사진이 있는 첫 범위(같은 날 → 같은 날 전체 농장 → 앞뒤 7일 이 농장 → 같은 달 전체)로 연다.
// 고른 사진은 촬영일 순으로 그 기록의 사진 목록 끝에 붙는다(이미 들어 있는 사진은 다시 넣지 않는다).
function vphShiftYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
function vphPickRange(visitDate, mode) {
  if (mode === 'day') return { from: visitDate, to: visitDate };
  if (mode === 'week') return { from: vphShiftYmd(visitDate, -7), to: vphShiftYmd(visitDate, 7) };
  if (mode === 'month') return { from: `${visitDate.slice(0, 7)}-01`, to: `${visitDate.slice(0, 7)}-31` };
  return {};
}
function vphPickEntry() { return load('vetReportEntries').find(e => e.id === vphPickEntryId); }

function openVphPicker() {
  const e = vetPhotoEntry();
  if (!e) return;
  vphPickEntryId = e.id;
  vphPickIds = new Set();
  const v = vetEntryView(e);
  const d = e.visitDate;
  document.getElementById('vph-pick-title').textContent = `🗂️ 사진자료실에서 가져오기 — ${d} ${v.owner || ''}`;
  const range = document.getElementById('vph-pick-range');
  const w = vphPickRange(d, 'week');
  range.innerHTML = `<option value="day">같은 날 (${vphShortDate(d)})</option>
    <option value="week">앞뒤 7일 (${vphShortDate(w.from)}~${vphShortDate(w.to)})</option>
    <option value="month">같은 달 (${Number(d.slice(5, 7))}월)</option>
    <option value="all">전체 기간</option>`;
  const farmChk = document.getElementById('vph-pick-farm');
  farmChk.disabled = !v.farmId;
  farmChk.parentElement.title = v.farmId ? `${v.farmName || ''} 사진만 보기` : '이 기록은 등록 농장과 이어져 있지 않아 농장으로 거를 수 없습니다';
  const cat = document.getElementById('vph-pick-cat');
  cat.innerHTML = '<option value="">전체 분류</option>' + vphCategories().map(c => `<option value="${vphEsc(c)}">${vphEsc(c)}</option>`).join('');
  // 사진이 있는 첫 범위로 연다.
  const tries = [['day', true], ['day', false], ['week', true], ['month', false]].filter(([, f]) => !f || v.farmId);
  const [mode, farmOnly] = tries.find(([m, f]) => vetPhotosFor({ ...vphPickRange(d, m), farmId: f ? v.farmId : '' }).length) || ['month', false];
  range.value = mode;
  farmChk.checked = farmOnly;
  openModal('modal-vph-pick');
  renderVphPicker();
}

async function renderVphPicker() {
  const e = vphPickEntry();
  if (!e) return;
  const v = vetEntryView(e);
  const mode = document.getElementById('vph-pick-range').value;
  const farmOnly = document.getElementById('vph-pick-farm').checked && !!v.farmId;
  const category = document.getElementById('vph-pick-cat').value;
  const list = vetPhotosFor({ ...vphPickRange(e.visitDate, mode), farmId: farmOnly ? v.farmId : '', category });
  const inEntry = new Set(e.photos || []);
  const live = new Set(list.map(p => p.id));
  vphPickIds.forEach(id => { if (!live.has(id)) vphPickIds.delete(id); });
  const box = document.getElementById('vph-pick-list');
  const fresh = list.filter(p => !inEntry.has(p.path)).length;
  document.getElementById('vph-pick-count').textContent = list.length ? `${list.length}장${fresh < list.length ? ` (이미 들어 있음 ${list.length - fresh})` : ''}` : '';
  const btn = document.getElementById('vph-pick-save');
  btn.disabled = !vphPickIds.size;
  btn.textContent = vphPickIds.size ? `${vphPickIds.size}장 넣기` : '넣기';
  if (!list.length) {
    box.innerHTML = `<div class="text-muted" style="grid-column:1/-1;font-size:13px;padding:20px 0;text-align:center">${load('vetPhotos').length
      ? '이 조건에 맞는 자료실 사진이 없습니다. 위에서 기간을 넓히거나 「이 농장 사진만」을 끄세요.'
      : '사진자료실에 아직 사진이 없습니다. 공수의 보고서 › 📷 사진자료실에서 먼저 올려주세요.'}</div>`;
    return;
  }
  box.innerHTML = list.map(p => {
    const used = inEntry.has(p.path);
    const on = vphPickIds.has(p.id);
    return `<div class="vph-card vph-pick${on ? ' selected' : ''}${used ? ' used' : ''}" ${used ? 'title="이 날 관련자료에 이미 들어 있습니다"' : `onclick="toggleVphPick('${p.id}')"`}>
      <div class="vph-thumb"><img data-path="${vphEsc(p.thumbPath || p.path)}" alt="" loading="lazy"></div>
      <span class="vph-check">${used ? '<span class="vph-in">✔ 들어 있음</span>' : `<input type="checkbox" ${on ? 'checked' : ''} tabindex="-1">`}</span>
      <div class="vph-meta">
        <span class="vph-cat">${vphEsc(p.category)}</span> <span class="text-muted">${vphShortDate(p.takenDate)}</span> ${p.farmName ? vphEsc(p.farmName) : ''}
        ${p.caption ? `<div class="vph-caption">${vphEsc(p.caption)}</div>` : ''}
      </div>
    </div>`;
  }).join('');
  await vphLoadThumbs(box);
}

function toggleVphPick(id) {
  if (vphPickIds.has(id)) vphPickIds.delete(id); else vphPickIds.add(id);
  renderVphPicker();
}

async function saveVphPick() {
  const e = vphPickEntry();
  if (!e || !vphPickIds.size) return;
  const have = new Set(e.photos || []);
  const add = load('vetPhotos').filter(p => vphPickIds.has(p.id) && !have.has(p.path)).sort(vphChrono).map(p => p.path);
  const btn = document.getElementById('vph-pick-save');
  btn.disabled = true;
  try {
    // saveVetPhotos(js/vetReport.js)는 관련자료 창이 열어 둔 기록에 저장하고 그 창과 목록을 다시 그린다.
    if (vetPhotoEntryId !== e.id) vetPhotoEntryId = e.id;
    await saveVetPhotos([...(e.photos || []), ...add]);
  } catch (err) { alert('사진을 넣지 못했습니다: ' + err.message); btn.disabled = false; return; }
  closeModal('modal-vph-pick');
  const st = document.getElementById('vetphoto-status');
  if (st) st.textContent = `사진자료실에서 ${add.length}장을 넣었습니다.`;
}

// ── 일자별 근무내용: 자료실 사진 자동 넣기 ──
// 고른 달(체크한 줄이 있으면 그 줄만)의 방문 기록마다, 같은 날 같은 농장에서 찍은 자료실 사진을 관련자료 끝에
// 촬영일 순으로 넣는다. 이미 들어 있는 사진은 다시 넣지 않으므로 여러 번 눌러도 겹치지 않고, 나중에 올린 사진만 더해진다.
// 농장이 정해지지 않은 자료실 사진과 등록 농장과 이어지지 않은 방문 기록은 맞춰 볼 수 없어 건너뛰고, 그 수를 알려 준다.
function vphAutoLinkPlan() {
  const ym = document.getElementById('vetdaily-month').value || vetDefaultYm();
  const all = vetEntriesForYm(ym);
  const checked = all.filter(e => vetDailySelectedIds.has(e.id));
  const targets = checked.length ? checked : all;
  const monthPhotos = vetPhotosFor({ from: `${ym}-01`, to: `${ym}-31` });
  const plan = [];
  let already = 0;
  targets.forEach(v => {
    if (!v.farmId) return;
    const raw = load('vetReportEntries').find(e => e.id === v.id) || v;
    const have = new Set(raw.photos || []);
    const same = monthPhotos.filter(p => p.takenDate === v.visitDate && p.farmId === v.farmId);
    already += same.filter(p => have.has(p.path)).length;
    const add = same.filter(p => !have.has(p.path));
    if (add.length) plan.push({ entry: v, paths: add.map(p => p.path) });
  });
  const visitKeys = new Set(targets.filter(v => v.farmId).map(v => `${v.visitDate}|${v.farmId}`));
  return {
    ym, targets, subset: checked.length > 0, plan, already, monthPhotos,
    noFarmEntries: targets.filter(v => !v.farmId).length,
    noFarmPhotos: monthPhotos.filter(p => !p.farmId).length,
    noVisitPhotos: monthPhotos.filter(p => p.farmId && !visitKeys.has(`${p.takenDate}|${p.farmId}`)).length,
  };
}

async function autoLinkVetLibraryPhotos() {
  const r = vphAutoLinkPlan();
  const ymLabel = `${r.ym.slice(0, 4)}년 ${Number(r.ym.slice(5))}월`;
  if (!r.targets.length) { alert(`${ymLabel}에 방문 기록이 없습니다. 입력대장에서 먼저 등록해주세요.`); return; }
  const skipNotes = [
    r.noFarmPhotos ? `· 농장이 정해지지 않은 자료실 사진 ${r.noFarmPhotos}장 (사진자료실에서 농장을 정하면 넣을 수 있습니다)` : '',
    !r.subset && r.noVisitPhotos ? `· 같은 날 같은 농장 방문 기록이 없는 자료실 사진 ${r.noVisitPhotos}장` : '',
    r.noFarmEntries ? `· 등록 농장과 이어지지 않은 방문 기록 ${r.noFarmEntries}일 (입력대장에서 농장을 다시 고르면 맞춰 볼 수 있습니다)` : '',
  ].filter(Boolean);
  if (!r.plan.length) {
    const why = !r.monthPhotos.length
      ? `${ymLabel}에 찍은 자료실 사진이 없습니다. 공수의 보고서 › 📷 사진자료실에서 먼저 올려주세요.`
      : r.already
        ? `넣을 사진이 없습니다. 같은 날·같은 농장 자료실 사진 ${r.already}장이 이미 모두 들어 있습니다.`
        : `${r.subset ? '체크한 기록' : ymLabel + ' 기록'}과 같은 날·같은 농장인 자료실 사진이 없습니다.`;
    alert(why + (skipNotes.length && r.monthPhotos.length ? `\n\n맞춰 보지 못한 것:\n${skipNotes.join('\n')}` : ''));
    return;
  }
  const total = r.plan.reduce((n, x) => n + x.paths.length, 0);
  const lines = r.plan.slice(0, 8).map(x => `· ${vphShortDate(x.entry.visitDate)} ${x.entry.owner || x.entry.farmName || ''} — ${x.paths.length}장`);
  if (r.plan.length > 8) lines.push(`· 외 ${r.plan.length - 8}일`);
  const msg = `${ymLabel} 일자별 근무내용${r.subset ? `(체크한 ${r.targets.length}일)` : ''}에 사진자료실 사진을 넣습니다.\n\n${lines.join('\n')}\n\n` +
    `합계 ${r.plan.length}일 · ${total}장. 각 날짜 관련자료 끝에 촬영일 순으로 붙고, 이미 들어 있는 사진은 다시 넣지 않습니다.` +
    (skipNotes.length ? `\n\n넣지 않는 것:\n${skipNotes.join('\n')}` : '') + '\n\n계속할까요?';
  if (!confirm(msg)) return;
  const status = document.getElementById('vetdaily-bulk-status');
  let saved = 0, added = 0, failed = 0;
  for (let i = 0; i < r.plan.length; i++) {
    status.textContent = `자료실 사진 넣는 중 ${i + 1}/${r.plan.length}...`;
    const { entry, paths } = r.plan[i];
    const cur = load('vetReportEntries').find(e => e.id === entry.id);
    if (!cur) { failed++; continue; }
    const have = new Set(cur.photos || []);
    const add = paths.filter(p => !have.has(p));
    if (!add.length) continue;
    try { await updateRow('vetReportEntries', cur.id, { ...cur, photos: [...(cur.photos || []), ...add] }); saved++; added += add.length; }
    catch (err) { failed++; console.warn('자료실 사진 자동 넣기 저장 실패', err); }
  }
  renderVetDaily();
  status.textContent = `사진자료실에서 ${saved}일에 ${added}장을 넣었습니다.` + (failed ? ` (저장 실패 ${failed}일 — 다시 누르면 빠진 것만 넣습니다)` : '');
}
