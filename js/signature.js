// 서명·도장 공용 부품 — 입식신고(js/placementReport.js)와 산란성계 출하대장(js/henShipment.js)이 함께 쓴다.
//  · sigPadCreate(canvasId)   손가락(마우스·펜)으로 쓰는 서명칸
//  · sealMakeDataUrl(name)    이름으로 빨간 원형 도장 그림(PNG) 만들기, sealLoadFont로 글꼴을 먼저 받는다
//  · signOf(rec, signer)      출력에 찍을 그림 — 저장된 서명 그림, 없으면(손 서명을 고른 적이 없을 때) 이름 도장
// 손 서명을 쓰는 기능 파일(처방전·이동승인서·출하대장·부검소견서·입식신고)보다 먼저 읽혀야 한다(index.html의 script 순서).

// ─── 서명칸 ────────────────────────────────────────────────────────────────
// 캔버스에 손가락(마우스·펜)으로 그린 획을 점 목록으로 들고 있다가 매번 다시 그린다(화면 회전 등으로
// 캔버스 크기가 바뀌어도 획이 사라지지 않게). 편집으로 열면 저장된 서명 이미지를 바탕에 깔아 두고,
// 「지우기」를 누르기 전까지는 그대로 다시 저장한다(새 획을 그으면 그 위에 덧그린 그림으로 저장).
// 서명칸(높이 170px)에 쓴 서명이 인쇄에선 높이 13mm 안팎으로 줄어든다. 2.6px이면 0.3mm쯤이라 흐려 보여
// 굵은 펜(약 0.6mm) 느낌이 나도록 5.5px로 그린다.
const SIG_LINE = 5.5; // 손 서명 선 굵기(px)

