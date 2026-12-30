// ─── 약품 거래명세표 ─────────────────────────────────────────────────────────
// 농장에 약품을 전달할 때 주고받는 거래명세표 사진을 읽어(문자인식) 품목별로 목록을 만들고 저장한다.
//  · 사진 → 글자 읽기(tesseract.js, 브라우저 안에서 처리 — 사진이 외부 서버로 나가지 않는다)
//  · 읽은 글자에서 거래일·농장명·주소·전화·품목줄(품목-규격-구분 / 수량 / 단가 / 금액)을 뽑는다
//  · 전화번호·주소·농장명으로 등록된 농장을 찾아 그 농장 정보로 저장한다
//  · 저장 전에 반드시 사람이 확인·수정하는 화면을 거친다(문자인식은 틀릴 수 있다)
// 사진 원본은 necropsy-photos 버킷의 statements/ 아래에 둔다(다른 사진들과 같은 버킷·같은 권한).

const DST_BUCKET = 'necropsy-photos';
// 문자인식 도구는 처음 스캔할 때만 불러온다(앱을 켤 때마다 받지 않도록). 버전을 고정하고 무결성 값을 건다.
const DST_TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const DST_TESS_SRI = 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F';
const DST_TESS_WORKER = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js';
const DST_TESS_CORE = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1';
const DST_BASE_KINDS = ['보조', '처방', '반품'];

let dstQueue = [];          // 한 번에 여러 장 고르면 차례로 연다
let dstBalanceColumnWarned = false;
let dstState = null;        // 지금 편집 중인 명세표 { editingId, file, rotation, imagePath, parsed, runId, ... }
let dstViewId = null;
let dstWorker = null, dstWorkerPromise = null, dstTessPromise = null;
let dstProgressSink = null; // 문자인식 진행 상황을 보여줄 함수(작업자 하나를 여러 번 쓰므로 바꿔 끼운다)
const dstUrlCache = {};

function dstEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function dstToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dstWon(n) { return n == null || n === '' || isNaN(n) ? '-' : Number(n).toLocaleString() + '원'; }
// 앞에 -·−·△·▲가 붙거나 (괄호)로 싼 숫자는 마이너스(반품)로 읽는다.
function dstNum(v) {
  if (v == null) return null;
  const s = String(v).trim();
  const t = s.replace(/[^\d.]/g, '');
  if (!t) return null;
  const n = Number(t);
  if (isNaN(n)) return null;
  return /^[-−–△▲]|^\(.*\)$/.test(s) && n ? -n : n;
}

// ─── 반품 ─────────────────────────────────────────────────────────────────
// 반품 줄은 수량·금액을 마이너스(−)로 저장해 합계에서 빠지게 한다. 구분이나 품목명에 「반품」이 적혔는데
// 숫자가 플러스로 저장된 예전 기록도 화면·합계에서는 마이너스로 다룬다(단가는 늘 플러스).
const DST_RET_RE = /반\s*품/;
function dstIsReturn(it) {
  if (!it) return false;
  return DST_RET_RE.test(it.kind || '') || DST_RET_RE.test(it.name || '') || Number(it.qty) < 0 || Number(it.amount) < 0;
}
function dstNeg(v) { return v == null || v === '' || isNaN(v) ? v : -Math.abs(Number(v)); }
function dstQty(it) { const q = Number(it.qty) || 0; return dstIsReturn(it) ? -Math.abs(q) : q; }
function dstAmt(it) { const a = Number(it.amount) || 0; return dstIsReturn(it) ? -Math.abs(a) : a; }
function dstSignItem(it) {
  if (dstIsReturn(it)) {
    it.qty = dstNeg(it.qty);
    it.amount = dstNeg(it.amount);
    if (it.unitPrice != null && it.unitPrice !== '') it.unitPrice = Math.abs(Number(it.unitPrice));
  }
  return it;
}
function dstFmtQty(it) { return dstQty(it).toLocaleString(); }
function dstRetBadge(it) { return dstIsReturn(it) && !DST_RET_RE.test(it.kind || '') ? ' <span class="dst-ret-badge">반품</span>' : ''; }

// ─── 한글 자모 비교(문자인식이 비슷한 글자로 잘못 읽은 것을 바로잡는 데 쓴다) ──
const DST_CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const DST_JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const DST_JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
function dstJamo(s) {
  const out = [];
  for (const ch of String(s || '')) {
    const c = ch.charCodeAt(0) - 0xAC00;
    if (c >= 0 && c < 11172) {
      out.push(DST_CHO[Math.floor(c / 588)], DST_JUNG[Math.floor((c % 588) / 28)]);
      if (c % 28) out.push(DST_JONG[c % 28]);
    } else out.push(ch.toLowerCase());
  }
  return out;
}
function dstLev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function dstSim(a, b) {
  const A = dstJamo(String(a || '').replace(/\s+/g, '')), B = dstJamo(String(b || '').replace(/\s+/g, ''));
  if (!A.length && !B.length) return 1;
  return 1 - dstLev(A, B) / Math.max(A.length, B.length);
}

// ─── 이전에 저장한 명세표에서 배운 이름·규격·구분 ────────────────────────────
function dstHistoryItems() {
  const out = [];
  load('drugStatements').forEach(s => (s.items || []).forEach(it => out.push(it)));
  return out;
}
function dstKinds() {
  const set = new Set(DST_BASE_KINDS);
  dstHistoryItems().forEach(it => { if (it.kind) set.add(it.kind); });
  return [...set];
}
// 품목 이름 후보: 이전 명세표 → 처방전용 제품 → 등록 약품 순서(앞의 것을 우선한다).
function dstNameCandidates() {
  const seen = new Set(), out = [];
  const add = (n, src) => { const k = String(n || '').trim(); if (k && !seen.has(k)) { seen.add(k); out.push({ name: k, src }); } };
  dstHistoryItems().forEach(it => add(it.name, 'history'));
  load('rxProducts').forEach(p => add(p.name, 'rx'));
  load('drugs').forEach(d => add(d.name, 'drug'));
  return out;
}

// ─── 읽은 글자 → 명세표 항목 ────────────────────────────────────────────────
// 품목칸은 "비타포스칼-1L-보조"처럼 「품목-규격-구분」으로 적혀 있다. 문자인식은 L을 ㄴ·1·l로,
// 액을 맥으로 읽는 등 비슷한 글자로 틀리므로, 뽑은 뒤 등록 약품·이전 명세표와 견주어 바로잡는다.
function dstParseOcrText(text) {
  const raw = String(text || '');
  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const out = { date: '', printedName: '', address: '', phone: '', total: null, items: [] };

  const dm = raw.match(/(20\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/);
  if (dm) {
    const y = +dm[1], m = +dm[2], d = +dm[3];
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) out.date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const nameLine = lines.find(l => /귀\s*하/.test(l));
  if (nameLine) {
    const before = nameLine.split(/귀\s*하/)[0];
    const seg = before.split(/\s{2,}/).map(s => s.trim()).filter(Boolean).pop() || before.trim();
    out.printedName = seg.replace(/^[^가-힣A-Za-z0-9(]+/, '').replace(/[^가-힣A-Za-z0-9)]+$/, '');
  }

  // 공급자(우리 쪽) 정보가 적힌 줄은 농장 주소·전화로 잘못 잡지 않게 뺀다.
  const supplierRe = /대한가축약품|등록번호|등디번호|법인명|대표자|사업자|업\s*태|종\s*목/;
  for (const l of lines) {
    if (supplierRe.test(l)) continue;
    const am = l.match(/([가-힣]{1,6}(?:도|시|군|구)\s+(?:[가-힣0-9]+\s+){0,3}[가-힣0-9]*(?:로|길)\s*\d+(?:-\d+)?)/) ||
               l.match(/([가-힣]{1,6}(?:시|군)\s+(?:[가-힣]+\s+){0,3}[가-힣]+(?:리|동)\s*\d+(?:-\d+)?)/);
    if (am) { out.address = am[1].replace(/\s+/g, ' ').trim(); break; }
  }

  const pm = raw.match(/01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/);
  if (pm) {
    const d = pm[0].replace(/\D/g, '');
    out.phone = d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  }

  const tm = raw.match(/[\\₩￦W]\s*([-−△▲]?)\s*([\d,.]{4,})\s*원/);
  if (tm) out.total = dstNum(tm[1] + tm[2].replace(/[.,]\d{0,2}$/, '')) || null;
  if (out.total == null) {
    const sl = lines.find(l => /소\s*계|합\s*계/.test(l));
    if (sl) {
      const nums = (sl.match(/\d{1,3}(?:,\d{3})+/g) || []).map(dstNum).filter(Boolean);
      if (nums.length) out.total = Math.max(...nums);
    }
  }

  out.balance = dstParseBalance(lines, out.total);

  const kinds = dstKinds();
  const used = new Set();
  lines.forEach((l, i) => {
    if (used.has(i)) return;
    let it = dstParseItemLine(l, kinds);
    // 이름 줄과 숫자 줄이 떨어져 읽혔으면(표 선 때문에 흔하다) 아래쪽의 숫자만 있는 줄과 이어 붙여 본다.
    // 수량×단가=금액이 정확히 맞을 때만 붙인다(엉뚱한 숫자 줄과 붙지 않게).
    if (!it && dstLooksLikeItemName(l) && !/\d[\d,.]{3,}\s+\d[\d,.]{3,}/.test(l)) {
      for (let k = i + 1; k < Math.min(lines.length, i + 12); k++) {
        if (used.has(k) || /[가-힣]{2,}/.test(lines[k])) continue;
        const merged = dstParseItemLine(l + ' ' + lines[k], kinds);
        if (merged && !merged.warn && merged.qty * merged.unitPrice === merged.amount) { it = merged; used.add(k); break; }
      }
    }
    if (it) out.items.push(it);
  });
  out.items.forEach(it => {
    const fixed = dstCorrectName(it.name);
    if (fixed && fixed !== it.name) { it.ocrName = it.name; it.name = fixed; }
  });
  dstFixSpecs(out.items);
  return out;
}

// ─── 최종 잔액 ──────────────────────────────────────────────────────────────
// 명세표 아래쪽의 「전잔액 / 합계 / 입금 / 잔액」에서 「잔액」(총잔액·현잔액·금일잔액도) 값을 찾는다.
// 전잔액·이월잔액은 지난 잔액이라 뺀다. 여러 번 나오면 맨 아래 것을 최종 잔액으로 본다.
// 값이 같은 줄에 없고 바로 아래 줄에 칸 순서대로 숫자가 있으면(표 머리글만 있는 줄) 같은 순서의 숫자를 쓴다.
// 문자인식이 「액」을 「맥」으로, 「잔」을 「찬」으로 읽는 일이 있어 함께 받는다.
const DST_BAL_KEY_RE = /(전\s*일\s*|전\s*|저\s*|이\s*월\s*|前\s*)?[잔찬]\s*[액맥]|합\s*계|소\s*계|입\s*금|공\s*급\s*가\s*액|부\s*가\s*세|세\s*액/g;
const DST_BAL_NUM_RE = /[-−△▲]?\s*\(?\s*\d{1,3}(?:[,.]\d{3})+\s*\)?|[-−△▲]?\s*\b\d+\b/g;
function dstBalNum(t) { return dstNum(String(t).replace(/\s+/g, '').replace(/[.,](?=\d{3}(?:\D|$))/g, '')); }
// 대한가축약품 명세표는 「전잔액 / +현재액 / 입금액 / 미수잔액」 칸이 따로 있고, 문자인식은 「미수잔액」 글자만 읽고
// 숫자는 놓치는 일이 많다. 그래서 잔액 숫자를 바로 못 찾으면 전잔액 + 합계 − 입금으로 계산한다.
// 입금액을 못 읽었으면 계산한 값(입금 0으로 본 값)이 명세표 어딘가에 숫자로 찍혀 있을 때만 쓴다.
const DST_MONEY_RE = /\d{1,3}(?:[,.]\d{3})+/g;
function dstParseBalance(lines, total) {
  const direct = dstParseBalanceDirect(lines);
  if (direct != null) return direct;
  if (total == null || isNaN(total)) return null;
  let prev = null, pay = null;
  const nums = new Set();
  lines.forEach(l => {
    (l.match(DST_MONEY_RE) || []).forEach(t => nums.add(dstBalNum(t)));
    if (prev == null) {
      const m = l.match(/(?:전|저)\s*[잔찬]\s*[액맥]\s*[_:：\-|]?\s*(\d{1,3}(?:[,.]\d{3})+)/);
      if (m) prev = dstBalNum(m[1]);
    }
    if (pay == null) {
      const m = l.match(/입\s*금\s*액?\s*[_:：|]?\s*(\d{1,3}(?:[,.]\d{3})+|\d+)(?![\d,.])/);
      if (m) pay = dstBalNum(m[1]);
    }
  });
  if (prev == null) return dstParseBalanceByLayout(lines, total);
  const bal = prev + Number(total) - (pay || 0);
  return pay != null || nums.has(bal) ? bal : dstParseBalanceByLayout(lines, total);
}
// 칸 이름(전잔액·미수잔액)을 하나도 못 읽은 경우. 대한가축약품 명세표는 거래일 줄 오른쪽에 전잔액,
// 그 아래 상호 줄 오른쪽에 「전잔액+이번 합계」가 찍힌다(예: 「2026-11-26(목) 1.040.000」 →
// 「삼도농장 1.480.000」, 반품이면 「-665.000」 → 「-725.000」). 거래일 뒤 숫자를 전잔액으로 보고,
// 전잔액+합계와 똑같은 숫자가 명세표에 실제로 찍혀 있을 때만 그 값을 잔액으로 쓴다(우연히 맞을 일이 거의 없다).
// 입금이 있는 날은 이 값이 미수잔액과 다르므로, 입금 칸을 읽은 위의 계산이 먼저다.
function dstParseBalanceByLayout(lines, total) {
  if (total == null || isNaN(total)) return null;
  const signed = new Set();
  lines.forEach(l => (l.match(/[-−–]?\s*\d{1,3}(?:[,.]\d{3})+(?![\d,.])/g) || []).forEach(t => signed.add(dstBalNum(t))));
  for (const l of lines) {
    const m = l.match(/20\d{2}-\d{1,2}-\d{1,2}\s*\([^)]*\)\s+([-−–]?\s*\d{1,3}(?:[,.]\d{3})+|0)(?![\d,.])/);
    if (!m) continue;
    const prev = dstBalNum(m[1]);
    if (prev == null) continue;
    // 반품 명세표를 반품 처리 전에 저장해 합계가 +로 남은 경우(예: 아람농장 −60,000원)도 맞춰 본다.
    for (const t of Number(total) > 0 ? [Number(total), -Number(total)] : [Number(total)]) {
      if (signed.has(prev + t)) return prev + t;
    }
  }
  return null;
}
function dstParseBalanceDirect(lines) {
  let found = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const keys = [...l.matchAll(DST_BAL_KEY_RE)];
    keys.forEach((m, ki) => {
      if (!/[잔찬]\s*[액맥]/.test(m[0]) || m[1]) return; // 잔액이 아니거나 전잔액·이월잔액
      const after = l.slice(m.index + m[0].length, ki + 1 < keys.length ? keys[ki + 1].index : l.length);
      const nm = after.match(DST_BAL_NUM_RE);
      if (nm) { const v = dstBalNum(nm[0]); if (v != null) { found = v; return; } }
      const next = lines[i + 1] || '';
      const nums = (next.match(DST_BAL_NUM_RE) || []).map(dstBalNum).filter(v => v != null);
      if (!/\d/.test(l.replace(m[0], '')) && nums.length === keys.length) found = nums[ki];
    });
  }
  return found;
}
// 저장된 잔액이 없으면(잔액 기능 전에 저장한 명세표) 저장해 둔 인식 글자에서 읽는다 — 처음 읽은 판을 우선.
const dstBalanceCache = new WeakMap();
function dstBalanceOf(s) {
  if (!s) return null;
  if (s.balanceAmount != null) return s.balanceAmount;
  if (!s.ocrText) return null;
  if (dstBalanceCache.has(s)) return dstBalanceCache.get(s);
  const lines = String(s.ocrText).split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const v = dstParseBalance(lines, dstTotalOf(s));
  dstBalanceCache.set(s, v);
  return v;
}