// canvasId: 서명칸 <canvas>, modalId: 그 서명칸이 든 모달(열려 있을 때만 창 크기 변화에 다시 그린다),
// onChange: 획을 다 긋거나 지웠을 때(서명됨/없음 안내를 고치는 데 쓴다).
function sigPadCreate(canvasId, { modalId, onChange } = {}) {
  const st = { strokes: [], cur: null, base: null, baseUrl: null };
  const canvas = () => document.getElementById(canvasId);
  const changed = () => { if (onChange) onChange(); };

  function bind() {
    const c = canvas();
    if (!c || c.dataset.bound) return;
    c.dataset.bound = '1';
    const pos = e => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (_) { /* 일부 브라우저 */ }
      st.cur = [pos(e)];
      st.strokes.push(st.cur);
      redraw();
    });
    c.addEventListener('pointermove', e => {
      if (!st.cur) return;
      e.preventDefault();
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      (evs.length ? evs : [e]).forEach(ev => st.cur.push(pos(ev)));
      redraw();
    });
    const end = () => { if (st.cur) { st.cur = null; changed(); } };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('lostpointercapture', end);
    window.addEventListener('resize', () => {
      if (!modalId || document.getElementById(modalId)?.classList.contains('open')) redraw();
    });
  }

  function reset(dataUrl) {
    bind();
    st.strokes = []; st.cur = null; st.base = null; st.baseUrl = dataUrl || null;
    if (dataUrl) {
      const img = new Image();
      img.onload = () => { if (st.baseUrl === dataUrl) { st.base = img; redraw(); } };
      img.src = dataUrl;
    }
    // 모달이 막 열려 레이아웃이 잡힌 뒤에 크기를 잰다(숨겨진 동안은 폭이 0).
    requestAnimationFrame(() => { redraw(); changed(); });
  }

  function clear() {
    st.strokes = []; st.cur = null; st.base = null; st.baseUrl = null;
    redraw(); changed();
  }

  function redraw() {
    const c = canvas();
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (st.base) {
      const b = st.base;
      const s = Math.min((w - 8) / b.width, (h - 8) / b.height, 1.5);
      ctx.drawImage(b, (w - b.width * s) / 2, (h - b.height * s) / 2, b.width * s, b.height * s);
    }
    ctx.strokeStyle = '#111';
    ctx.lineWidth = SIG_LINE;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of st.strokes) {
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

  // 서명 → 획이 있는 부분만 잘라 낸 PNG(data URL). 새 획이 없으면 원래 서명을 그대로 돌려준다.
  function exportPng() {
    if (!st.strokes.length) return st.baseUrl || null;
    const c = canvas();
    redraw();
    const W = c.width, H = c.height;
    if (!W || !H) return st.baseUrl || null;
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

  return { st, bind, reset, clear, redraw, exportPng, hasInk: () => !!(st.strokes.length || st.baseUrl) };
}

// PNG data URL의 IHDR에서 가로·세로 픽셀을 읽는다(인쇄 때 서명 크기를 mm로 정해 두기 위해 —
// html2canvas는 object-fit을 그리지 못해 크기를 직접 계산해 줘야 PDF·카톡 이미지에서도 비율이 맞는다).
// 수의사 본인이 서명하는 서류(이동승인서 확인자·부검소견서 발급자)는 손 서명을 이 기기에 하나만 기억해
// 서로 같이 쓴다 — 어느 서류에서 한 번 써 두면 다른 서류의 새 건에도 그대로 나온다.
// 'mpSignature'는 이동승인서에서 먼저 쓰던 저장 이름이라 그대로 읽는다.
function vetLastSignature() {
  try { return localStorage.getItem('vetSignature') || localStorage.getItem('mpSignature') || null; } catch (_) { return null; }
}
function vetRememberSignature(url) {
  if (!url) return;
  try { localStorage.setItem('vetSignature', url); } catch (_) { /* 저장 공간이 없으면 기억만 못 한다 */ }
}

function sigPngSize(dataUrl) {
  try {
    const b64 = String(dataUrl).split(',')[1] || '';
    const bin = atob(b64.slice(0, 44));
    const u32 = o => ((bin.charCodeAt(o) << 24) | (bin.charCodeAt(o + 1) << 16) | (bin.charCodeAt(o + 2) << 8) | bin.charCodeAt(o + 3)) >>> 0;
    const w = u32(16), h = u32(20);
    return w && h ? { w, h } : null;
  } catch (_) { return null; }
}

// ─── 도장 ──────────────────────────────────────────────────────────────────
// 신고인 이름으로 빨간 원형 도장 그림(PNG)을 만든다. 2자는 세로, 3자는 성을 오른쪽에 크게 + 이름 두 자를
// 왼쪽에 세로로, 4자 이상은 오른쪽 줄부터 위→아래로 읽는 전통 배치. 글자는 칸을 채우게 늘리고 획을 고르게
// 굵혀 인장처럼 보이게 하며, 잉크 빈틈·얼룩은 이름을 씨앗으로 만들어 같은 이름이면 늘 같은 도장이 나온다.
// 글꼴은 나눔명조 ExtraBold(구글 폰트, 필요한 글자만 받음) → 기기의 명조 순. 그림을 PNG로 저장해 두므로
// 인쇄·PDF·카톡은 어느 기기에서 열어도 같은 도장이 찍힌다.
const SEAL_FONT = '"Nanum Myeongjo","Batang","AppleMyungjo","Noto Serif KR","Noto Serif CJK KR",serif';
const SEAL_COLOR = '#c8161e';
function sealName(name) { return String(name || '').replace(/[^\p{L}]/gu, '').slice(0, 6); }
function sealSeededRandom(str) {
  let h = 1779033703 ^ str.length;
  for (const ch of str) { h = Math.imul(h ^ ch.codePointAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
function sealCells(n, x, y, w, h, gap) {
  const col = (cx, cw, k) => Array.from({ length: k }, (_, i) => ({ x: cx, y: y + i * (h + gap) / k, w: cw, h: (h + gap) / k - gap }));
  if (n <= 2) return col(x, w, n);
  const right = n === 3 ? 1 : Math.ceil(n / 2), cw = (w - gap) / 2;
  return [...col(x + cw + gap, cw, right), ...col(x, cw, n - right)];
}
function sealMakeDataUrl(name, opt = {}) {
  const chars = [...sealName(name)];
  if (!chars.length) return null;
  const S = 320, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rnd = sealSeededRandom(chars.join(''));
  const cx = S / 2, cy = S / 2, R = S / 2 - 4, ring = S * (opt.ring || 0.06);
  ctx.fillStyle = SEAL_COLOR;
  // 테두리 — 아주 조금 울퉁불퉁한 고리(바깥 원 − 안쪽 원)
  const ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  const rr = (base, a) => base + S * (0.004 * Math.sin(3 * a + ph[0]) + 0.003 * Math.sin(5 * a + ph[1]) + 0.002 * Math.sin(11 * a + ph[2]));
  ctx.beginPath();
  for (let i = 0; i <= 180; i++) { const a = i / 180 * Math.PI * 2, r = rr(R, a); ctx[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  for (let i = 180; i >= 0; i--) { const a = i / 180 * Math.PI * 2, r = rr(R - ring, a + 1); ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  ctx.fill('evenodd');
  // 글자 — 칸을 꽉 채우게 늘려 그린다(인장 글씨처럼). 지나친 찌그러짐은 maxStretch로 막고,
  // 명조의 가는 가로획이 묻히지 않게 글자 층을 사방으로 조금씩 겹쳐 찍어 획을 고르게 굵힌다.
  const Ri = R - ring - S * 0.03, side = Ri * (opt.box || 1.5), gap = S * 0.04;
  const g = document.createElement('canvas'); g.width = g.height = S;
  const gx = g.getContext('2d');
  const F = 200; gx.font = `800 ${F}px ${SEAL_FONT}`; gx.textBaseline = 'alphabetic'; gx.textAlign = 'left'; gx.fillStyle = SEAL_COLOR;
  sealCells(chars.length, cx - side / 2, cy - side / 2, side, side, gap).forEach((cell, i) => {
    const m = gx.measureText(chars[i]);
    const L = m.actualBoundingBoxLeft, gw = L + m.actualBoundingBoxRight, A = m.actualBoundingBoxAscent, gh = A + m.actualBoundingBoxDescent;
    let sx = cell.w / gw, sy = cell.h / gh;
    const maxStretch = opt.maxStretch || 1.7;
    if (sx / sy > maxStretch) sx = sy * maxStretch; else if (sy / sx > maxStretch) sy = sx * maxStretch;
    const dx = cell.x + (cell.w - gw * sx) / 2, dy = cell.y + (cell.h - gh * sy) / 2;
    gx.save(); gx.translate(dx, dy); gx.scale(sx, sy); gx.fillText(chars[i], L, A); gx.restore();
  });
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, Ri + S * 0.012, 0, Math.PI * 2); ctx.clip();
  const t = S * (opt.bold ?? 0.0055);
  for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; ctx.drawImage(g, t * Math.cos(a), t * Math.sin(a)); }
  ctx.drawImage(g, 0, 0);
  ctx.restore();
  // 잉크 — 작은 빈틈과 옅은 얼룩(이름마다 같은 모양)
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 70; i++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * R, r = S * (0.0015 + rnd() * rnd() * 0.006);
    ctx.globalAlpha = 0.25 + rnd() * 0.45;
    ctx.beginPath(); ctx.arc(cx + d * Math.cos(a), cy + d * Math.sin(a), r, 0, 6.283); ctx.fill();
  }
  for (let i = 0; i < 4; i++) {
    const a = rnd() * 6.283, d = rnd() * R * 0.8, r = S * (0.08 + rnd() * 0.1);
    const g = ctx.createRadialGradient(cx + d * Math.cos(a), cy + d * Math.sin(a), 0, cx + d * Math.cos(a), cy + d * Math.sin(a), r);
    g.addColorStop(0, 'rgba(0,0,0,' + (0.12 + rnd() * 0.12) + ')'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  // 색은 한 가지로, 투명도는 16단계로 맞춰 PNG를 작게(약 30KB → 서명 칸 하나에 충분한 해상도).
  const id = ctx.getImageData(0, 0, S, S), px = id.data;
  for (let k = 0; k < px.length; k += 4) { px[k] = 200; px[k + 1] = 22; px[k + 2] = 30; px[k + 3] = Math.round(px[k + 3] / 17) * 17; }
  ctx.putImageData(id, 0, 0);
  return c.toDataURL('image/png');
}

function sealLoadFont(text) {
  let css = document.getElementById('pr-seal-font-css');
  if (!css) {
    css = document.createElement('link');
    css.id = 'pr-seal-font-css'; css.rel = 'stylesheet';
    css.href = 'https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@800&display=swap';
    document.head.appendChild(css);
  }
  const sheet = css.sheet ? Promise.resolve() : new Promise(r => { css.addEventListener('load', r, { once: true }); css.addEventListener('error', r, { once: true }); });
  const load = sheet.then(() => document.fonts.load('800 48px "Nanum Myeongjo"', text || '가')).catch(() => {});
  return Promise.race([load, new Promise(r => setTimeout(r, 3000))]); // 못 받으면 기기 글꼴로 그린다
}

// ─── 출력용 서명/도장 고르기 ──────────────────────────────────────────────
// 저장된 서명 그림이 없는 건(과거 자료에서 옮긴 것, 도장 기능 전에 만든 것)은 「손 서명」을 고른 적이 없으면
// signer 이름으로 도장을 만들어 찍는다. 손 서명을 골라 비워 둔 건은 종이에 직접 서명하도록 비운다.
function signAutoSeal(rec, signer) { return !rec.signature && rec.signMode !== 'sign' && !!sealName(signer); }
function signOf(rec, signer) {
  if (rec.signature) return { url: rec.signature, seal: rec.signMode === 'seal' };
  if (signAutoSeal(rec, signer)) { const url = sealCachedUrl(signer); return url ? { url, seal: true } : null; }
  return null;
}
// 이름 도장은 이름마다 한 번만 그린다. 글꼴(구글 폰트)은 글자 묶음별로 따로 받으므로, 출력 전에
// 아직 받지 않은 글자만 받아 두고(sealPrepareFont) 그 전에 그린 도장은 버린다.
const sealCache = new Map();
const sealFontChars = new Set();
function sealCachedUrl(name) {
  const key = sealName(name);
  if (!sealCache.has(key)) sealCache.set(key, sealMakeDataUrl(name));
  return sealCache.get(key);
}
async function sealPrepareFont(names) {
  const need = [...new Set(names.map(sealName).join(''))].filter(ch => !sealFontChars.has(ch));
  if (!need.length) return;
  await sealLoadFont(need.join(''));
  need.forEach(ch => sealFontChars.add(ch));
  sealCache.clear();
}