// 품목 금액 합계가 명세표 합계와 맞고, 숫자를 고쳐 맞춘 줄이 없고, 전화번호가 온전하면 더 읽지 않는다.
function dstParsedComplete(p) {
  if (!p.items.length || p.total == null) return false;
  return dstSumItems(p.items) === p.total && p.items.every(it => !it.warn) && /^010-\d{4}-\d{4}$|^01[16789]-\d{3,4}-\d{4}$/.test(p.phone || '');
}
function dstItemQuality(it) {
  return (it.warn ? 0 : 4) + (/[A-Za-z]/.test(it.spec || '') ? 2 : it.spec ? 1 : 0) + (it.kind ? 1 : 0) +
    (dstNameCandidates().some(c => c.name === it.name) ? 2 : 0);
}
// 이름이 등록 약품 어디에도 없고 한글도 거의 없는 줄(「BAEHM-IL-HY」 같은 잘못 읽은 줄)
function dstDubious(it) {
  return !dstNameCandidates().some(c => c.name === it.name) && (String(it.name || '').match(/[가-힣]/g) || []).length < 2;
}
// 여러 방식으로 읽은 결과를 합친다. 같은 줄을 다르게 읽은 것(이름이 같거나, 엉터리 이름이지만 수량·금액이 같은 것)은
// 한 묶음으로 보고, 묶음마다 하나씩 골라 품목 금액 합계가 명세표 합계와 맞는 조합을 우선 고른다.
function dstCombineParsed(list) {
  const hangul = s => (String(s || '').match(/[가-힣]/g) || []).length;
  const goodPhone = p => /^010-\d{4}-\d{4}$|^01[16789]-\d{3,4}-\d{4}$/.test(p || '');
  const out = { date: '', printedName: '', address: '', phone: '', total: null, balance: null, items: [] };
  list.forEach(p => {
    if (out.balance == null && p.balance != null) out.balance = p.balance;
    if (!out.date && p.date) out.date = p.date;
    if (hangul(p.printedName) > hangul(out.printedName)) out.printedName = p.printedName;
    if (!out.address && p.address) out.address = p.address;
    if (!goodPhone(out.phone) && p.phone && (goodPhone(p.phone) || !out.phone)) out.phone = p.phone;
    if (out.total == null && p.total != null) out.total = p.total;
  });
  const groups = [];
  list.forEach((p, pi) => {
    const occ = {};
    p.items.forEach(it => {
      const n = occ[it.name] = (occ[it.name] || 0) + 1;
      let g = groups.find(x => x.occ === n && (x.name === it.name || dstSim(x.name, it.name) >= 0.6));
      if (!g) g = groups.find(x => x.variants.some(v => v.qty === it.qty && v.amount === it.amount) && (dstDubious(it) || x.variants.every(dstDubious)));
      if (!g) { g = { name: it.name, occ: n, variants: [], passes: new Set(), first: groups.length }; groups.push(g); }
      if (dstDubious({ name: g.name }) && !dstDubious(it)) g.name = it.name;
      g.passes.add(pi);
      const same = v => v.name === it.name && v.spec === it.spec && v.kind === it.kind && v.qty === it.qty && v.unitPrice === it.unitPrice && v.amount === it.amount;
      if (!g.variants.some(same)) g.variants.push({ ...it });
    });
  });
  groups.forEach(g => g.variants.sort((a, b) => dstItemQuality(b) - dstItemQuality(a)));
  let chosen = groups.map(g => g.variants[0]);
  if (out.total != null && groups.length) {
    // 엉터리 이름뿐인 묶음은 빼 볼 수 있다. 조합 수가 너무 많으면 묶음마다 가장 나은 것을 쓴다.
    const opts = groups.map(g => (g.variants.every(dstDubious) ? [...g.variants, null] : g.variants));
    const count = opts.reduce((t, o) => t * o.length, 1);
    if (count > 1 && count <= 4096) {
      let best = null;
      const pick = (i, acc) => {
        if (i === opts.length) {
          const items = acc.filter(Boolean);
          const sum = dstSumItems(items);
          const score = (sum === out.total ? 1000 : 0) + items.reduce((t, v) => t + dstItemQuality(v), 0) + items.length * 3;
          if (!best || score > best.score) best = { score, acc: acc.slice() };
          return;
        }
        opts[i].forEach(v => { acc.push(v); pick(i + 1, acc); acc.pop(); });
      };
      pick(0, []);
      chosen = best.acc;
    }
  }
  const order = it => groups.findIndex(g => g.variants.includes(it));
  // 순번은 1부터 빠짐없이 읽혔을 때만 믿는다('1'을 '7'로 읽으면 줄 순서가 뒤바뀐다). 아니면 읽은 줄 순서를 쓴다.
  const picked = chosen.filter(Boolean);
  const nos = picked.map(it => it.no).filter(n => n != null);
  const noOk = nos.length && new Set(nos).size === nos.length && Math.max(...nos) <= picked.length;
  out.items = picked.sort((a, b) =>
    (noOk && a.no != null && b.no != null && a.no !== b.no) ? a.no - b.no : groups[order(a)].first - groups[order(b)].first);
  dstFixSpecs(out.items);
  return out;
}

function dstNumTok(t) {
  let s = String(t).replace(/[.,]+$/, '');
  let neg = false;
  const pm = s.match(/^\((.+)\)$/);
  if (pm) { s = pm[1]; neg = true; }
  if (/^[-−–△▲]/.test(s)) { s = s.slice(1); neg = true; }
  const r = /^\d{1,3}(?:[,.]\d{3})+$/.test(s) ? { v: Number(s.replace(/[,.]/g, '')), wf: true }
    : /^\d+$/.test(s) ? { v: Number(s), wf: s.length <= 3 } : null;
  if (r) r.neg = neg;
  return r;
}

// 문자인식이 내놓는 전각 글자(Ｌ·１)와 단위 기호(㎏·㎖·ℓ)를 보통 글자로 바꾼다.
// (NFKC 정규화는 한글 자모 ㄴ까지 바꿔 버려서 필요한 글자만 직접 바꾼다.)
function dstAsciiUnits(t) {
  return String(t || '').replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/㎏/g, 'kg').replace(/㎖/g, 'ml').replace(/ℓ/g, 'L').replace(/㎎/g, 'mg').replace(/㎉/g, 'kcal').replace(/㎗/g, 'dl');
}
// 문자인식이 자주 헷갈리는 숫자(3↔8, 6↔8, 5↔6, 0↔8 …). 자릿수가 같고 헷갈리는 숫자만 두 자리 이내로 다르면 같은 값으로 본다.
const DST_DIGIT_PAIRS = new Set(['38', '83', '68', '86', '56', '65', '08', '80', '06', '60', '09', '90', '17', '71', '49', '94', '35', '53', '89', '98']);
function dstDigitsAlike(a, b) {
  const x = String(a), y = String(b);
  if (x === y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) {
    if (x[i] === y[i]) continue;
    if (!DST_DIGIT_PAIRS.has(x[i] + y[i]) || ++diff > 2) return false;
  }
  return true;
}
// 품목 이름만 있고 수량·단가·금액이 다른 줄로 떨어져 읽힌 줄인지(「1 비타포스칼-1-보조」처럼 번호나 「-」가 있는 줄)
function dstLooksLikeItemName(l) {
  if (/귀\s*하|농\s*장|주\s*소|사\s*업\s*장|상\s*호|등록|전\s*화|성\s*명|대표|거\s*래\s*일/.test(l)) return false;
  return /^\W*\d{1,2}\s*[가-힣]{2,}/.test(l) || /[가-힣]{2,}[^\s]*-[^\s]*/.test(l);
}

function dstParseItemLine(line, kinds) {
  let s = dstAsciiUnits(line).replace(/[|｜¦]/g, ' ').replace(/[“”"'`~_]/g, ' ').trim();
  // 「반품」 표시는 이름에 섞이지 않게 떼어 내고 기억해 둔다(그 줄은 마이너스로 저장).
  let ret = false;
  s = s.replace(/[\[(<]?\s*반\s*품\s*[\])>]?/g, () => { ret = true; return ' '; }).trim();
  if (/잔\s*액|합\s*계|소\s*계|입\s*금|금\s*액|등록번호|계좌|인수자|Page|감사|품\s*목|규\s*격/.test(s)) return null;
  // 「24 . 25,000」처럼 점·밑줄 같은 부스러기가 숫자 사이에 끼면 숫자 셋이 이어지지 않으므로 먼저 버린다.
  const toks = s.split(/\s+/).map(t => t.replace(/^[^0-9A-Za-z가-힣(\-−–△▲]+/, '')).filter(t => /[0-9A-Za-z가-힣]/.test(t));
  // 이름은 한글 두 글자 이상인 첫 토큰부터(앞에 붙은 「lo」 같은 영문 부스러기는 건너뛴다). 한글이 없으면 영문 이름.
  let start = toks.findIndex(t => (t.match(/[가-힣]/g) || []).length >= 2);
  if (start < 0) start = toks.findIndex(t => (t.match(/[A-Za-z]/g) || []).length >= 2);
  if (start < 0) return null;
  // 이름 뒤에서 숫자 셋(수량·단가·금액)이 연달아 나오는 곳을 찾는다. 수량×단가=금액이 맞는 곳을 우선한다.
  const wins = [];
  for (let j = start + 1; j + 2 < toks.length + 0; j++) {
    const a = dstNumTok(toks[j]), b = dstNumTok(toks[j + 1]), c = dstNumTok(toks[j + 2]);
    if (a && b && c) wins.push({ j, q: a, u: b, a: c });
  }
  if (!wins.length) return null;
  const win = wins.find(w => w.q.v * w.u.v === w.a.v) || wins.find(w => w.q.v > 0 && w.q.v <= 100000 && w.a.v >= w.u.v) || null;
  if (!win) return null;
  let qty = win.q.v, unit = win.u.v, amount = win.a.v, warn = '';
  if (qty * unit !== amount) {
    // 금액 숫자 하나를 헷갈려 읽었으면(300,000 → 800,000) 수량×단가로 금액을 맞춘다. 수량을 금액÷단가로 바꾸면
    // 수량이 엉뚱해진다(12 → 32).
    if (dstDigitsAlike(qty * unit, amount)) { amount = qty * unit; warn = '금액을 수량×단가로 맞췄습니다(숫자를 헷갈려 읽음)'; }
    else if (qty > 0 && amount % qty === 0 && (amount / qty) % 10 === 0) { unit = amount / qty; warn = '단가를 금액÷수량으로 맞췄습니다'; }
    else if (unit > 0 && amount % unit === 0 && amount / unit >= 1 && amount / unit <= 100000) { qty = amount / unit; warn = '수량을 금액÷단가로 맞췄습니다'; }
    else warn = '수량×단가가 금액과 다릅니다';
  }
  if (!(qty > 0) || qty > 100000) return null;
  if (win.q.neg || win.a.neg) ret = true;
  const full = toks.slice(start, win.j).join(' ').replace(/^\d+\s*(?=[가-힣])/, '');
  const sp = dstSplitName(full, kinds);
  if (DST_RET_RE.test(sp.kind)) ret = true;
  if (!sp.name || (sp.name.match(/[가-힣A-Za-z]/g) || []).length < 2) return null;
  // 줄 번호(「1」「2 |」)가 읽혔으면 기억해 둔다 — 여러 번 읽어 합칠 때 명세표 순서대로 줄을 세우는 데만 쓴다(저장 안 함).
  const noTok = toks.slice(0, start).reverse().find(t => /\d+$/.test(t));
  const no = noTok ? Number(noTok.match(/(\d+)$/)[1]) : null;
  return { name: sp.name, spec: sp.spec, kind: sp.kind || (ret ? '반품' : ''), qty: ret ? -qty : qty, unitPrice: unit, amount: ret ? -amount : amount, warn, no: no && no < 100 ? no : null };
}

function dstMatchKind(part, kinds) {
  for (const k of kinds) if (part === k) return { kind: k, rest: '' };
  for (const k of kinds) if (part.length > k.length && part.endsWith(k)) return { kind: k, rest: part.slice(0, -k.length) };
  let best = null;
  for (const k of kinds) {
    const sim = dstSim(part, k);
    if (sim >= 0.6 && (!best || sim > best.sim)) best = { kind: k, rest: '', sim };
  }
  if (best) return best;
  if (/^\d/.test(part)) {
    for (const k of kinds) {
      if (part.length <= k.length) continue;
      const sim = dstSim(part.slice(-k.length), k);
      if (sim >= 0.6 && (!best || sim > best.sim)) best = { kind: k, rest: part.slice(0, -k.length), sim };
    }
  }
  return best;
}

function dstSplitName(full, kinds) {
  const s = dstAsciiUnits(full).replace(/\s+/g, ' ').trim().replace(/^[^가-힣A-Za-z0-9]+/, '')
    // 「베타맥스05L」「베타맥스0-51L」 → 「베타맥스-0.5L」 (소수점을 놓치거나 -로 읽음)
    .replace(/([가-힣])0[-–.,]?([1-9])[1lI|]?L(?=$|[-–\s])/g, '$1-0.$2L')
    // 「베타맥스1L」처럼 이름과 규격이 붙어 읽힌 것을 뗀다
    .replace(/([가-힣])(\d+(?:\.\d+)?(?:L|ml|kg|g))(?=$|[-–\s])/g, '$1-$2');
  let parts = s.split(/\s*[-–—]\s*/).filter(Boolean);
  if (parts.length === 1 && /\s/.test(s)) parts = s.split(' ').filter(Boolean);
  let kind = '';
  if (parts.length >= 2) {
    const k = dstMatchKind(parts[parts.length - 1], kinds);
    if (k) { kind = k.kind; if (k.rest) parts[parts.length - 1] = k.rest; else parts.pop(); }
  }
  // 규격은 숫자로 시작하는 칸, 또는 숫자를 놓치고 단위만 남은 칸(「콜리틴액-L」)
  const si = parts.findIndex((p, i) => i > 0 && (/^\d/.test(p) || /^(?:L|l|ml|mL|kg|g)$/.test(p)));
  const name = (si === -1 ? parts : parts.slice(0, si)).join('-');
  const spec = si === -1 ? '' : parts.slice(si).join('-');
  return { name, spec: dstNormSpec(spec), kind };
}

function dstNormSpec(s) {
  let t = String(s || '').replace(/\s+/g, '');
  if (!t) return '';
  t = dstAsciiUnits(t);
  // 문자인식이 단위를 숫자·기호로 읽은 것을 되살린다(실제 명세표에서 나온 모양들).
  t = t.replace(/^0[-–.,]?([1-9])[1lI|]?L$/, '0.$1L')                 // 0-5L·05L·0-51L → 0.5L
    .replace(/^(\d+(?:\.\d+)?)[(<kK&][g9q6]$/, '$1kg')                // 10(6·10k9·1&9 → 10kg
    .replace(/^(\d{1,2})[6(][9g]$/, '$1kg')                           // 1069 → 10kg
    .replace(/^(\d{2,4})(?:0!|m[lI1!|]|rn[lI1!|])$/, (m, n) => (Number(n) >= 50 ? n + 'ml' : m)) // 5000!·500mI → 500ml
    .replace(/(\d)[ㄴlI|\][!]$/, '$1L')
    .replace(/(\d)(?:ml|mL|ML|Ml)$/, '$1ml')
    .replace(/(\d)(?:kg|KG|Kg|kG)$/, '$1kg')
    .replace(/(\d)G$/, '$1g')
    .replace(/^l$/, 'L');
  return t;
}
// 문자인식이 L을 1로 읽거나(1L → 11) 아예 빠뜨린(1L → 1) 규격을, 같은 명세표의 다른 줄·이전 명세표에서
// 쓰인 규격과 견주어 되살린다.
function dstSpecKey(s) { return String(s || '').replace(/[LlIㄴ|]/g, '1'); }
function dstFixSpecs(items) {
  const hist = dstHistoryItems();
  items.forEach(it => {
    // 숫자를 놓치고 단위만 남았으면(「L」) 같은 이름의 이전 규격 중 그 단위로 끝나는 것을 쓴다.
    if (/^(?:L|ml|mL|kg|g)$/.test(it.spec || '')) {
      const unit = it.spec.toLowerCase();
      const pool = [...hist.filter(h => h.name && dstSim(h.name, it.name) >= 0.8).map(h => h.spec),
        ...load('rxProducts').filter(p => p.name === it.name).map(p => p.dose_amount)];
      const hit = pool.find(k => k && /^\d/.test(k) && String(k).toLowerCase().endsWith(unit));
      it.spec = hit || (unit === 'l' ? '1L' : it.spec);
      return;
    }
    if (!/^\d+(?:\.\d+)?$/.test(it.spec || '')) return;
    const sameName = hist.filter(h => h.name && dstSim(h.name, it.name) >= 0.8).map(h => h.spec);
    const rxSpec = load('rxProducts').filter(p => p.name === it.name).map(p => p.dose_amount);
    const pools = [sameName, rxSpec, items.map(o => o.spec), hist.map(h => h.spec)];
    for (let pi = 0; pi < pools.length; pi++) {
      const withUnit = pools[pi].filter(k => k && /[A-Za-z]/.test(k));
      let hit = withUnit.find(k => k.replace(/[^\d.]/g, '') === it.spec) || withUnit.find(k => dstSpecKey(k) === it.spec);
      // 같은 약품의 이전 규격이면 단위가 숫자 한두 개로 읽힌 것도 받는다(10kg → 100·1069, 500ml → 5000).
      if (!hit && pi < 2) hit = withUnit.find(k => { const d = k.replace(/[^\d.]/g, ''); return d && it.spec !== d && it.spec.startsWith(d) && it.spec.length - d.length <= 2; });
      if (hit) { it.spec = hit; return; }
    }
  });
}
function dstCorrectName(name) {
  const n = String(name || '').trim();
  if (!n) return n;
  const cands = dstNameCandidates();
  if (cands.some(c => c.name === n)) return n;
  let best = null;
  cands.forEach(c => {
    const bare = c.name.replace(/^[A-Za-z]{1,4}[-\s]/, '');
    const sim = Math.max(dstSim(n, c.name), dstSim(n, bare));
    const need = [...bare].length <= 3 ? 0.8 : 0.72;
    if (sim >= need && (!best || sim > best.sim + 1e-9)) best = { name: c.name, sim };
  });
  return best ? best.name : n;
}

// ─── 등록 농장 찾기 ─────────────────────────────────────────────────────────
// 전화번호가 가장 확실하고(같은 농장명이 여럿이어도 갈린다), 그다음 도로명·건물번호, 농장명 순으로 점수를 매긴다.
function dstMatchFarms(parsed, text) {
  const raw = String(text || '');
  const phones = new Set((raw.match(/0\d{1,2}[-.\s)]*\d{3,4}[-.\s]*\d{4}/g) || []).map(p => p.replace(/\D/g, '')));
  if (parsed.phone) phones.add(parsed.phone.replace(/\D/g, ''));
  const supplierRe = /대한가축약품|등록번호|등디번호|법인명|대표자|사업자/;
  const addrText = parsed.address || raw.split(/\r?\n/).filter(l => !supplierRe.test(l)).join(' ');
  const addrNS = addrText.replace(/\s+/g, '');
  const printed = String(parsed.printedName || '');
  const printedNS = printed.replace(/\s+/g, '');
  const printedBase = printed.replace(/\([^)]*\)?/g, '').replace(/\s+/g, '');
  const rawNS = raw.replace(/\s+/g, '');
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return load('farms').map(f => {
    let score = 0; const why = [];
    const fp = String(f.phone || '').split(/[,/;]|\s{2,}/).map(p => p.replace(/\D/g, '')).filter(p => p.length >= 9);
    if (fp.some(p => phones.has(p))) { score += 50; why.push('전화번호'); }
    else if (fp.some(p => [...phones].some(q => q.length >= 9 && dstLev([...p], [...q]) <= 1))) { score += 35; why.push('전화번호(한 자리 다름)'); }
    const addr = String(f.address || '').replace(/(로|길)(\d)/g, '$1 $2');
    const toks = addr.split(/\s+/).filter(Boolean);
    let roadHit = false, addrHits = 0;
    toks.forEach((t, i) => {
      if (/(로|길)$/.test(t) && t.length >= 3) {
        if (addrNS.includes(t)) { score += 20; roadHit = true; why.push('도로명'); }
        const b = toks[i + 1];
        if (b && /^\d+(?:-\d+)?$/.test(b) && new RegExp(`(^|[^\\d-])${escRe(b)}($|[^\\d-])`).test(addrText)) {
          score += roadHit ? 20 : 15; why.push('건물번호');
        }
      } else if (/(시|군|구|읍|면|동|리)$/.test(t) && t.length >= 2 && addrHits < 2 && addrNS.includes(t)) {
        score += 5; addrHits++;
      }
    });
    const fname = String(f.name || '').replace(/\s+/g, '');
    if (fname) {
      if ((printedNS && printedNS.includes(fname)) || (!printedNS && rawNS.includes(fname))) { score += 20; why.push('농장명'); }
      else if (printedBase && dstSim(printedBase, fname) >= 0.75) { score += 12; why.push('농장명(비슷)'); }
    }
    const owner = String(f.owner || '').replace(/\s+/g, '');
    if (owner.length >= 2 && rawNS.includes(owner)) { score += 10; why.push('농장주'); }
    return { farm: f, score, why: [...new Set(why)] };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score);
}

// ─── 문자인식 ───────────────────────────────────────────────────────────────
function dstLoadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (dstTessPromise) return dstTessPromise;
  dstTessPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = DST_TESS_URL; s.integrity = DST_TESS_SRI; s.crossOrigin = 'anonymous';
    s.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('문자인식 도구를 불러오지 못했습니다.')));
    s.onerror = () => { dstTessPromise = null; s.remove(); reject(new Error('문자인식 도구를 불러오지 못했습니다. 인터넷 연결을 확인하세요.')); };
    document.head.appendChild(s);
  });
  return dstTessPromise;
}
const DST_STATUS_KO = {
  'loading tesseract core': '문자인식 엔진 내려받는 중',
  'initializing tesseract': '문자인식 엔진 준비 중',
  'initialized tesseract': '문자인식 엔진 준비 중',
  'loading language traineddata': '한글·영문 글자 자료 내려받는 중(처음 한 번만)',
  'loading language traineddata (from cache)': '글자 자료 불러오는 중',
  'initializing api': '준비 중',
  'initialized api': '준비 중',
  'recognizing text': '글자 읽는 중',
};
async function dstGetWorker() {
  if (dstWorker) return dstWorker;
  if (dstWorkerPromise) return dstWorkerPromise;
  dstWorkerPromise = (async () => {
    const T = await dstLoadTesseract();
    const w = await T.createWorker(['kor', 'eng'], 1, {
      workerPath: DST_TESS_WORKER,
      corePath: DST_TESS_CORE,
      logger: m => { if (dstProgressSink) dstProgressSink(m); },
    });
    await w.setParameters({ preserve_interword_spaces: '1' });
    dstWorker = w;
    return w;
  })();
  try { return await dstWorkerPromise; }
  catch (e) { dstWorkerPromise = null; throw e; }
}

// 사진을 rotation(0/90/180/270)만큼 돌려 긴 변이 maxDim 이하가 되게(minDim 미만이면 키워서) 캔버스에 그린다.
function dstDrawRotated(bmp, rotation, maxDim, minDim = 0) {
  const r = ((rotation % 360) + 360) % 360;
  const sw = bmp.width, sh = bmp.height;
  const long = Math.max(sw, sh);
  let scale = Math.min(1, maxDim / long);
  if (minDim && long < minDim) scale = Math.min(2, minDim / long);
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  const c = document.createElement('canvas');
  c.width = r % 180 ? h : w; c.height = r % 180 ? w : h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(r * Math.PI / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  return c;
}

// 사진이 조금 기울어 있으면 줄이 비스듬해져 글자를 놓친다. 작게 줄인 사진을 -5°~5° 돌려 보며
// 가로줄(표 선·글자 줄)이 가장 또렷하게 모이는 각도를 찾는다. base(0/90)만큼 먼저 돌려 볼 수도 있다.
function dstLineProfile(src, base = 0, maxW = 700) {
  const sw = base % 180 ? src.height : src.width, sh = base % 180 ? src.width : src.height;
  const W = Math.min(maxW, sw), s = W / sw, H = Math.max(1, Math.round(sh * s));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const dw = base % 180 ? H : W, dh = base % 180 ? W : H;
  let best = 0, bestScore = -1;
  for (let a = -5; a <= 5.001; a += 0.25) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2); ctx.rotate((base + a) * Math.PI / 180);
    ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
    const d = ctx.getImageData(0, 0, W, H).data;
    let prev = 0, score = 0;
    for (let y = 0; y < H; y++) {
      let sum = 0;
      for (let x = 0, i = y * W * 4; x < W; x++, i += 4) {
        if (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 140) sum++;
      }
      if (y) score += (sum - prev) * (sum - prev);
      prev = sum;
    }
    score /= H * W * W;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return { angle: best, score: bestScore };
}
function dstEstimateSkew(src) { return dstLineProfile(src, 0).angle; }
// 가로로 긴 명세표를 휴대폰을 세워 찍으면 사진 속 글자 줄이 세로로 선다. 그대로 둔 것과 90° 돌린 것 중
// 가로 줄이 더 또렷하게 모이는 쪽을 고른다(조금 기운 사진도 각도를 맞춰 본 뒤 견준다).
// 90°인지 270°인지는 알 수 없어서 하나로 읽어 보고 안 되면 반대로 읽는다.
function dstLooksSideways(src) {
  const a = dstLineProfile(src, 0, 500), b = dstLineProfile(src, 90, 500);
  return b.score > a.score * 1.2;
}
// 사진 방향 고르기: 작게 줄인 사진을 0·90·270·180°로 돌려 빠르게 읽어 보고, 명세표 낱말(거래·명세표·품목·
// 수량·단가·금액·합계·귀하·잔액…)과 또렷한 한글이 가장 많이 나오는 방향을 고른다. 줄 모양(dstLooksSideways)은
// 어느 방향부터 볼지 정하는 데만 쓴다 — 표 세로선이 많은 명세표는 줄 모양만으로는 방향을 자주 틀렸다.
const DST_ORIENT_WORDS = /거\s*래|명\s*세|품\s*목|수\s*량|단\s*가|금\s*액|합\s*계|귀\s*하|잔\s*액|규\s*격|공\s*급|계\s*좌|등\s*록\s*번\s*호/g;
function dstOrientWords(text) { return (String(text || '').match(DST_ORIENT_WORDS) || []).length; }
function dstOrientScore(data) {
  const hangul = (String(data.text || '').match(/[가-힣]/g) || []).length;
  return dstOrientWords(data.text) * 40 + hangul * Math.max(0, (data.confidence || 0) - 30) / 70;
}
async function dstDetectRotation(blob, worker, alive) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  let small;
  try { small = dstDrawRotated(bmp, 0, 1600, 1200); } finally { bmp.close?.(); }
  const order = dstLooksSideways(small) ? [90, 270, 0, 180] : [0, 90, 270, 180];
  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  const tried = [];
  for (const rot of order) {
    if (!alive()) return null;
    const { data } = await worker.recognize(dstBinarize(dstDrawRotated(small, rot, 1600)));
    tried.push({ rot, score: dstOrientScore(data), words: dstOrientWords(data.text) });
    // 명세표 낱말을 넉넉히 읽었으면 그 방향이 맞다 — 나머지 방향은 읽지 않는다.
    if (tried[tried.length - 1].words >= 4) break;
  }
  tried.sort((a, b) => b.score - a.score);
  // 문자인식은 시계방향으로 90° 누운 글자도 세로쓰기로 보고 읽어 버린다. 그래서 거꾸로 찍힌 사진은 270°로
  // 돌려도 읽혀서, 사진이 옆으로 누운 채 저장된다. 고른 방향에서 글자 줄이 아직 세로로 서 있으면
  // 90°를 더 돌린 쪽(덜 돌린 쪽)을 읽어 보고, 그쪽도 잘 읽히면 그 방향을 쓴다.
  const top = tried[0];
  if (top && top.words >= 2 && dstLooksSideways(dstDrawRotated(small, top.rot, 800))) {
    for (const rot of [(top.rot + 270) % 360, (top.rot + 90) % 360]) {
      if (!alive()) return null;
      let t = tried.find(x => x.rot === rot);
      if (!t) {
        const { data } = await worker.recognize(dstBinarize(dstDrawRotated(small, rot, 1600)));
        t = { rot, score: dstOrientScore(data), words: dstOrientWords(data.text) };
        tried.push(t);
      }
      if (t.words >= Math.max(2, Math.ceil(top.words * 0.5)) && !dstLooksSideways(dstDrawRotated(small, rot, 800))) {
        return [t, ...tried.filter(x => x !== t).sort((a, b) => b.score - a.score)];
      }
    }
  }
  return tried;
}
function dstRotateBy(src, deg) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2); ctx.rotate(deg * Math.PI / 180); ctx.translate(-c.width / 2, -c.height / 2);
  ctx.drawImage(src, 0, 0);
  return c;
}

// 글자만 남기기: 색 있는 도장·볼펜 자국 지우기 → 흑백(오츠 임계값) → 표의 긴 가로·세로선 지우기.
// 표 선이 붙어 있으면 첫 품목 줄을 통째로 놓치는 일이 잦아서 선을 지운 판이 가장 잘 읽혔다.
function dstBinarize(src) {
  const w = src.width, h = src.height;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const g = new Uint8Array(w * h);
  const hist = new Float64Array(256);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2];
    const spread = Math.max(r, gg, b) - Math.min(r, gg, b);
    const v = spread > 45 ? 255 : Math.round(r * 0.299 + gg * 0.587 + b * 0.114);
    g[p] = v; hist[v]++;
  }
  const tot = w * h; let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let wb = 0, sb = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wb += hist[t]; if (!wb) continue;
    const wf = tot - wb; if (!wf) break;
    sb += t * hist[t];
    const mb = sb / wb, mf = (sumAll - sb) / wf;
    const v = wb * wf * (mb - mf) * (mb - mf);
    if (v > best) { best = v; th = t; }
  }
  const dark = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) dark[p] = g[p] < th ? 1 : 0;
  const minH = Math.max(60, Math.floor(w / 25)), minV = Math.max(45, Math.floor(h / 30));
  const line = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w; let x = 0;
    while (x < w) {
      if (!dark[row + x]) { x++; continue; }
      let e = x; while (e < w && dark[row + e]) e++;
      if (e - x >= minH) line.fill(1, row + x, row + e);
      x = e;
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!dark[y * w + x]) { y++; continue; }
      let e = y; while (e < h && dark[e * w + x]) e++;
      if (e - y >= minV) for (let k = y; k < e; k++) line[k * w + x] = 1;
      y = e;
    }
  }
  const out = ctx.createImageData(w, h), o = out.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const isLine = line[p] || (x > 0 && line[p - 1]) || (x < w - 1 && line[p + 1]) || (y > 0 && line[p - w]) || (y < h - 1 && line[p + w]);
      const v = dark[p] && !isLine ? 0 : 255;
      const i = p * 4; o[i] = o[i + 1] = o[i + 2] = v; o[i + 3] = 255;
    }
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(out, 0, 0);
  return c;
}

async function dstPrepareForOcr(blob, rotation) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    let c = dstDrawRotated(bmp, rotation, 2600, 2000);
    const skew = dstEstimateSkew(c);
    if (Math.abs(skew) >= 0.3) c = dstRotateBy(c, skew);
    // color: 기울기만 바로잡은 원본(PaddleOCR용), canvas: 흑백·표 선 지운 판(Tesseract용, 처음 쓸 때 만든다)
    let bin = null;
    return { color: c, get canvas() { return bin || (bin = dstBinarize(c)); }, skew };
  } finally { bmp.close?.(); }
}

// ─── PaddleOCR(새 엔진) 연결 ─────────────────────────────────────────────────
// js/paddleOcr.js의 PP-OCR 한국어 모델로 먼저 읽고, 품목 합계가 맞지 않을 때만 Tesseract로 더 읽어 합친다.
// 새 엔진을 못 불러오면(오래된 브라우저·내려받기 실패) 예전처럼 Tesseract만 쓴다.
async function dstGetPaddle(onStatus) {
  if (typeof ppocrGetEngine !== 'function') return null;
  try {
    return await ppocrGetEngine(p => {
      if (!onStatus) return;
      if (p.stage === 'download') onStatus(`새 문자인식 엔진(PaddleOCR) 내려받는 중 ${Math.round(p.pct * 100)}%`, true);
      else if (p.stage === 'cache') onStatus('새 문자인식 엔진(PaddleOCR) 불러오는 중', false);
      else onStatus('새 문자인식 엔진(PaddleOCR) 준비 중', false);
    });
  } catch (e) {
    console.warn('PaddleOCR 사용 불가 — Tesseract로 읽습니다:', e);
    return null;
  }
}
// PaddleOCR로 방향 고르기. Tesseract와 달리 세로로 선 글자 상자는 아예 읽지 않으므로 옆으로 누운 방향을
// 정답으로 착각하지 않는다. 명세표 낱말이 넉넉히 읽힌 방향에서 멈춘다.
async function dstDetectRotationPaddle(blob, alive) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  let small;
  try { small = dstDrawRotated(bmp, 0, 1400, 1000); } finally { bmp.close?.(); }
  const order = dstLooksSideways(small) ? [90, 270, 0, 180] : [0, 180, 90, 270];
  const tried = [];
  for (const rot of order) {
    if (!alive()) return null;
    const data = await ppocrRecognizeCanvas(dstDrawRotated(small, rot, 1400), { maxSide: 1408 });
    tried.push({ rot, score: dstOrientScore(data), words: dstOrientWords(data.text) });
    if (tried[tried.length - 1].words >= 4) break;
  }
  return tried.sort((a, b) => b.score - a.score);
}

// ─── 목록 화면 ─────────────────────────────────────────────────────────────
function dstFarmOf(s) {
  const f = s.farmId ? load('farms').find(x => x.id === s.farmId) : null;
  return {
    name: f?.name || s.farmName || s.printedFarmName || '(농장 미지정)',
    owner: f?.owner || s.owner || '',
    address: f?.address || s.address || '',
    phone: f?.phone || s.phone || '',
    linked: !!f,
  };
}
function dstItemLabel(it) { return [it.name, it.spec].filter(Boolean).join(' '); }
function dstSumItems(items) { return (items || []).reduce((t, it) => t + dstAmt(it), 0); }
function dstTotalOf(s) { return s.totalAmount != null ? s.totalAmount : dstSumItems(s.items); }

function dstMatched() {
  const fq = (document.getElementById('dst-farm-q')?.value || '').trim();
  const dq = (document.getElementById('dst-drug-q')?.value || '').trim();
  return load('drugStatements').filter(s => {
    if (fq) {
      const f = dstFarmOf(s);
      if (!farmSearchMatch(`${f.name} ${f.owner} ${f.address} ${s.printedFarmName || ''} ${s.farmName || ''}`, fq)) return false;
    }
    if (dq && !(s.items || []).some(it => dstItemMatch(it, dq))) return false;
    return true;
  }).sort((a, b) => (b.tradeDate || '').localeCompare(a.tradeDate || '') || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}
function dstItemMatch(it, q) {
  return farmSearchMatch(`${it.name || ''} ${it.spec || ''}`, q) || farmSearchMatch(it.name || '', q) || (it.kind && farmSearchMatch(it.kind, q));
}
function dstPeriodFrom() { return periodFromMonths(document.getElementById('dst-period')?.value); }
function showAllDstPeriod() {
  const sel = document.getElementById('dst-period');
  if (sel) sel.value = '';
  renderDrugStatements();
}

function renderDrugStatements() {
  const tbody = document.getElementById('dst-tbody');
  if (!tbody) return;
  const matched = dstMatched();
  const from = dstPeriodFrom();
  const list = matched.filter(s => !from || !s.tradeDate || s.tradeDate >= from);
  const hidden = matched.length - list.length;
  const dq = (document.getElementById('dst-drug-q')?.value || '').trim();

  const note = document.getElementById('dst-period-note');
  if (note) {
    note.style.display = hidden ? '' : 'none';
    note.innerHTML = hidden ? `선택한 기간보다 이전 명세표 <strong>${hidden}건</strong>은 감춰져 있습니다. <a href="#" onclick="showAllDstPeriod(); return false;">전체 기간 보기</a>` : '';
  }
  const sum = document.getElementById('dst-summary');
  if (sum) {
    const total = list.reduce((t, s) => t + (Number(dstTotalOf(s)) || 0), 0);
    const farms = new Set(list.map(s => s.farmId || s.farmName)).size;
    // 한 농장만 보이면(농장 검색) 가장 최근 명세표의 잔액을 그 농장의 최종 잔액으로 보여 준다.
    let bal = '';
    if (farms === 1) {
      const last = list.find(s => dstBalanceOf(s) != null);
      bal = last ? ` · <strong class="dst-balance-sum">최종 잔액 ${dstWon(dstBalanceOf(last))}</strong> <span style="font-size:11px">(${dstEsc(last.tradeDate || '')} 명세표)</span>`
        : ' · 최종 잔액: 명세표에서 잔액을 읽지 못했습니다';
    }
    sum.innerHTML = list.length ? `— ${list.length}건 · 농장 ${farms}곳 · 합계 ${dstWon(total)}${bal}` : '';
  }

  renderDstDrugCard(list, dq);
  renderDstBalanceCard();

  const empty = document.getElementById('dst-empty');
  if (!list.length) {
    tbody.innerHTML = '';
    empty.style.display = '';
    const p = empty.querySelector('p');
    const anyFilter = (document.getElementById('dst-farm-q')?.value || '').trim() || dq;
    if (p) p.innerHTML = !load('drugStatements').length
      ? '저장한 거래명세표가 없습니다. 위의 「📷 명세표 스캔」으로 명세표 사진을 고르면 품목을 읽어 목록을 만들어 줍니다.<br>(PC에서는 이 화면에 사진을 끌어다 놓거나 Ctrl+V로 붙여넣어도 됩니다.)'
      : hidden ? '선택한 기간에는 맞는 명세표가 없습니다. 위의 "전체 기간 보기"를 누르면 이전 기록이 나옵니다.'
      : anyFilter ? '검색어에 맞는 명세표가 없습니다.' : '명세표가 없습니다.';
    return;
  }
  empty.style.display = 'none';
  tbody.innerHTML = list.map(s => {
    const f = dstFarmOf(s);
    const items = s.items || [];
    const shown = dq ? items.filter(it => dstItemMatch(it, dq)) : items;
    const rest = items.length - Math.min(shown.length, 3);
    const itemsHtml = shown.slice(0, 3).map(it => `${dstEsc(dstItemLabel(it))}${it.kind ? ` <span class="${DST_RET_RE.test(it.kind) ? 'dst-ret' : 'text-muted'}">${dstEsc(it.kind)}</span>` : ''}${dstRetBadge(it)} ×<span class="${dstIsReturn(it) ? 'dst-ret' : ''}">${dstEsc(dstFmtQty(it))}</span>`).join('<br>') +
      (rest > 0 ? `<div class="text-muted" style="font-size:11px">${dq ? '그 밖의 품목' : '외'} ${rest}건</div>` : '');
    const mismatch = s.totalAmount != null && items.length && dstSumItems(items) !== Number(s.totalAmount);
    return `<tr class="row-click" data-id="${s.id}" onclick="openDrugStatementView('${s.id}')">
      <td>${dstEsc(s.tradeDate || '-')}</td>
      <td><strong>${dstEsc(f.name)}</strong><div style="font-size:11px;color:var(--text-secondary)">${dstEsc(f.owner)}${f.linked ? '' : ' <span class="badge badge-amber">미등록</span>'}</div></td>
      <td style="font-size:12px">${itemsHtml || '<span class="text-muted">품목 없음</span>'}</td>
      <td style="text-align:right;white-space:nowrap">${dstWon(dstTotalOf(s))}${mismatch ? ' <span title="품목 금액 합계와 다릅니다" class="dst-warn">⚠</span>' : ''}</td>
      <td style="text-align:right;white-space:nowrap">${dstBalanceOf(s) != null ? dstWon(dstBalanceOf(s)) : '<span class="text-muted">-</span>'}</td>
      <td style="text-align:center">${dstPhotoIcon(s)}</td>
    </tr>`;
  }).join('');
}

// ─── 농장별 미수잔액 ──────────────────────────────────────────────────────────
// 명세표마다 적힌 최종(미수)잔액을 농장별로 묶어, 가장 최근 명세표의 잔액을 그 농장의 현재 잔액으로
// 보여 주고 줄을 누르면 명세표가 쌓인 순서대로 잔액이 어떻게 바뀌었는지 펼친다.
// 잔액은 "지금 남은 외상"이라 기간 선택과 약품 검색은 따르지 않고 농장 검색만 따른다
// (최근 3개월만 보면 그보다 앞선 마지막 잔액이 빠져 0처럼 보이기 때문).
const dstBalanceOpen = new Set();
function dstToggleBalanceFarm(key) {
  if (dstBalanceOpen.has(key)) dstBalanceOpen.delete(key); else dstBalanceOpen.add(key);
  renderDstBalanceCard();
}
function dstBalanceGroups() {
  const fq = (document.getElementById('dst-farm-q')?.value || '').trim();
  const groups = new Map();
  load('drugStatements').forEach(s => {
    const f = dstFarmOf(s);
    if (fq && !farmSearchMatch(`${f.name} ${f.owner} ${f.address} ${s.printedFarmName || ''} ${s.farmName || ''}`, fq)) return;
    const key = s.farmId || `name:${f.name}`;
    if (!groups.has(key)) groups.set(key, { key, farm: f, list: [] });
    groups.get(key).list.push(s);
  });
  return [...groups.values()].map(g => {
    // 오래된 것부터: 거래일 → 저장 순
    g.list.sort((a, b) => (a.tradeDate || '').localeCompare(b.tradeDate || '') || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    const withBal = g.list.filter(s => dstBalanceOf(s) != null);
    g.last = withBal[withBal.length - 1] || null;
    g.prev = withBal[withBal.length - 2] || null;
    g.balance = g.last ? Number(dstBalanceOf(g.last)) : null;
    g.unknown = g.list.length - withBal.length;
    g.lastTrade = g.list[g.list.length - 1]?.tradeDate || '';
    return g;
  }).sort((a, b) => (b.balance ?? -Infinity) - (a.balance ?? -Infinity) || a.farm.name.localeCompare(b.farm.name, 'ko'));
}
function renderDstBalanceCard() {
  const card = document.getElementById('dst-balance-card');
  if (!card) return;
  const all = load('drugStatements');
  if (!all.length) { card.style.display = 'none'; return; }
  card.style.display = '';
  const groups = dstBalanceGroups();
  const known = groups.filter(g => g.balance != null);
  const total = known.reduce((t, g) => t + g.balance, 0);
  const sum = document.getElementById('dst-balance-summary');
  if (sum) sum.innerHTML = groups.length
    ? `— 농장 ${known.length}곳 합계 <strong class="dst-balance-sum">${dstWon(total)}</strong>${groups.length > known.length ? ` · 잔액 미확인 ${groups.length - known.length}곳` : ''}`
    : '';
  const body = document.getElementById('dst-balance-body');
  if (!groups.length) { body.innerHTML = '<div class="text-muted" style="padding:8px 0">검색한 농장의 명세표가 없습니다.</div>'; return; }
  const diffHtml = d => d == null || d === 0 ? '<span class="text-muted">-</span>'
    : `<span class="${d > 0 ? 'dst-bal-up' : 'dst-bal-down'}">${d > 0 ? '▲' : '▼'} ${dstWon(Math.abs(d))}</span>`;
  const rows = groups.map(g => {
    const open = dstBalanceOpen.has(g.key);
    const d = g.prev ? g.balance - Number(dstBalanceOf(g.prev)) : null;
    const keyArg = String(g.key).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
    let html = `<tr class="row-click" onclick="dstToggleBalanceFarm('${keyArg}')">
      <td><span class="dst-bal-caret">${open ? '▾' : '▸'}</span> <strong>${dstEsc(g.farm.name)}</strong><div style="font-size:11px;color:var(--text-secondary)">${dstEsc(g.farm.owner)}${g.farm.linked ? '' : ' <span class="badge badge-amber">미등록</span>'}</div></td>
      <td style="text-align:right;white-space:nowrap">${g.balance != null ? `<strong>${dstWon(g.balance)}</strong>` : '<span class="text-muted">잔액 미확인</span>'}</td>
      <td style="white-space:nowrap">${g.last ? dstEsc(g.last.tradeDate || '-') : '-'}</td>
      <td style="text-align:right;white-space:nowrap">${diffHtml(d)}</td>
      <td style="text-align:right">${g.list.length}건${g.unknown ? `<div class="text-muted" style="font-size:11px">잔액 없음 ${g.unknown}</div>` : ''}</td>
    </tr>`;
    if (open) {
      let before = null;
      const hist = g.list.map(s => {
        const b = dstBalanceOf(s);
        const dd = b != null && before != null ? Number(b) - before : null;
        if (b != null) before = Number(b);
        return `<tr class="row-click dst-bal-hist" onclick="openDrugStatementView('${s.id}')">
          <td style="padding-left:28px">${dstEsc(s.tradeDate || '-')}</td>
          <td style="text-align:right">${b != null ? dstWon(b) : '<span class="text-muted" title="명세표 「수정」에서 잔액을 적을 수 있습니다">-</span>'}</td>
          <td class="text-muted" style="font-size:12px">거래 ${dstWon(dstTotalOf(s))}</td>
          <td style="text-align:right">${diffHtml(dd)}</td>
          <td style="text-align:center">${dstPhotoIcon(s)}</td>
        </tr>`;
      }).reverse().join(''); // 최근 것이 위로
      html += hist;
    }
    return html;
  }).join('');
  body.innerHTML = `<div class="tbl-wrap"><table>
    <thead><tr><th>농장</th><th style="text-align:right">미수잔액</th><th>기준 명세표</th><th style="text-align:right">직전 대비</th><th style="text-align:right">명세표</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <div class="text-muted" style="font-size:11px;margin-top:6px">농장을 누르면 명세표별 잔액 이력이 펼쳐집니다(이력 줄을 누르면 명세표를 엽니다). 잔액은 각 농장의 가장 최근 명세표에 적힌 미수잔액이며, 기간 선택과 관계없이 전체 명세표로 계산합니다.${known.length < groups.length ? ' 「잔액 미확인」 농장은 명세표에서 잔액을 읽지 못한 경우로, 명세표를 열어 「수정」에서 잔액을 적으면 나옵니다.' : ''}</div>`;
}

// 약품으로 검색하면 그 약품이 어느 농장에 얼마나 나갔는지 묶어서 보여 준다.
function renderDstDrugCard(list, dq) {
  const card = document.getElementById('dst-drug-card');
  if (!card) return;
  if (!dq) { card.style.display = 'none'; return; }
  const lines = [];
  list.forEach(s => (s.items || []).forEach(it => { if (dstItemMatch(it, dq)) lines.push({ s, it }); }));
  card.style.display = '';
  const body = document.getElementById('dst-drug-body');
  if (!lines.length) { body.innerHTML = '<div class="text-muted" style="padding:8px 0">선택한 기간에 이 약품이 나간 명세표가 없습니다.</div>'; return; }
  const groups = new Map();
  lines.forEach(({ s, it }) => {
    const key = `${it.name || ''}|${it.spec || ''}`;
    if (!groups.has(key)) groups.set(key, { name: it.name, spec: it.spec, n: 0, ret: 0, farms: new Set(), qty: 0, amount: 0 });
    const g = groups.get(key);
    g.n++; if (dstIsReturn(it)) g.ret++;
    g.farms.add(s.farmId || s.farmName); g.qty += dstQty(it); g.amount += dstAmt(it);
  });
  const gl = [...groups.values()].sort((a, b) => b.amount - a.amount);
  body.innerHTML = `
    <div class="tbl-wrap"><table>
      <thead><tr><th>품목</th><th>규격</th><th style="text-align:right">건수</th><th style="text-align:right">농장</th><th style="text-align:right">수량 합계</th><th style="text-align:right">금액 합계</th></tr></thead>
      <tbody>${gl.map(g => `<tr><td><strong>${dstEsc(g.name)}</strong></td><td>${dstEsc(g.spec || '-')}</td><td style="text-align:right">${g.n}${g.ret ? `<div class="dst-ret" style="font-size:11px">반품 ${g.ret}</div>` : ''}</td><td style="text-align:right">${g.farms.size}곳</td><td style="text-align:right">${g.qty.toLocaleString()}</td><td style="text-align:right">${dstWon(g.amount)}</td></tr>`).join('')}</tbody>
    </table></div>
    ${gl.some(g => g.ret) ? '<div class="text-muted" style="font-size:11px;margin-top:4px">반품(−)은 수량·금액 합계에서 뺐습니다.</div>' : ''}
    <div class="text-muted" style="font-size:12px;margin:12px 0 6px">농장별 내역 (줄을 누르면 명세표를 엽니다)</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>거래일</th><th>농장</th><th>품목</th><th>구분</th><th style="text-align:right">수량</th><th style="text-align:right">단가</th><th style="text-align:right">금액</th></tr></thead>
      <tbody>${lines.map(({ s, it }) => { const f = dstFarmOf(s); return `<tr class="row-click${dstIsReturn(it) ? ' dst-ret-row' : ''}" onclick="openDrugStatementView('${s.id}')"><td>${dstEsc(s.tradeDate || '-')}</td><td>${dstEsc(f.name)}<span class="text-muted" style="font-size:11px"> ${dstEsc(f.owner)}</span></td><td>${dstEsc(dstItemLabel(it))}${dstRetBadge(it)}</td><td>${dstEsc(it.kind || '')}</td><td style="text-align:right">${dstFmtQty(it)}</td><td style="text-align:right">${dstWon(it.unitPrice)}</td><td style="text-align:right">${dstWon(dstAmt(it))}</td></tr>`; }).join('')}</tbody>
    </table></div>`;
}

// ─── 사진 고르기(여러 장이면 차례로) ────────────────────────────────────────
function dstPickFiles() {
  const inp = document.getElementById('dst-file');
  if (!inp) return;
  inp.value = '';
  inp.click();
}
// 고른 파일 중 사진으로 읽어 볼 것만 남긴다. 휴대폰에서 여러 장을 고르면 갤러리·파일 선택 앱에 따라
// 파일 종류(type)가 비어 있고 이름에 확장자도 없는 채로(예: "image:1234") 넘어오는 일이 있다. 예전에는
// (또는 'application/octet-stream'으로) 이런 파일을 모두 버려서 여러 장을 고르면 아무 반응이 없었다(사용자 신고). 그래서 종류가 비어 있으면 일단
// 사진으로 보고 읽어 보며(못 읽으면 그 사진 화면에 이유가 나온다), 사진이 아닌 것이 확실한 파일(PDF·동영상 등)만 뺀다.
function dstImageFiles(list) {
  const ok = [], skipped = [];
  [...(list || [])].forEach(f => {
    // 종류를 모르는 파일은 브라우저가 type을 비우거나 'application/octet-stream'으로 준다 — 둘 다 "모름"으로 본다.
    const t = String(f.type || '').toLowerCase();
    const unknown = !t || t === 'application/octet-stream';
    if (t.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(f.name || '') || (unknown && !/\.(pdf|mp4|mov|avi|txt|docx?|xlsx?|hwp|zip)$/i.test(f.name || ''))) ok.push(f);
    else skipped.push(f);
  });
  if (skipped.length) {
    alert(`사진이 아닌 파일 ${skipped.length}개는 뺐습니다: ${skipped.slice(0, 3).map(f => f.name || '(이름 없음)').join(', ')}${skipped.length > 3 ? ' …' : ''}` +
      (ok.length ? '' : '\n명세표를 찍은 사진(JPG·PNG)을 골라주세요.'));
  }
  return ok;
}
function dstOnFilesPicked(input) {
  const files = dstImageFiles(input.files);
  input.value = '';
  dstHandlePicked(files);
}
// 사진을 2장 이상 고르면 「명세표 한 건의 여러 쪽」인지 「각각 다른 명세표」인지 묻는다(1장이면 바로 읽는다).
let dstPendingFiles = [];
function dstHandlePicked(files) {
  if (!files.length) return;
  if (files.length < 2) { dstStartQueue(files); return; }
  dstPendingFiles = files;
  document.getElementById('dst-multi-title').textContent = `사진 ${files.length}장을 골랐습니다`;
  document.getElementById('dst-multi-pages-desc').textContent = `고른 순서대로 1쪽~${files.length}쪽으로 합쳐 품목을 이어서 읽고, 한 건으로 저장합니다.`;
  document.getElementById('dst-multi-sep-desc').textContent = `사진마다 명세표 한 건씩, ${files.length}건을 차례로 읽어 저장합니다.`;
  openModal('modal-dst-multi');
}
function dstMultiChoose(asPages) {
  const files = dstPendingFiles;
  dstPendingFiles = [];
  closeModal('modal-dst-multi');
  if (!files.length) return;
  if (!asPages) { dstStartQueue(files); return; }
  dstQueue = [];
  openDrugStatementModal(null, files[0], files.slice(1));
}
function dstStartQueue(files) {
  if (!files.length) return;
  if (dstState && document.getElementById('modal-dst-edit')?.classList.contains('open')) {
    dstQueue.push(...files);
    dstUpdateQueueNote();
    return;
  }
  dstQueue = [...files];
  dstOpenNext();
}
function dstOpenNext() {
  const file = dstQueue.shift();
  if (!file) return;
  openDrugStatementModal(null, file);
}
function dstUpdateQueueNote() {
  const n = document.getElementById('dst-queue-note');
  const skip = document.getElementById('dst-skip-btn');
  if (n) n.textContent = dstQueue.length ? `다음 사진 ${dstQueue.length}장 대기 중` : '';
  if (skip) skip.style.display = dstQueue.length ? '' : 'none';
}

// PC: 화면에 사진을 끌어다 놓거나 Ctrl+V로 붙여넣어도 스캔을 시작한다.
function dstInitDropPaste() {
  const page = document.getElementById('page-drugstatements');
  if (!page || page.dataset.dstInit) return;
  page.dataset.dstInit = '1';
  page.addEventListener('dragover', e => {
    if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')) { e.preventDefault(); page.classList.add('dst-dragover'); }
  });
  page.addEventListener('dragleave', e => { if (e.target === page) page.classList.remove('dst-dragover'); });
  page.addEventListener('drop', e => {
    page.classList.remove('dst-dragover');
    if (!(e.dataTransfer?.files || []).length) return;
    e.preventDefault();
    dstHandlePicked(dstImageFiles(e.dataTransfer.files));
  });
  document.addEventListener('paste', e => {
    if (typeof currentPage === 'undefined' || currentPage !== 'drugstatements') return;
    if (document.querySelector('.modal-bg.open')) return;
    const files = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    dstHandlePicked(files.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `붙여넣은사진_${Date.now()}_${i}.png`, { type: f.type }))));
  });
}

// ─── 등록/수정 화면 ─────────────────────────────────────────────────────────
function dstFillDatalists() {
  const names = document.getElementById('dst-name-list');
  if (names) names.innerHTML = dstNameCandidates().map(c => `<option value="${dstEsc(c.name)}"></option>`).join('');
  const specs = new Set(dstHistoryItems().map(it => it.spec).filter(Boolean));
  ['1L', '500ml', '1kg', '5L', '20L'].forEach(s => specs.add(s));
  const sl = document.getElementById('dst-spec-list');
  if (sl) sl.innerHTML = [...specs].map(s => `<option value="${dstEsc(s)}"></option>`).join('');
  const kl = document.getElementById('dst-kind-list');
  if (kl) kl.innerHTML = dstKinds().map(k => `<option value="${dstEsc(k)}"></option>`).join('');
}

// extraFiles: 「한 건의 여러 쪽」으로 고른 2쪽부터의 사진.
function openDrugStatementModal(id, file, extraFiles) {
  const rec = id ? load('drugStatements').find(s => s.id === id) : null;
  // 저장된 인식 글자는 「───── 2쪽 ─────」 줄로 쪽마다 나뉘어 있다.
  const textParts = rec ? String(rec.ocrText || '').split(DST_PAGE_SEP_RE) : [''];
  const pageText = k => { const i = textParts.indexOf(String(k + 2)); return i > 0 && i % 2 === 1 ? textParts[i + 1] || '' : ''; };
  dstState = {
    // 2쪽부터: { file(새로 고른 사진) | path(저장된 사진), rotation, autoOrient, autoRotated, parsed(읽은 결과), text }
    extra: rec ? (rec.extraImagePaths || []).map((path, k) => ({ path, rotation: 0, text: pageText(k) })) : (extraFiles || []).map(f => ({ file: f, rotation: 0, autoOrient: true })),
    origPaths: rec ? [rec.imagePath, ...(rec.extraImagePaths || [])].filter(Boolean) : [], // 저장 후 안 쓰게 된 것은 지운다
    cur: 0,             // 지금 보이는 쪽: 0 = 1쪽, k = st.extra[k - 1]
    mainText: textParts[0] || '',
    editingId: rec ? rec.id : null,
    file: file || null,
    rotation: 0,
    imagePath: rec ? rec.imagePath || null : null,
    removeImage: false,
    parsed: null,
    ocrText: rec ? rec.ocrText || '' : '',
    printedName: rec ? rec.printedFarmName || '' : '',
    printedAddress: rec ? (rec.farmId ? '' : rec.address || '') : '',
    printedPhone: rec ? (rec.farmId ? '' : rec.phone || '') : '',
    matches: [],
    autoOrient: !!file,
    runId: 0,
    busy: false,
    touched: false,
    previewUrl: null,
  };
  dstSetBusy(false);
  document.getElementById('dst-edit-title').textContent = rec ? '거래명세표 수정' : (file ? `거래명세표 스캔${extraFiles && extraFiles.length ? ` (${extraFiles.length + 1}쪽)` : ''}` : '거래명세표 직접 입력');
  document.getElementById('dst-date').value = rec ? rec.tradeDate || '' : dstToday();
  populateFarmSelect('dst-farm', rec ? rec.farmId || '' : '');
  attachFarmSearch(document.getElementById('dst-farm'));
  document.getElementById('dst-memo').value = rec ? rec.memo || '' : '';
  document.getElementById('dst-ocr-text').textContent = dstState.ocrText || '';
  document.getElementById('dst-ocr-wrap').style.display = dstState.ocrText ? '' : 'none';
  dstFillDatalists();
  dstRenderItems(rec ? rec.items || [] : (file ? [] : [{}]), rec ? rec.totalAmount : null);
  dstSetBalanceInput(rec ? dstBalanceOf(rec) : null);
  dstSetStatus('');
  dstRenderFarmInfo();
  dstUpdateQueueNote();
  dstRenderPhoto();
  openModal('modal-dst-edit');
  const body = document.getElementById('modal-dst-edit');
  if (!body.dataset.dstTouch) {
    body.dataset.dstTouch = '1';
    // 사진 고르기(파일 칸)는 손으로 고친 것으로 치지 않는다.
    body.addEventListener('input', e => { if (dstState && e.isTrusted && e.target.type !== 'file') dstState.touched = true; });
  }
  if (file) dstRunOcr().then(() => dstReadPendingExtras());
}
const DST_PAGE_SEP_RE = /\n*───── (\d+)쪽 ─────\n*/;
function openDrugStatementModalBlank() { dstQueue = []; openDrugStatementModal(null, null); }

function closeDstEdit(keepQueue) {
  if (dstState) dstState.runId++;
  if (dstState?.previewUrl) URL.revokeObjectURL(dstState.previewUrl);
  dstState = null;
  if (!keepQueue) dstQueue = [];
  closeModal('modal-dst-edit');
}
function dstSkip() {
  closeDstEdit(true);
  dstOpenNext();
}

async function dstSourceBlob() {
  if (!dstState) return null;
  if (dstState.file) return dstState.file;
  if (dstState.imagePath && !dstState.removeImage) {
    if (!dstState.pageBlob) dstState.pageBlob = await dstPathBlob(dstState.imagePath);
    return dstState.pageBlob;
  }
  return null;
}
async function dstPathBlob(path) {
  const url = await dstSignedUrl(path);
  if (!url) return null;
  const r = await fetch(url);
  if (!r.ok) return null;
  return await r.blob();
}
async function dstPageBlob(pg) {
  if (pg.file) return pg.file;
  if (!pg.blob && pg.path) pg.blob = await dstPathBlob(pg.path);
  return pg.blob || null;
}
function dstPhotoIcon(s) {
  const n = (s.imagePath ? 1 : 0) + (s.extraImagePaths || []).length;
  return n ? `<span title="사진 ${n}장">📷${n > 1 ? `<span class="dst-pg-count">${n}</span>` : ''}</span>` : '';
}

// ─── 여러 쪽 명세표 ─────────────────────────────────────────────────────────
// 1쪽은 예전과 같이 st.file/st.imagePath, 2쪽부터는 st.extra. 사진 위 「1쪽 2쪽 …」 탭으로 고른 쪽을 크게 보고
// 돌려 읽기·다시 읽기·사진 바꾸기·빼기는 고른 쪽에 한다. 품목은 1쪽부터 차례로 이어 붙인다.
function dstRenderPageTabs() {
  const st = dstState, bar = document.getElementById('dst-pages');
  if (!st || !bar) return;
  if (!st.extra.length) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
  const hasMain = !!st.file || (!!st.imagePath && !st.removeImage);
  const tab = (k, label, note) => `<button type="button" class="dst-page-tab${st.cur === k ? ' on' : ''}" onclick="dstShowPage(${k})">${label}${note ? ` <span class="text-muted">${note}</span>` : ''}</button>`;
  const pgNote = pg => pg.reading ? '읽는 중' : pg.parsed ? `${pg.parsed.items.length}줄` : pg.failed ? '⚠' : '';
  bar.innerHTML = tab(0, '1쪽', hasMain ? (st.parsed ? `${st.parsed.items.length}줄` : '') : '사진 없음') +
    st.extra.map((pg, i) => tab(i + 1, `${i + 2}쪽`, pgNote(pg))).join('');
  bar.style.display = '';
}
function dstShowPage(k) {
  if (!dstState) return;
  dstState.cur = Math.max(0, Math.min(k, dstState.extra.length));
  dstRenderPhoto();
}
function dstCurPage() { const st = dstState; return st && st.cur ? st.extra[st.cur - 1] || null : null; }

// 모든 쪽에서 읽은 결과를 한 장처럼 합친다: 날짜·명세표 농장 표기는 앞쪽부터 처음 나온 값, 품목은 이어 붙이고,
// 합계는 품목 전체 합과 맞는 쪽 값(없으면 가장 큰 값 = 마지막 쪽의 전체 합계), 잔액은 뒤쪽부터 처음 나온 값.
function dstMergedParsed(st) {
  const pages = [st.parsed, ...st.extra.map(p => p.parsed)].filter(Boolean);
  if (!pages.length) return null;
  if (pages.length === 1) return pages[0];
  const first = k => pages.map(p => p[k]).find(v => v != null && v !== '');
  const items = pages.flatMap(p => p.items || []);
  const sum = dstSumItems(items);
  const totals = pages.map(p => p.total).filter(v => v != null).map(Number);
  const total = totals.find(t => t === sum) ?? (totals.length ? Math.max(...totals) : null);
  const balance = [...pages].reverse().map(p => p.balance).find(v => v != null);
  return { ...pages[0], date: first('date'), printedName: first('printedName'), address: first('address'), phone: first('phone'), items, total, balance: balance ?? null };
}
function dstAllOcrText(st) {
  return [st.mainText || '', ...st.extra.map((p, i) => p.text ? `───── ${i + 2}쪽 ─────\n\n${p.text}` : '')].filter(Boolean).join('\n\n');
}
// 쪽을 빼거나 1쪽을 다시 읽은 뒤: 손대지 않았고 모든 쪽을 읽어 둔 상태면 남은 쪽으로 표를 다시 채운다.
function dstRefillFromPages() {
  const st = dstState;
  if (!st || st.touched) return false;
  const hasMain = !!st.file || (!!st.imagePath && !st.removeImage);
  if ((hasMain && !st.parsed) || st.extra.some(p => !p.parsed)) return false;
  const m = dstMergedParsed(st);
  dstRenderItems(m ? m.items : [], m ? m.total : null);
  dstSetBalanceInput(m ? m.balance : null);
  return true;
}
function dstShowOcrText(st) {
  st.ocrText = dstAllOcrText(st);
  document.getElementById('dst-ocr-text').textContent = st.ocrText;
  document.getElementById('dst-ocr-wrap').style.display = st.ocrText ? '' : 'none';
}

function dstPickExtraPages() {
  const inp = document.getElementById('dst-file-extra');
  if (!inp) return;
  inp.value = '';
  inp.click();
}
function dstOnExtraPicked(input) {
  const files = dstImageFiles(input.files);
  input.value = '';
  dstAddPages(files);
}
function dstAddPages(files) {
  const st = dstState;
  if (!st || !files.length) return;
  st.extra.push(...files.map(f => ({ file: f, rotation: 0, autoOrient: true })));
  st.cur = st.extra.length - files.length + 1;
  dstRenderPhoto();
  if (!st.busy) dstReadPendingExtras();
}
// 아직 안 읽은 새 쪽을 차례로 읽는다(저장된 쪽은 「다시 읽기」를 누를 때만 읽는다).
async function dstReadPendingExtras(all = false) {
  const st = dstState;
  if (!st) return;
  for (let i = 0; i < st.extra.length; i++) {
    if (dstState !== st) return;
    const pg = st.extra[i];
    if (pg.parsed || pg.failed || pg.reading || (!pg.file && !all)) continue;
    await dstReadExtra(i);
  }
}
// 1쪽을 다시 읽어 표를 새로 채웠으면, 아직 안 읽은 다른 쪽도 읽어 품목을 합친다.
function dstRunOcrAll() { return dstRunOcr().then(applied => { if (applied) return dstReadPendingExtras(true); }); }
async function dstReadExtra(i) {
  const st = dstState, pg = st?.extra[i];
  if (!pg) return;
  const myRun = ++st.runId;
  const alive = () => dstState === st && st.runId === myRun && st.extra.includes(pg);
  const label = `${i + 2}쪽`;
  // 이 쪽 품목이 이미 표에 있을 수 있는 경우(다시 읽기, 저장된 쪽, 사진을 바꾼 쪽)는 덧붙이기 전에 묻는다.
  const reread = !!pg.parsed || !!pg.replaced || (!pg.file && !!pg.path);
  dstSetBusy(true);
  pg.reading = true; pg.failed = false;
  dstRenderPageTabs();
  try {
    dstSetStatus(`<span class="dst-spin"></span> ${label} 사진을 정리하는 중…`, 'busy');
    const blob = await dstPageBlob(pg);
    if (!alive()) return;
    if (!blob) { pg.failed = true; dstSetStatus(`${label} 사진을 불러오지 못했습니다.`, 'warn'); return; }
    const autoOrient = !!pg.autoOrient;
    pg.autoOrient = false;
    const r = await dstReadImage(blob, { rotation: pg.rotation, autoOrient, label,
      onRotate: rot => { if (rot !== pg.rotation) { pg.rotation = rot; pg.autoRotated = true; if (dstCurPage() === pg) dstRenderPhoto(); } } }, alive);
    if (!r) return;
    if (r.rot !== pg.rotation) { pg.rotation = r.rot; pg.autoRotated = true; if (dstCurPage() === pg) dstRenderPhoto(); }
    pg.parsed = r.parsed;
    pg.replaced = false;
    pg.text = r.texts.join('\n\n───── 다른 방식으로 다시 읽은 글자 ─────\n\n');
    dstShowOcrText(st);
    const n = r.parsed.items.length;
    // 1쪽을 이번에 읽었고 손대지 않았으면 모든 쪽을 다시 합쳐 채운다(다시 읽어도 품목이 겹치지 않음).
    // 그 밖(저장된 명세표에 쪽을 더하거나, 표를 고친 뒤)이면 이 쪽 품목을 표 아래에 덧붙인다.
    let how;
    if (st.parsed && !st.touched) {
      const m = dstMergedParsed(st);
      dstRenderItems(m.items, m.total);
      if (m.balance != null) dstSetBalanceInput(m.balance);
      if (!document.getElementById('dst-date').value && m.date) document.getElementById('dst-date').value = m.date;
      how = '모든 쪽을 합쳐 다시 채웠습니다';
    } else if (n && (!reread || confirm(`${label}을 다시 읽었습니다. 읽은 품목 ${n}줄을 표 아래에 덧붙일까요?\n(먼저 읽은 ${label} 품목이 표에 남아 있으면 ✕로 지우세요)`))) {
      const all = [...dstCollectItems(), ...r.parsed.items];
      const m = dstMergedParsed(st);
      dstRenderItems(all, m && dstSumItems(all) === Number(m.total) ? m.total : dstStatedTotal());
      if (r.parsed.balance != null) dstSetBalanceInput(r.parsed.balance);
      how = '표 아래에 덧붙였습니다';
    }
    const rotNote = pg.autoRotated && pg.rotation ? ` · 사진이 ${pg.rotation === 180 ? '거꾸로' : '옆으로 누워'} 있어 자동으로 돌려 읽었습니다` : '';
    dstSetStatus(n
      ? `✅ ${label}에서 품목 ${n}줄을 읽어 ${how || '표는 그대로 두었습니다'}${r.parsed.balance != null ? ` · 최종 잔액 ${dstWon(r.parsed.balance)}` : ''}${rotNote}. 모두 ${dstCollectItems().length}줄 — 저장 전에 사진과 맞는지 확인하세요.`
      : `${label}에서 품목 줄을 찾지 못했습니다. 사진이 눕거나 거꾸로면 이 쪽을 고른 채 「돌려 읽기」를 누르세요.`, n ? 'ok' : 'warn');
  } catch (e) {
    pg.failed = true;
    if (alive()) dstSetStatus(`${label}을 읽지 못했습니다: ${dstEsc(e.message || e)}`, 'warn');
  } finally {
    pg.reading = false;
    if (alive()) dstSetBusy(false);
    if (dstState === st && st.runId === myRun) dstProgressSink = null;
    dstRenderPageTabs();
  }
}

async function dstRenderPhoto() {
  const img = document.getElementById('dst-photo');
  const empty = document.getElementById('dst-photo-empty');
  const tools = document.getElementById('dst-photo-tools');
  const st = dstState;
  if (!st) return;
  if (st.cur > st.extra.length) st.cur = st.extra.length;
  const pg = dstCurPage();
  const hasMain = !!st.file || (!!st.imagePath && !st.removeImage);
  const hasPhoto = pg ? true : hasMain;
  const rotation = pg ? pg.rotation : st.rotation;
  const tok = st.photoTok = (st.photoTok || 0) + 1;
  dstRenderPageTabs();
  tools.style.display = hasPhoto ? '' : 'none';
  const rm = document.getElementById('dst-photo-remove');
  rm.style.display = hasPhoto ? '' : 'none';
  rm.textContent = st.extra.length ? `${st.cur + 1}쪽 빼기` : '사진 빼기';
  document.getElementById('dst-photo-replace').textContent = st.extra.length ? `📷 ${st.cur + 1}쪽 사진 바꾸기` : '📷 사진 넣기/바꾸기';
  document.getElementById('dst-page-add').style.display = hasMain ? '' : 'none';
  const ttl = document.getElementById('dst-edit-title');
  if (!st.editingId && /^거래명세표 스캔/.test(ttl.textContent)) ttl.textContent = `거래명세표 스캔${st.extra.length ? ` (${st.extra.length + (hasMain ? 1 : 0)}쪽)` : ''}`;
  empty.textContent = '사진 없음 — 아래 「📷 사진 넣기」로 명세표 사진을 넣으면 품목을 읽어 줍니다.';
  if (!hasPhoto) { img.style.display = 'none'; img.removeAttribute('src'); empty.style.display = ''; return; }
  empty.style.display = 'none';
  try {
    const blob = pg ? await dstPageBlob(pg) : (st.file || await dstSourceBlob());
    if (st !== dstState || st.photoTok !== tok) return;
    // 사진을 못 받으면 앞서 보던 사진이 그대로 남지 않게 비운다.
    if (!blob) { img.style.display = 'none'; img.removeAttribute('src'); empty.style.display = ''; empty.textContent = '사진을 불러오지 못했습니다(인터넷 연결을 확인하세요).'; return; }
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const c = dstDrawRotated(bmp, rotation, 1400);
    bmp.close?.();
    const pv = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
    if (st !== dstState || st.photoTok !== tok) return;
    if (st.previewUrl) URL.revokeObjectURL(st.previewUrl);
    st.previewUrl = URL.createObjectURL(pv);
    img.src = st.previewUrl;
    img.style.display = '';
  } catch (e) {
    img.style.display = 'none';
    empty.style.display = '';
    empty.textContent = '사진을 미리 볼 수 없습니다(지원하지 않는 형식). 저장은 됩니다.';
  }
}

function dstSetStatus(html, kind) {
  const el = document.getElementById('dst-ocr-status');
  if (!el) return;
  el.className = 'dst-ocr-status' + (kind ? ' dst-ocr-' + kind : '');
  el.innerHTML = html || '';
  el.style.display = html ? '' : 'none';
}
function dstSetBusy(busy) {
  if (dstState) dstState.busy = busy;
  ['dst-rotate-btn', 'dst-rotate-left-btn', 'dst-reread-btn', 'dst-save-btn', 'dst-photo-replace', 'dst-photo-remove', 'dst-page-add'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = busy; });
}

// 사진 한 장을 읽는다(방향 확인 → PaddleOCR → 합계가 안 맞으면 Tesseract로 더 읽기). 화면 칸은 채우지 않고
// { rot, parsed, texts, engine } 를 돌려준다. 읽는 도중 alive()가 false가 되면 null. label은 진행 표시 앞에 붙는 「2쪽」 등.
async function dstReadImage(blob, { rotation = 0, autoOrient = false, onRotate = null, label = '' } = {}, alive = () => true) {
  const pre = label ? label + ' ' : '';
  let rotations = [rotation];
  let engine = '';
  dstProgressSink = m => {
    if (!alive()) return;
    const label2 = DST_STATUS_KO[m.status] || '준비 중';
    const pct = typeof m.progress === 'number' && m.progress > 0 && m.progress < 1 ? ` ${Math.round(m.progress * 100)}%` : '';
    const first = !dstWorker ? '<div class="text-muted" style="font-size:11px">처음 한 번은 문자인식 자료(약 9MB)를 내려받느라 1~2분 걸릴 수 있습니다. 다음부터는 빠릅니다.</div>' : '';
    dstSetStatus(`<span class="dst-spin"></span> ${pre}${label2}${pct}…${first}`, 'busy');
  };
  const firstNote = '<div class="text-muted" style="font-size:11px">처음 한 번은 문자인식 자료(약 36MB)를 내려받느라 1~2분 걸릴 수 있습니다. 다음부터는 빠릅니다.</div>';
  const pp = await dstGetPaddle((lb, dl) => { if (alive()) dstSetStatus(`<span class="dst-spin"></span> ${pre}${lb}…${dl ? firstNote : ''}`, 'busy'); });
  if (!alive()) return null;
  // Tesseract는 PaddleOCR을 못 쓰거나, PaddleOCR로 읽은 품목 합계가 명세표 합계와 맞지 않을 때만 불러온다.
  let worker = null;
  const getWorker = async () => {
    if (worker) return worker;
    if (dstProgressSink) dstProgressSink({ status: 'loading tesseract core' });
    worker = await dstGetWorker();
    return worker;
  };
  if (!pp) await getWorker();
  if (!alive()) return null;
  // 새 사진은 먼저 방향을 확인한다(가로로 누운 사진·거꾸로 찍힌 사진을 똑바로 세워 읽는다).
  if (autoOrient) {
    const sink = dstProgressSink;
    dstProgressSink = null;
    dstSetStatus(`<span class="dst-spin"></span> ${pre}사진 방향을 확인하는 중…`, 'busy');
    let tried = null;
    if (pp) { try { tried = await dstDetectRotationPaddle(blob, alive); } catch (e) { console.warn('PaddleOCR 방향 확인 실패:', e); } }
    if (!tried && alive()) tried = await dstDetectRotation(blob, await getWorker(), alive);
    if (!alive()) return null;
    dstProgressSink = sink;
    if (tried && tried.length) {
      // 가장 잘 읽힌 방향부터 읽고, 품목을 못 찾으면 다음으로 잘 읽힌 방향으로 한 번 더 읽는다.
      rotations = tried.slice(0, 2).map(t => t.rot);
      if (rotations[0] !== rotation && onRotate) onRotate(rotations[0]);
    }
  }
  // 페이지 분할 방식(PSM)에 따라 같은 사진도 줄을 놓치거나 숫자를 다르게 읽는다. 시험해 보니 3(자동)이 가장 잘 읽혀서
  // 먼저 그것으로 읽고, 품목 금액 합계가 명세표 합계와 맞지 않을 때만 6(한 덩어리)·4(한 열)로 다시 읽어 합친다.
  const passes = ['3', '6', '4'];
  let best = null;
  for (let ri = 0; ri < rotations.length; ri++) {
    const rot = rotations[ri];
    if (ri) dstSetStatus('<span class="dst-spin"></span> 사진을 반대 방향으로 돌려 다시 읽는 중…', 'busy');
    const prep = await dstPrepareForOcr(blob, rot);
    if (!alive()) return null;
    const texts = [], each = [];
    let parsed = null;
    let ppData = null;
    if (pp) {
      dstSetStatus(`<span class="dst-spin"></span> ${pre}글자 읽는 중(PaddleOCR)…`, 'busy');
      try {
        ppData = await ppocrRecognizeCanvas(prep.color, {
          onProgress: f => { if (alive()) dstSetStatus(`<span class="dst-spin"></span> ${pre}글자 읽는 중(PaddleOCR) ${Math.round(f * 100)}%…`, 'busy'); },
        });
      } catch (e) { console.warn('PaddleOCR 읽기 실패 — Tesseract로 읽습니다:', e); }
      if (!alive()) return null;
    }
    if (ppData) {
      texts.push(ppData.text || '');
      const one = dstParseOcrText(ppData.text || '');
      each.push(one);
      parsed = dstCombineParsed(each);
      engine = 'PaddleOCR';
      // 방향이 틀린 것 같으면(품목·날짜 모두 못 읽음) Tesseract로 더 읽지 않고 다음 방향으로 넘어간다.
      const wrongWay = !one.items.length && !one.date && ri < rotations.length - 1;
      if (dstParsedComplete(parsed) || wrongWay) {
        if (!best || parsed.items.length > best.parsed.items.length) best = { rot, parsed, texts };
        if (parsed.items.length) break;
        continue;
      }
      dstSetStatus('<span class="dst-spin"></span> 품목 합계가 맞지 않아 다른 엔진(Tesseract)으로 한 번 더 읽는 중…', 'busy');
    }
    await getWorker();
    if (!alive()) return null;
    for (let i = 0; i < passes.length; i++) {
      if (i) dstSetStatus(`<span class="dst-spin"></span> 품목 합계가 맞지 않아 다른 방식으로 한 번 더 읽는 중(${i + 1}/${passes.length})…`, 'busy');
      if (!i) engine = ppData ? 'PaddleOCR+Tesseract' : 'Tesseract';
      await worker.setParameters({ tessedit_pageseg_mode: passes[i] });
      const { data } = await worker.recognize(prep.canvas);
      if (!alive()) return null;
      texts.push(data.text || '');
      const one = dstParseOcrText(data.text || '');
      each.push(one);
      parsed = dstCombineParsed(each);
      if (dstParsedComplete(parsed)) break;
      // 방향이 틀린 것 같으면(품목·날짜 모두 못 읽음) 같은 방향으로 더 읽지 않고 다음 방향으로 넘어간다.
      if (i === 0 && ri < rotations.length - 1 && !one.items.length && !one.date) break;
    }
    if (!best || parsed.items.length > best.parsed.items.length) best = { rot, parsed, texts };
    if (parsed.items.length) break;
  }
  const parsed = best.parsed, texts = best.texts;
  // 잔액은 모든 판의 글자를 모아 명세표 합계(여러 판을 합쳐 고른 값)로 다시 계산한다.
  // PaddleOCR로 읽은 판이 있으면 그 판의 잔액을 먼저 쓴다(Tesseract는 표 안 숫자를 자주 틀린다).
  { const lines = t => t.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const tot = parsed.total != null ? parsed.total : dstSumItems(parsed.items);
    let b = /^PaddleOCR/.test(engine || '') ? dstParseBalance(lines(texts[0] || ''), tot) : null;
    if (b == null) b = dstParseBalance(lines(texts.join('\n')), tot);
    if (b != null) parsed.balance = b; }
  return { rot: best.rot, parsed, texts, engine };
}

async function dstRunOcr() {
  const st = dstState;
  if (!st) return;
  const myRun = ++st.runId;
  const alive = () => dstState === st && st.runId === myRun;
  dstSetBusy(true);
  try {
    dstSetStatus('<span class="dst-spin"></span> 사진을 정리하는 중…', 'busy');
    const blob = await dstSourceBlob();
    if (!alive()) return;
    if (!blob) { dstSetStatus('읽을 사진이 없습니다.', 'warn'); return; }
    const autoOrient = st.autoOrient;
    st.autoOrient = false;
    const r = await dstReadImage(blob, { rotation: st.rotation, autoOrient, label: st.extra.length ? '1쪽' : '',
      onRotate: rot => { if (rot !== st.rotation) { st.rotation = rot; st.autoRotated = true; if (!st.cur) dstRenderPhoto(); } } }, alive);
    if (!r) return;
    st.engine = r.engine;
    if (r.rot !== st.rotation) { st.rotation = r.rot; st.autoRotated = true; if (!st.cur) dstRenderPhoto(); }
    const rotNote = st.autoRotated && st.rotation ? ` · 사진이 ${st.rotation === 180 ? '거꾸로' : '옆으로 누워'} 있어 자동으로 돌려 읽었습니다` : '';
    const parsed = r.parsed, texts = r.texts;
    st.mainText = texts.join('\n\n───── 다른 방식으로 다시 읽은 글자 ─────\n\n');
    st.parsed = parsed;
    dstShowOcrText(st);
    const text = st.ocrText;
    if (st.touched && !confirm('읽은 내용으로 날짜·농장·품목 칸을 다시 채울까요?\n(취소하면 지금 입력한 내용을 그대로 둡니다)')) {
      dstSetStatus('읽기를 마쳤습니다. 입력한 내용은 그대로 두었습니다. 아래 「인식한 글자 원문」을 참고하세요.', 'ok');
      return false;
    }
    // 여러 쪽이면 이미 읽은 다른 쪽 품목까지 합쳐 채운다.
    const merged = dstMergedParsed(st) || parsed;
    dstApplyParsed(merged, text);
    st.touched = false;
    dstRenderPageTabs();
    const n = merged.items.length;
    const fixedNames = merged.items.filter(it => it.ocrName).length;
    const warns = merged.items.filter(it => it.warn).length;
    if (!n) {
      dstSetStatus('품목 줄을 찾지 못했습니다. 사진이 옆으로 눕거나 거꾸로면 「왼쪽으로/오른쪽으로 돌려 읽기」를 누르고, 사진이 흐리면 명세표를 화면 가득 다시 찍어 「📷 사진 넣기/바꾸기」로 넣으세요. 그래도 안 되면 품목을 직접 입력하세요.', 'warn');
    } else {
      dstSetStatus(`✅ 품목 ${n}줄을 읽었습니다${fixedNames ? ` (이름 ${fixedNames}개는 등록 약품 이름으로 바로잡음)` : ''}${st.extra.length ? ` (${st.extra.filter(p => p.parsed).length + 1}/${st.extra.length + 1}쪽)` : ''}${merged.balance != null ? ` · 최종 잔액 ${dstWon(merged.balance)}` : ''}${warns ? ` · ⚠ ${warns}줄은 숫자를 확인하세요` : ''}${rotNote}. 저장 전에 사진과 맞는지 확인하세요.${st.engine ? ` <span class="text-muted" style="font-size:11px">(${st.engine})</span>` : ''}`, warns ? 'warn' : 'ok');
    }
    return true;
  } catch (e) {
    // 사진 자체를 못 열면(HEIC 등 브라우저가 모르는 형식, 깨진 파일) 문자인식 오류가 아니라 형식 문제로 알려준다.
    const decode = /decode|InvalidStateError|createImageBitmap|could not be/i.test(String(e?.name || '') + ' ' + String(e?.message || e));
    if (alive()) dstSetStatus(decode
      ? `이 사진을 열 수 없습니다(지원하지 않는 형식이거나 깨진 파일 — 아이폰 HEIC 사진 등).<br>휴대폰에서 JPG로 저장·공유하거나 화면을 캡처한 사진으로 다시 넣어 주세요.${dstQueue.length ? ' 「건너뛰기」로 다음 사진을 읽을 수 있습니다.' : ''}`
      : `문자인식을 하지 못했습니다: ${dstEsc(e.message || e)}<br>품목을 직접 입력해 저장할 수 있습니다.`, 'warn');
  } finally {
    if (alive()) dstSetBusy(false);
    if (dstState === st && st.runId === myRun) dstProgressSink = null;
  }
}
function dstRotateAndRead(deg = 90) {
  const st = dstState;
  if (!st) return;
  const pg = dstCurPage();
  const tgt = pg || st;
  tgt.rotation = (tgt.rotation + deg + 360) % 360;
  tgt.autoOrient = false;
  tgt.autoRotated = false;
  dstRenderPhoto();
  if (pg) dstReadExtra(st.cur - 1); else dstRunOcrAll();
}
function dstReread() {
  const pg = dstCurPage();
  if (pg) dstReadExtra(dstState.cur - 1); else dstRunOcrAll();
}

function dstApplyParsed(parsed, text) {
  const st = dstState;
  if (parsed.date) document.getElementById('dst-date').value = parsed.date;
  st.printedName = parsed.printedName || '';
  st.printedAddress = parsed.address || '';
  st.printedPhone = parsed.phone || '';
  st.matches = dstMatchFarms(parsed, text);
  const top = st.matches[0], second = st.matches[1];
  const sel = document.getElementById('dst-farm');
  if (top && top.score >= 20) {
    sel.value = top.farm.id;
    st.matchMode = top.score >= 35 && (!second || top.score - second.score >= 10) ? 'auto' : 'guess';
  } else {
    sel.value = '';
    st.matchMode = 'none';
  }
  dstRenderItems(parsed.items, parsed.total);
  dstSetBalanceInput(parsed.balance);
  dstRenderFarmInfo();
}
function dstSetBalanceInput(v) {
  const el = document.getElementById('dst-balance');
  if (el) el.value = v == null ? '' : Number(v).toLocaleString();
}

function dstOnFarmChange() {
  if (dstState) dstState.matchMode = 'manual';
  dstRenderFarmInfo();
}
function dstPickCandidate(farmId) {
  const sel = document.getElementById('dst-farm');
  sel.value = farmId;
  if (dstState) dstState.matchMode = 'manual';
  dstRenderFarmInfo();
}

function dstRenderFarmInfo() {
  const el = document.getElementById('dst-farm-info');
  const st = dstState;
  if (!el || !st) return;
  const fid = document.getElementById('dst-farm').value;
  const f = fid ? load('farms').find(x => x.id === fid) : null;
  const printed = [st.printedName, st.printedAddress, st.printedPhone].filter(Boolean);
  const rows = [];
  if (printed.length) rows.push(`<div>🧾 명세표에 적힌 곳: <strong>${dstEsc(printed.join(' · '))}</strong></div>`);
  if (f) {
    const m = (st.matches || []).find(x => x.farm.id === f.id);
    const badge = st.matchMode === 'auto' ? `<span class="badge badge-green">자동 연결${m && m.why.length ? ' — ' + dstEsc(m.why.join('·')) + ' 일치' : ''}</span>`
      : st.matchMode === 'guess' ? '<span class="badge badge-amber">확인 필요 — 비슷한 농장이 여럿입니다</span>' : '';
    rows.push(`<div>🏠 등록 농장: <strong>${dstEsc(f.name)}</strong> (${dstEsc(f.owner || '')}) · ${dstEsc(f.address || '주소 없음')} · ${dstEsc(f.phone || '전화 없음')} ${badge}</div>`);
  } else if (printed.length) {
    rows.push('<div class="dst-warn">⚠ 등록된 농장을 찾지 못했습니다. 위 농장 칸에서 고르세요. 고르지 않고 저장하면 명세표에 적힌 이름으로 저장됩니다(농장 등록 후 수정해서 연결할 수 있습니다).</div>');
  }
  // 자동으로 확실히 연결된 경우엔 주소까지 겹치는 농장만, 아니면 이름만 같아도 후보로 보여 준다.
  const minScore = st.matchMode === 'auto' ? 40 : 20;
  const others = (st.matches || []).filter(m => m.farm.id !== fid && m.score >= minScore).slice(0, 4);
  if (others.length) {
    rows.push(`<div class="text-muted" style="margin-top:2px">다른 후보: ${others.map(m => `<button type="button" class="dst-chip" onclick="dstPickCandidate('${m.farm.id}')">${dstEsc(m.farm.name)} (${dstEsc(m.farm.owner || '')})${m.why.length ? ' · ' + dstEsc(m.why.join('·')) : ''}</button>`).join('')}</div>`);
  }
  el.innerHTML = rows.join('');
  el.style.display = rows.length ? '' : 'none';
}

// 품목 편집 표
function dstItemRowHtml(it) {
  const v = x => (x == null ? '' : x);
  const num = x => (x == null || x === '' ? '' : Number(x).toLocaleString());
  if (it.name != null || it.qty != null || it.amount != null) it = dstSignItem({ ...it });
  return `<tr class="dst-item-row"${it.ocrName ? ` data-ocr-name="${dstEsc(it.ocrName)}"` : ''}>
    <td><input class="dst-i-name" list="dst-name-list" value="${dstEsc(v(it.name))}" placeholder="품목명"${it.ocrName ? ` title="사진에서 읽은 글자: ${dstEsc(it.ocrName)}"` : ''}></td>
    <td><input class="dst-i-spec" list="dst-spec-list" value="${dstEsc(v(it.spec))}" placeholder="1L"></td>
    <td><input class="dst-i-kind" list="dst-kind-list" value="${dstEsc(v(it.kind))}" placeholder="보조" onchange="dstSyncRowSign(this.closest('tr'))"></td>
    <td><input class="dst-i-qty" inputmode="decimal" value="${dstEsc(num(it.qty))}" oninput="dstOnQtyUnit(this)"></td>
    <td><input class="dst-i-unit" inputmode="numeric" value="${dstEsc(num(it.unitPrice))}" oninput="dstOnQtyUnit(this)"></td>
    <td><input class="dst-i-amount" inputmode="numeric" value="${dstEsc(num(it.amount))}" oninput="dstCheckRow(this.closest('tr')); dstUpdateTotal()"></td>
    <td class="dst-i-flag"></td>
    <td class="dst-i-btns"><button type="button" class="btn btn-outline btn-sm dst-ret-btn" onclick="dstToggleReturn(this.closest('tr'))" title="반품 줄로 바꾸기 — 수량·금액이 마이너스(−)가 되어 합계에서 빠집니다">반품</button><button type="button" class="btn btn-outline btn-sm" onclick="this.closest('tr').remove(); dstUpdateTotal()" title="이 줄 지우기">✕</button></td>
  </tr>`;
}
function dstRenderItems(items, statedTotal) {
  const body = document.getElementById('dst-items-body');
  body.innerHTML = (items.length ? items : []).map(dstItemRowHtml).join('');
  document.getElementById('dst-stated-total').value = statedTotal == null ? '' : Number(statedTotal).toLocaleString();
  body.querySelectorAll('tr').forEach(dstCheckRow);
  dstUpdateTotal();
}
function dstAddItemRow() {
  const body = document.getElementById('dst-items-body');
  body.insertAdjacentHTML('beforeend', dstItemRowHtml({}));
  body.lastElementChild.querySelector('.dst-i-name').focus();
}
function dstOnQtyUnit(inp) {
  const tr = inp.closest('tr');
  const q = dstNum(tr.querySelector('.dst-i-qty').value), u = dstNum(tr.querySelector('.dst-i-unit').value);
  if (q != null && u != null) tr.querySelector('.dst-i-amount').value = Math.round(q * u).toLocaleString();
  dstCheckRow(tr);
  dstUpdateTotal();
}
// 줄의 지금 값으로 반품인지 본다(구분에 「반품」이거나 수량·금액이 마이너스).
function dstRowIsReturn(tr) {
  return dstIsReturn({ kind: tr.querySelector('.dst-i-kind').value, qty: dstNum(tr.querySelector('.dst-i-qty').value), amount: dstNum(tr.querySelector('.dst-i-amount').value) });
}
function dstSetRowSign(tr, neg) {
  ['.dst-i-qty', '.dst-i-amount'].forEach(sel => {
    const inp = tr.querySelector(sel), n = dstNum(inp.value);
    if (n != null) inp.value = (neg ? -Math.abs(n) : Math.abs(n)).toLocaleString();
  });
}
// 구분을 「반품」으로 적으면 수량·금액을 마이너스로 바꾼다.
function dstSyncRowSign(tr) {
  if (DST_RET_RE.test(tr.querySelector('.dst-i-kind').value)) dstSetRowSign(tr, true);
  dstCheckRow(tr);
  dstUpdateTotal();
}
function dstToggleReturn(tr) {
  const kind = tr.querySelector('.dst-i-kind');
  if (dstRowIsReturn(tr)) {
    if (DST_RET_RE.test(kind.value)) kind.value = '';
    dstSetRowSign(tr, false);
  } else dstSetRowSign(tr, true);
  dstCheckRow(tr);
  dstUpdateTotal();
}
function dstCheckRow(tr) {
  const q = dstNum(tr.querySelector('.dst-i-qty').value), u = dstNum(tr.querySelector('.dst-i-unit').value), a = dstNum(tr.querySelector('.dst-i-amount').value);
  const flag = tr.querySelector('.dst-i-flag');
  const ret = dstRowIsReturn(tr);
  tr.classList.toggle('dst-ret-row', ret);
  const rb = tr.querySelector('.dst-ret-btn');
  if (rb) { rb.classList.toggle('active', ret); rb.title = ret ? '반품 해제 — 수량·금액을 플러스로 되돌립니다' : '반품 줄로 바꾸기 — 수량·금액이 마이너스(−)가 되어 합계에서 빠집니다'; }
  const bad = q != null && u != null && a != null && Math.round(Math.abs(q) * Math.abs(u)) !== Math.abs(a);
  flag.innerHTML = bad ? '<span class="dst-warn" title="수량×단가가 금액과 다릅니다">⚠</span>' : (tr.dataset.ocrName ? `<span class="text-muted" title="사진에서 「${dstEsc(tr.dataset.ocrName)}」로 읽은 것을 등록된 이름으로 바꿨습니다">✎</span>` : '');
}
function dstCollectItems() {
  return [...document.querySelectorAll('#dst-items-body tr')].map(tr => {
    const it = {
      name: tr.querySelector('.dst-i-name').value.trim(),
      spec: tr.querySelector('.dst-i-spec').value.trim(),
      kind: tr.querySelector('.dst-i-kind').value.trim(),
      qty: dstNum(tr.querySelector('.dst-i-qty').value),
      unitPrice: dstNum(tr.querySelector('.dst-i-unit').value),
      amount: dstNum(tr.querySelector('.dst-i-amount').value),
    };
    if (tr.dataset.ocrName && tr.dataset.ocrName !== it.name) it.ocrName = tr.dataset.ocrName;
    return dstSignItem(it);
  }).filter(it => it.name || it.qty != null || it.amount != null);
}
// 명세표 합계는 사진에서 읽은 값으로 채우되 고칠 수 있다(비우면 품목 금액 합계로 저장).
function dstStatedTotal() { return dstNum(document.getElementById('dst-stated-total')?.value); }
function dstUpdateTotal() {
  const sumEl = document.getElementById('dst-sum'), chk = document.getElementById('dst-total-check');
  if (!sumEl || !chk) return;
  const sum = dstSumItems(dstCollectItems());
  const stated = dstStatedTotal();
  sumEl.textContent = dstWon(sum);
  chk.innerHTML = stated == null ? '' : sum === stated ? '<span style="color:var(--green)">✅ 일치</span>' : '<span class="dst-warn">⚠ 다름 — 빠진 줄이나 숫자를 확인하세요</span>';
}

function dstRemovePhoto() {
  const st = dstState;
  if (!st) return;
  const wasMulti = st.extra.length > 0;
  if (st.cur) {
    // 2쪽부터: 그 쪽을 뺀다
    st.extra.splice(st.cur - 1, 1);
    st.cur = Math.min(st.cur, st.extra.length);
  } else if (st.extra.length) {
    // 1쪽을 빼면 2쪽이 1쪽이 된다
    const pg = st.extra.shift();
    Object.assign(st, { file: pg.file || null, imagePath: pg.path || null, removeImage: false, rotation: pg.rotation || 0,
      autoOrient: !!pg.autoOrient, autoRotated: !!pg.autoRotated, parsed: pg.parsed || null, mainText: pg.text || '' });
    st.pageBlob = pg.blob || null;
  } else {
    st.file = null;
    st.rotation = 0;
    st.parsed = null;
    st.mainText = '';
    if (st.imagePath) st.removeImage = true;
  }
  dstShowOcrText(st);
  dstRenderPhoto();
  if (wasMulti) {
    dstSetStatus(dstRefillFromPages() ? '쪽을 뺐습니다. 남은 쪽의 품목으로 표를 다시 채웠습니다.'
      : '쪽을 뺐습니다. 뺀 쪽에서 읽은 품목이 표에 남아 있으면 ✕로 지우세요.', 'warn');
  }
}
function dstPickReplacePhoto() {
  const inp = document.getElementById('dst-file-one');
  inp.value = '';
  inp.click();
}
function dstOnReplacePhoto(input) {
  const f = input.files && input.files[0];
  input.value = '';
  const st = dstState;
  if (!f || !st) return;
  const pg = dstCurPage();
  if (pg) {
    Object.assign(pg, { file: f, path: null, blob: null, rotation: 0, autoOrient: true, autoRotated: false, parsed: null, text: '', failed: false, replaced: true });
    dstRenderPhoto();
    dstReadExtra(st.cur - 1);
    return;
  }
  st.file = f;
  st.pageBlob = null;
  st.rotation = 0;
  st.autoOrient = true;
  st.autoRotated = false;
  dstRenderPhoto();
  dstRunOcrAll();
}

async function dstMakeUploadBlob(blob, rotation) {
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const c = dstDrawRotated(bmp, rotation, 1800);
    bmp.close?.();
    const out = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
    return out || blob;
  } catch (e) { return blob; }
}
function dstNewPath() {
  const id = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  return `statements/${id}.jpg`;
}

async function saveDrugStatement() {
  const st = dstState;
  if (!st || st.busy) return;
  const tradeDate = document.getElementById('dst-date').value;
  if (!tradeDate) { alert('거래일을 입력하세요.'); return; }
  const items = dstCollectItems();
  if (items.some(it => !it.name)) { alert('품목명이 비어 있는 줄이 있습니다. 채우거나 ✕로 지우세요.'); return; }
  if (!items.length && !confirm('품목이 없습니다. 그래도 저장할까요?')) return;
  const fid = document.getElementById('dst-farm').value;
  const f = fid ? load('farms').find(x => x.id === fid) : null;
  if (!f) {
    if (!st.printedName) { alert('농장을 고르세요.\n(목록에 없는 농장이면 「농장 등록/관리」에서 먼저 등록하세요)'); return; }
    if (!confirm(`등록된 농장을 고르지 않았습니다.\n명세표에 적힌 「${st.printedName}」(으)로 저장할까요?`)) return;
  }
  const stated = dstStatedTotal();
  const sum = dstSumItems(items);
  const totalAmount = stated != null ? stated : (items.length ? sum : null);
  if (stated != null && items.length && sum !== stated &&
      !confirm(`품목 금액 합계(${dstWon(sum)})가 명세표 합계(${dstWon(stated)})와 다릅니다.\n그래도 저장할까요?`)) return;

  const dup = load('drugStatements').find(s => s.id !== st.editingId && s.tradeDate === tradeDate &&
    (f ? s.farmId === f.id : (s.farmName === st.printedName)) && Number(dstTotalOf(s)) === Number(totalAmount ?? sum));
  if (dup && !confirm('같은 날짜·농장·금액의 명세표가 이미 저장되어 있습니다(같은 명세표를 두 번 스캔했을 수 있습니다).\n그래도 저장할까요?')) return;

  const rec = st.editingId ? load('drugStatements').find(s => s.id === st.editingId) : null;
  const obj = {
    tradeDate,
    farmId: f ? f.id : null,
    farmName: f ? f.name : st.printedName,
    owner: f ? f.owner : null,
    address: f ? f.address : (st.printedAddress || null),
    phone: f ? f.phone : (st.printedPhone || null),
    printedFarmName: st.printedName || null,
    items,
    totalAmount,
    balanceAmount: dstNum(document.getElementById('dst-balance')?.value),
    memo: document.getElementById('dst-memo').value.trim(),
    imagePath: st.imagePath && !st.removeImage ? st.imagePath : null,
    ocrText: st.ocrText || null,
    createdByEmail: rec ? rec.createdByEmail : await currentUserEmail(),
  };

  dstSetBusy(true);
  const uploaded = [];
  const upload = async (src, rot, label) => {
    if (label) dstSetStatus(`<span class="dst-spin"></span> 사진 올리는 중(${label})…`, 'busy');
    const up = await dstMakeUploadBlob(src, rot);
    const path = dstNewPath();
    const { error } = await sb.storage.from(DST_BUCKET).upload(path, up, { contentType: 'image/jpeg' });
    if (error) throw new Error('사진 올리기 실패: ' + error.message);
    uploaded.push(path);
    return path;
  };
  try {
    const many = st.extra.length > 0;
    // 새 사진이거나 돌려서 저장해야 하면 똑바로 세운 JPEG로 올린다. 실패하면 저장을 멈춘다.
    if (st.file || (st.rotation && st.imagePath && !st.removeImage)) {
      const src = await dstSourceBlob();
      if (src) obj.imagePath = await upload(src, st.rotation, many ? '1쪽' : '');
    }
    // 2쪽부터: 새 사진·돌린 사진은 올리고, 그대로인 저장 사진은 경로만 남긴다.
    const extraPaths = [];
    for (let i = 0; i < st.extra.length; i++) {
      const pg = st.extra[i];
      if (pg.file || (pg.rotation && pg.path)) {
        const src = await dstPageBlob(pg);
        if (!src) throw new Error(`${i + 2}쪽 사진을 불러오지 못했습니다`);
        extraPaths.push(await upload(src, pg.rotation, `${i + 2}쪽`));
      } else if (pg.path) extraPaths.push(pg.path);
    }
    if (!obj.imagePath && extraPaths.length) obj.imagePath = extraPaths.shift();
    obj.extraImagePaths = extraPaths;
    let saved;
    const write = () => (st.editingId ? updateRow('drugStatements', st.editingId, obj) : insertRow('drugStatements', obj));
    try {
      let balanceDropped = false;
      for (;;) {
        try { saved = await write(); break; }
        catch (e) {
          const msg = String(e.message || e);
          // 잔액 칸(balance_amount)을 아직 DB에 안 만들었으면 잔액만 빼고 저장한다 — 잔액은 인식 글자에서 다시 읽어 보여 준다.
          if (/balance_amount/.test(msg) && 'balanceAmount' in obj) { delete obj.balanceAmount; balanceDropped = true; continue; }
          // 여러 쪽 사진 칸(extra_image_paths)이 없으면: 사진이 1장이면 그 칸만 빼고 저장, 여러 장이면 멈춘다(사진을 잃지 않도록).
          if (/extra_image_paths/.test(msg) && 'extraImagePaths' in obj) {
            if (obj.extraImagePaths.length) throw new Error('2쪽부터의 사진을 저장할 칸이 데이터베이스에 아직 없습니다.\nSupabase SQL Editor에서 supabase/schema.sql을 다시 실행한 뒤 저장하세요.');
            delete obj.extraImagePaths; continue;
          }
          throw e;
        }
      }
      if (balanceDropped && !dstBalanceColumnWarned) {
        dstBalanceColumnWarned = true;
        alert('저장했습니다. 다만 「최종 잔액」을 저장할 칸이 데이터베이스에 아직 없어 잔액은 빼고 저장했습니다.\n\nSupabase SQL Editor에서 supabase/schema.sql을 다시 실행하면 잔액도 저장됩니다.\n(그 전까지 잔액은 사진에서 읽은 글자로 화면에 보여 줍니다.)');
      }
    } catch (e) {
      if (uploaded.length) { try { await sb.storage.from(DST_BUCKET).remove(uploaded); } catch (_) { /* 남아도 화면엔 영향 없음 */ } }
      throw e;
    }
    st.savedId = saved.id;
    // 뺐거나 바꾼 옛 사진은 지운다.
    const keep = new Set([saved.imagePath, ...(saved.extraImagePaths || [])].filter(Boolean));
    const stale = st.origPaths.filter(x => !keep.has(x));
    if (stale.length) {
      try { await sb.storage.from(DST_BUCKET).remove(stale); } catch (_) { /* 옛 사진 정리 실패는 무시 */ }
      stale.forEach(x => delete dstUrlCache[x]);
    }
  } catch (e) {
    dstSetBusy(false);
    dstSetStatus('저장하지 못했습니다. 다시 「저장」을 누르세요.', 'warn');
    alert('저장 실패: ' + (e.message || e));
    return;
  }
  const more = dstQueue.length;
  const savedId = st.savedId;
  closeDstEdit(true);
  renderDrugStatements();
  dstRevealSaved(savedId);
  if (more) dstOpenNext();
}

// 저장한 명세표가 목록 검색어(농장·약품)나 기간 선택에 걸려 안 보이면 「저장됐다는데 화면엔 없다」가 된다.
// 그럴 때는 걸리는 검색어·기간을 풀고, 저장한 줄을 잠깐 표시해 바로 찾을 수 있게 한다.
function dstRevealSaved(id) {
  if (!id || !load('drugStatements').some(s => s.id === id)) return;
  const visible = () => dstMatched().some(s => s.id === id) &&
    (() => { const from = dstPeriodFrom(); const r = load('drugStatements').find(s => s.id === id); return !from || !r.tradeDate || r.tradeDate >= from; })();
  const cleared = [];
  if (!visible()) {
    ['dst-farm-q', 'dst-drug-q'].forEach(k => { const el = document.getElementById(k); if (el && el.value.trim()) { el.value = ''; cleared.push(k === 'dst-farm-q' ? '농장 검색' : '약품 검색'); } });
    if (!visible()) { const p = document.getElementById('dst-period'); if (p && p.value) { p.value = ''; cleared.push('기간 선택'); } }
    renderDrugStatements();
  }
  const row = document.querySelector(`#dst-tbody tr[data-id="${id}"]`);
  if (row) {
    row.classList.add('dst-just-saved');
    row.scrollIntoView({ block: 'nearest' });
    setTimeout(() => row.classList.remove('dst-just-saved'), 4000);
  }
  const note = document.getElementById('dst-period-note');
  if (cleared.length && note) {
    note.style.display = '';
    note.innerHTML = `방금 저장한 명세표가 보이도록 <strong>${cleared.join('·')}</strong>을(를) 풀었습니다.`;
  }
}

// ─── 상세 보기 ─────────────────────────────────────────────────────────────
async function dstSignedUrl(path) {
  const c = dstUrlCache[path];
  if (c && c.exp > Date.now()) return c.url;
  try {
    const { data, error } = await sb.storage.from(DST_BUCKET).createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return null;
    dstUrlCache[path] = { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 };
    return data.signedUrl;
  } catch (e) { return null; }
}

async function openDrugStatementView(id) {
  const s = load('drugStatements').find(x => x.id === id);
  if (!s) return;
  dstViewId = id;
  const f = dstFarmOf(s);
  const items = s.items || [];
  const sum = dstSumItems(items);
  document.getElementById('dst-view-title').textContent = `거래명세표 · ${s.tradeDate || ''}`;
  const body = document.getElementById('dst-view-body');
  body.innerHTML = `
    <div class="dst-view-grid">
      <div>
        <div class="dst-view-farm">
          <div><strong style="font-size:15px">${dstEsc(f.name)}</strong> ${dstEsc(f.owner)} ${f.linked ? '' : '<span class="badge badge-amber">등록 농장과 연결 안 됨</span>'}</div>
          <div class="text-muted">${dstEsc(f.address || '')}${f.phone ? ' · ' + dstEsc(f.phone) : ''}</div>
          ${s.printedFarmName && s.printedFarmName !== f.name ? `<div class="text-muted">명세표 표기: ${dstEsc(s.printedFarmName)}</div>` : ''}
        </div>
        <div class="tbl-wrap"><table>
          <thead><tr><th>품목</th><th>규격</th><th>구분</th><th style="text-align:right">수량</th><th style="text-align:right">단가</th><th style="text-align:right">금액</th></tr></thead>
          <tbody>${items.map(it => `<tr${dstIsReturn(it) ? ' class="dst-ret-row"' : ''}><td>${dstEsc(it.name)}${dstRetBadge(it)}</td><td>${dstEsc(it.spec || '')}</td><td>${dstEsc(it.kind || '')}</td><td style="text-align:right">${dstFmtQty(it)}</td><td style="text-align:right">${dstWon(it.unitPrice)}</td><td style="text-align:right">${dstWon(dstAmt(it))}</td></tr>`).join('') || '<tr><td colspan="6" class="text-muted">품목 없음</td></tr>'}</tbody>
          <tfoot><tr><td colspan="5" style="text-align:right"><strong>합계</strong></td><td style="text-align:right"><strong>${dstWon(dstTotalOf(s))}</strong>${s.totalAmount != null && items.length && sum !== Number(s.totalAmount) ? `<div class="dst-warn" style="font-size:11px">품목 합 ${dstWon(sum)}</div>` : ''}</td></tr>
          <tr><td colspan="5" style="text-align:right"><strong>최종 잔액</strong>${s.balanceAmount == null && dstBalanceOf(s) != null ? ' <span class="text-muted" style="font-size:11px">(인식 글자에서 읽음)</span>' : ''}</td><td style="text-align:right"><strong class="dst-balance-sum">${dstBalanceOf(s) != null ? dstWon(dstBalanceOf(s)) : '-'}</strong>${dstBalanceOf(s) == null ? '<div class="text-muted" style="font-size:11px">명세표에서 잔액을 읽지 못했습니다 — 「수정」에서 적을 수 있습니다</div>' : ''}</td></tr></tfoot>
        </table></div>
        ${s.memo ? `<div style="margin-top:8px">📝 ${dstEsc(s.memo)}</div>` : ''}
      </div>
      <div class="dst-view-photo${dstPathsOf(s).length > 1 ? ' multi' : ''}" id="dst-view-photo">${s.imagePath ? '<span class="text-muted">사진 불러오는 중…</span>' : '<span class="text-muted">저장된 사진이 없습니다</span>'}</div>
    </div>`;
  openModal('modal-dst-view');
  const paths = dstPathsOf(s);
  if (paths.length) {
    const urls = await Promise.all(paths.map(dstSignedUrl));
    const box = document.getElementById('dst-view-photo');
    if (dstViewId !== id || !box) return;
    const many = paths.length > 1;
    // 여러 쪽이면 1쪽부터 차례로 쌓아 보여 준다(누르면 그 쪽을 크게).
    box.innerHTML = urls.map((url, i) => `${many ? `<div class="dst-view-page-label">${i + 1}쪽</div>` : ''}${url
      ? `<a href="${dstEsc(url)}" target="_blank" rel="noopener" title="크게 보기"><img src="${dstEsc(url)}" alt="거래명세표 사진${many ? ` ${i + 1}쪽` : ''}"></a>`
      : '<span class="text-muted">사진을 불러오지 못했습니다</span>'}`).join('');
  }
}
function dstPathsOf(s) { return [s.imagePath, ...(s.extraImagePaths || [])].filter(Boolean); }
function dstEditFromView() {
  const id = dstViewId;
  closeModal('modal-dst-view');
  if (id) { dstQueue = []; openDrugStatementModal(id, null); }
}
async function deleteDrugStatement() {
  const s = load('drugStatements').find(x => x.id === dstViewId);
  if (!s) return;
  const f = dstFarmOf(s);
  const paths = dstPathsOf(s);
  if (!confirm(`${s.tradeDate} ${f.name} 거래명세표를 삭제할까요?${paths.length ? `\n(사진${paths.length > 1 ? ` ${paths.length}장` : ''}도 함께 지워집니다)` : ''}`)) return;
  try {
    await deleteRow('drugStatements', s.id);
  } catch (e) { alert('삭제 실패: ' + e.message); return; }
  if (paths.length) { try { await sb.storage.from(DST_BUCKET).remove(paths); } catch (_) { /* 사진 정리 실패는 무시 */ } }
  closeModal('modal-dst-view');
  renderDrugStatements();
}

function showDrugStatementsPage() {
  dstInitDropPaste();
  renderDrugStatements();
}
