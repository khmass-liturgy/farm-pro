// ─── PaddleOCR(PP-OCR) 문자인식 엔진 ─────────────────────────────────────────
// 거래명세표처럼 표 안에 작은 글씨가 빽빽한 서류는 Tesseract가 한글·숫자를 자주 틀린다.
// PaddleOCR(github.com/PaddlePaddle/PaddleOCR)의 PP-OCR 모델을 ONNX Runtime Web으로 브라우저에서 돌린다.
//   - 글자 위치 찾기: PP-OCRv6_det_small (RapidOCR ONNX 변환본)
//   - 글자 읽기:      korean_PP-OCRv5_rec_mobile (한국어 전용 모델, RapidOCR ONNX 변환본)
// 두 모델은 RapidOCR(github.com/RapidAI/RapidOCR) v3.10.0이 공개한 파일을 그대로 쓰며,
// 내려받은 뒤 SHA-256을 RapidOCR default_models.yaml에 적힌 값과 대조해 바뀐 파일이면 쓰지 않는다.
// 사진은 서버로 보내지 않고 이 기기 안에서만 읽는다.
//
// 이 파일은 브라우저와 Node(시험용) 양쪽에서 돌도록 DOM에 기대지 않는 순수 함수로 되어 있다.
// 그림은 { data: RGBA 바이트, width, height } 꼴(ImageData와 같은 모양)로 주고받는다.

const PPOCR_ORT_VER = '1.24.3';
const PPOCR_ORT_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${PPOCR_ORT_VER}/dist/ort.wasm.min.js`;
const PPOCR_ORT_WASM = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${PPOCR_ORT_VER}/dist/`;
const PPOCR_MODELS = {
  det: {
    url: 'https://cdn.jsdelivr.net/npm/@deepailab/ocr-detector@3.10.0/PP-OCRv6_det_small.onnx',
    sha256: '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f',
    mb: 10,
  },
  rec: {
    url: 'https://cdn.jsdelivr.net/npm/@deepailab/ocr-recognizer-ko@3.10.0/korean_PP-OCRv5_rec_mobile.onnx',
    sha256: 'cd6e2ea50f6943ca7271eb8c56a877a5a90720b7047fe9c41a2e541a25773c9b',
    mb: 13.5,
  },
};
const PPOCR_CACHE = 'ppocr-models-v1';

// ── 그림 다루기 ─────────────────────────────────────────────────────────────
// 양선형 보간으로 (sx,sy,sw,sh) 구역을 dw×dh로 잘라 줄인다. 결과는 [B,G,R] 순서의 정규화된 CHW Float32.
// PaddleOCR은 OpenCV로 BGR 그림을 읽어 그 순서 그대로 정규화하므로 채널 순서를 똑같이 맞춘다.
function ppocrSampleCHW(img, sx, sy, sw, sh, dw, dh, mean, std, padW = dw) {
  const out = new Float32Array(3 * dh * padW);
  const { data, width, height } = img;
  const plane = dh * padW;
  const fx = sw / dw, fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const syf = Math.min(height - 1, Math.max(0, sy + (y + 0.5) * fy - 0.5));
    const y0 = Math.floor(syf), y1 = Math.min(height - 1, y0 + 1), wy = syf - y0;
    for (let x = 0; x < dw; x++) {
      const sxf = Math.min(width - 1, Math.max(0, sx + (x + 0.5) * fx - 0.5));
      const x0 = Math.floor(sxf), x1 = Math.min(width - 1, x0 + 1), wx = sxf - x0;
      const i00 = (y0 * width + x0) * 4, i01 = (y0 * width + x1) * 4, i10 = (y1 * width + x0) * 4, i11 = (y1 * width + x1) * 4;
      const o = y * padW + x;
      for (let c = 0; c < 3; c++) {
        const ch = 2 - c; // B,G,R ← RGBA
        const v = (data[i00 + ch] * (1 - wx) + data[i01 + ch] * wx) * (1 - wy) + (data[i10 + ch] * (1 - wx) + data[i11 + ch] * wx) * wy;
        out[c * plane + o] = (v / 255 - mean[c]) / std[c];
      }
    }
  }
  return out;
}

// ── 글자 위치 찾기(DB 후처리) ───────────────────────────────────────────────
// 확률 지도에서 0.3이 넘는 칸을 이어 덩어리로 묶고, 덩어리마다 평균 확률이 boxThresh 이상이면 글자 상자로 본다.
// 명세표는 미리 기울기를 바로잡아 넣으므로 회전 상자 대신 축에 나란한 상자로 충분하다.
function ppocrBoxesFromProb(prob, w, h, opt = {}) {
  const thresh = opt.thresh ?? 0.3, boxThresh = opt.boxThresh ?? 0.6, unclip = opt.unclip ?? 1.6;
  const lab = new Int32Array(w * h);
  const boxes = [];
  const stack = new Int32Array(w * h);
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (lab[start] || prob[start] <= thresh) continue;
    next++;
    let sp = 0; stack[sp++] = start; lab[start] = next;
    let minX = w, minY = h, maxX = -1, maxY = -1, sum = 0, n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      sum += prob[p]; n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (x > 0 && !lab[p - 1] && prob[p - 1] > thresh) { lab[p - 1] = next; stack[sp++] = p - 1; }
      if (x < w - 1 && !lab[p + 1] && prob[p + 1] > thresh) { lab[p + 1] = next; stack[sp++] = p + 1; }
      if (y > 0 && !lab[p - w] && prob[p - w] > thresh) { lab[p - w] = next; stack[sp++] = p - w; }
      if (y < h - 1 && !lab[p + w] && prob[p + w] > thresh) { lab[p + w] = next; stack[sp++] = p + w; }
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if (Math.min(bw, bh) < 3 || sum / n < boxThresh) continue;
    // DB는 글자 안쪽을 줄여 학습하므로 넓이×비율/둘레만큼 다시 넓힌다(unclip).
    const d = bw * bh * unclip / (2 * (bw + bh));
    // 덩어리의 2차 모멘트로 기울기를 잰다(가로로 긴 글자 줄만 기울기 추정에 쓴다).
    const mx = sx / n, my = sy / n;
    const angle = 0.5 * Math.atan2(2 * (sxy / n - mx * my), (sxx / n - mx * mx) - (syy / n - my * my)) * 180 / Math.PI;
    boxes.push({ x0: Math.max(0, minX - d), y0: Math.max(0, minY - d), x1: Math.min(w, maxX + 1 + d), y1: Math.min(h, maxY + 1 + d), score: sum / n, angle, len: bw });
  }
  return boxes;
}

// 글자 줄 덩어리 기울기의 가중 중앙값 = 사진 전체의 기울기(도, 시계 방향이 +).
function ppocrSkewFromBoxes(boxes) {
  const wide = boxes.filter(b => b.len >= 40 && (b.x1 - b.x0) > (b.y1 - b.y0) * 3 && Math.abs(b.angle) < 15);
  if (wide.length < 3) return 0;
  wide.sort((a, b) => a.angle - b.angle);
  const tot = wide.reduce((t, b) => t + b.len, 0);
  let acc = 0;
  for (const b of wide) { acc += b.len; if (acc >= tot / 2) return b.angle; }
  return 0;
}

// RGBA 그림을 가운데 기준으로 deg만큼 돌린다(빈 곳은 흰색). 시계 방향이 +.
function ppocrRotate(img, deg) {
  const { data, width: w, height: h } = img;
  const out = new Uint8ClampedArray(w * h * 4).fill(255);
  const a = -deg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
  const cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      const sx = c * dx - sn * dy + cx, sy = sn * dx + c * dy + cy;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
      const fx = sx - x0, fy = sy - y0, o = (y * w + x) * 4;
      const i00 = (y0 * w + x0) * 4, i01 = i00 + 4, i10 = i00 + w * 4, i11 = i10 + 4;
      for (let k = 0; k < 3; k++) out[o + k] = (data[i00 + k] * (1 - fx) + data[i01 + k] * fx) * (1 - fy) + (data[i10 + k] * (1 - fx) + data[i11 + k] * fx) * fy;
    }
  }
  return { data: out, width: w, height: h };
}

// ── 글자 읽기(CTC) ───────────────────────────────────────────────────────────
function ppocrCtcDecode(logits, T, C, chars) {
  let text = '', last = -1, confSum = 0, confN = 0;
  for (let t = 0; t < T; t++) {
    let best = 0, bv = -Infinity;
    const o = t * C;
    for (let c = 0; c < C; c++) { const v = logits[o + c]; if (v > bv) { bv = v; best = c; } }
    if (best !== 0 && best !== last) { text += chars[best] ?? ''; confSum += bv; confN++; }
    last = best;
  }
  return { text, score: confN ? confSum / confN : 0 };
}

// 상자들을 줄 단위로 묶고 왼쪽부터 이어 붙인다. 표의 칸 사이가 멀면 공백 두 칸으로 띄워
// 기존 명세표 해석기(dstParseOcrText)가 Tesseract 결과와 같은 모양으로 읽게 한다.
// 사진이 조금 기울어도 줄이 섞이지 않도록, 줄 전체 평균이 아니라 바로 왼쪽 상자와 높이를 비교해 잇는다.
function ppocrAssembleLines(items) {
  const rows = [];
  const cyOf = b => (b.y0 + b.y1) / 2;
  [...items].sort((a, b) => a.x0 - b.x0).forEach(it => {
    const cy = cyOf(it), hh = it.y1 - it.y0;
    let row = null, bestD = Infinity;
    for (const r of rows) {
      const last = r.items[r.items.length - 1];
      if (last.x1 > it.x0 + hh * 0.5) continue; // 겹치는 상자는 같은 줄이 아니다
      const d = Math.abs(cy - cyOf(last));
      if (d < Math.min(hh, last.y1 - last.y0) * 0.55 && d < bestD) { bestD = d; row = r; }
    }
    if (row) row.items.push(it);
    else rows.push({ items: [it] });
  });
  rows.forEach(r => { r.y0 = Math.min(...r.items.map(i => i.y0)); r.y1 = Math.max(...r.items.map(i => i.y1)); r.cy = cyOf(r.items[0]); });
  rows.sort((a, b) => a.cy - b.cy);
  return rows.map(r => {
    r.items.sort((a, b) => a.x0 - b.x0);
    let s = '';
    r.items.forEach((it, i) => {
      if (i) { const gap = it.x0 - r.items[i - 1].x1; s += gap > (r.y1 - r.y0) * 1.2 ? '  ' : ' '; }
      s += it.text;
    });
    const x0 = Math.min(...r.items.map(i => i.x0)), x1 = Math.max(...r.items.map(i => i.x1));
    const conf = r.items.reduce((t, i) => t + i.score, 0) / r.items.length;
    return { text: s, bbox: { x0, y0: r.y0, x1, y1: r.y1 }, confidence: conf * 100, words: r.items };
  });
}

// ── 엔진 ────────────────────────────────────────────────────────────────────
// ort: onnxruntime 모듈, det/rec: InferenceSession, chars: ['blank', ...사전, ' ']
async function ppocrDetect(engine, img, opt) {
  const { ort, det } = engine;
  // 긴 변을 maxSide(기본 1920)에 맞추고 32의 배수로 맞춘다(DB 모델 입력 조건).
  const maxSide = opt.maxSide || 1920;
  const s = Math.min(1, maxSide / Math.max(img.width, img.height));
  const dw = Math.max(32, Math.round(img.width * s / 32) * 32), dh = Math.max(32, Math.round(img.height * s / 32) * 32);
  const detIn = ppocrSampleCHW(img, 0, 0, img.width, img.height, dw, dh, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
  const detOut = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', detIn, [1, 3, dh, dw]) });
  const prob = detOut[det.outputNames[0]].data;
  const rx = img.width / dw, ry = img.height / dh;
  const raw = ppocrBoxesFromProb(prob, dw, dh, opt);
  return { skew: ppocrSkewFromBoxes(raw), boxes: raw.map(b => ({ x0: b.x0 * rx, y0: b.y0 * ry, x1: b.x1 * rx, y1: b.y1 * ry, detScore: b.score })) };
}

async function ppocrRun(engine, img, opt = {}) {
  const { ort, rec, chars } = engine;
  const t0 = Date.now();
  let { boxes, skew } = await ppocrDetect(engine, img, opt);
  // 0.3° 넘게 기울었으면 바로 세워 다시 찾는다(줄이 비스듬하면 표의 칸이 다른 줄과 섞인다).
  let deskew = 0;
  if (!opt.noDeskew && Math.abs(skew) >= 0.3) {
    deskew = -skew;
    img = ppocrRotate(img, deskew);
    ({ boxes } = await ppocrDetect(engine, img, opt));
  }
  const t1 = Date.now();
  const items = [];
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    if (bw < 4 || bh < 4) continue;
    // 세로로 긴 상자(세로쓰기 '공급자' 등)는 표 내용이 아니므로 건너뛴다.
    if (bh > bw * 1.6) continue;
    const H = 48, W = Math.max(16, Math.min(3200, Math.ceil(H * bw / bh)));
    const recIn = ppocrSampleCHW(img, b.x0, b.y0, bw, bh, W, H, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
    const out = await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', recIn, [1, 3, H, W]) });
    const t = out[rec.outputNames[0]];
    const [, T, C] = t.dims;
    const r = ppocrCtcDecode(t.data, T, C, chars);
    if (r.text.trim()) items.push({ ...b, text: r.text.trim(), score: r.score });
    if (opt.onProgress) opt.onProgress((i + 1) / boxes.length);
  }
  const lines = ppocrAssembleLines(items);
  const text = lines.map(l => l.text).join('\n');
  const confidence = lines.length ? lines.reduce((t, l) => t + l.confidence, 0) / lines.length : 0;
  return { text, lines, confidence, boxes: items.length, deskew, ms: { det: t1 - t0, rec: Date.now() - t1 } };
}

function ppocrCharsFromMeta(meta) {
  const dict = String(meta || '').split(/\r?\n/);
  if (dict.length && dict[dict.length - 1] === '') dict.pop();
  return ['blank', ...dict, ' '];
}

// ── 브라우저: 엔진 불러오기 ───────────────────────────────────────────────────
// 처음 한 번은 모델 두 개(약 24MB)와 ONNX Runtime(약 12MB)을 내려받는다. 모델은 브라우저 저장소(Cache Storage)에
// 넣어 두고 다음부터는 저장해 둔 것을 쓴다. 어느 단계든 실패하면 null을 돌려 Tesseract로 읽게 한다.
const PPOCR_ORT_SRI = 'sha384-1SBQgvQsxJRGAOAJ6K2nPaLO1SKelZwoF+biXgv2/D9fPspYLhvG4WIMDb/BUoJC';
const PPOCR_DICT_URL = 'js/vendor/ppocr/korean_dict.txt?v=1';
let ppocrEnginePromise = null;
let ppocrDisabledReason = '';

function ppocrLoadOrt() {
  if (window.ort) return Promise.resolve(window.ort);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PPOCR_ORT_URL; s.integrity = PPOCR_ORT_SRI; s.crossOrigin = 'anonymous';
    s.onload = () => (window.ort ? resolve(window.ort) : reject(new Error('ONNX Runtime을 불러오지 못했습니다.')));
    s.onerror = () => { s.remove(); reject(new Error('ONNX Runtime을 내려받지 못했습니다.')); };
    document.head.appendChild(s);
  });
}

async function ppocrSha256Hex(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// 모델 파일을 저장소에서 꺼내거나 내려받는다. 내려받는 동안 onBytes(받은 바이트)를 부른다.
async function ppocrFetchModel(m, onBytes) {
  let cache = null;
  try { cache = await caches.open(PPOCR_CACHE); } catch (e) { /* 사생활 보호 모드 등: 매번 내려받는다 */ }
  if (cache) {
    const hit = await cache.match(m.url);
    if (hit) {
      const buf = await hit.arrayBuffer();
      if (await ppocrSha256Hex(buf) === m.sha256) { onBytes(buf.byteLength, true); return buf; }
      await cache.delete(m.url);
    }
  }
  const res = await fetch(m.url, { mode: 'cors' });
  if (!res.ok) throw new Error(`모델을 내려받지 못했습니다(${res.status}).`);
  let buf;
  if (res.body && res.body.getReader) {
    const reader = res.body.getReader();
    const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.byteLength; onBytes(got, false);
    }
    const all = new Uint8Array(got); let o = 0;
    parts.forEach(p => { all.set(p, o); o += p.byteLength; });
    buf = all.buffer;
  } else buf = await res.arrayBuffer();
  if (await ppocrSha256Hex(buf) !== m.sha256) throw new Error('내려받은 모델 파일이 원본과 다릅니다(SHA-256 불일치).');
  if (cache) { try { await cache.put(m.url, new Response(buf.slice(0), { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (e) { /* 저장 공간 부족: 다음에 다시 받는다 */ } }
  return buf;
}

// onProgress({ stage: 'download'|'cache'|'init', pct }) — 화면에 진행 상황을 보여주는 데 쓴다.
function ppocrGetEngine(onProgress) {
  if (ppocrEnginePromise) return ppocrEnginePromise;
  ppocrEnginePromise = (async () => {
    if (!window.WebAssembly || !window.crypto?.subtle || !window.fetch) throw new Error('이 브라우저는 새 문자인식 엔진을 지원하지 않습니다.');
    const ort = await ppocrLoadOrt();
    ort.env.wasm.wasmPaths = PPOCR_ORT_WASM;
    ort.env.wasm.numThreads = (self.crossOriginIsolated && navigator.hardwareConcurrency > 1) ? Math.min(4, navigator.hardwareConcurrency) : 1;
    const total = (PPOCR_MODELS.det.mb + PPOCR_MODELS.rec.mb) * 1048576;
    const got = { det: 0, rec: 0 }; let fromCache = true;
    const tick = (k, n, cached) => {
      got[k] = n; if (!cached) fromCache = false;
      if (onProgress) onProgress({ stage: fromCache ? 'cache' : 'download', pct: Math.min(0.99, (got.det + got.rec) / total) });
    };
    const [detBuf, recBuf, dictText] = await Promise.all([
      ppocrFetchModel(PPOCR_MODELS.det, (n, c) => tick('det', n, c)),
      ppocrFetchModel(PPOCR_MODELS.rec, (n, c) => tick('rec', n, c)),
      fetch(PPOCR_DICT_URL).then(r => { if (!r.ok) throw new Error('글자 사전을 불러오지 못했습니다.'); return r.text(); }),
    ]);
    if (onProgress) onProgress({ stage: 'init' });
    const so = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
    const det = await ort.InferenceSession.create(new Uint8Array(detBuf), so);
    const rec = await ort.InferenceSession.create(new Uint8Array(recBuf), so);
    const chars = ppocrCharsFromMeta(dictText);
    return { ort, det, rec, chars };
  })();
  ppocrEnginePromise.catch(e => { ppocrDisabledReason = e?.message || String(e); ppocrEnginePromise = null; });
  return ppocrEnginePromise;
}

// 캔버스를 읽어 { text, lines, confidence } 를 돌려준다(Tesseract recognize()의 data와 비슷한 모양).
async function ppocrRecognizeCanvas(canvas, opt = {}) {
  const engine = await ppocrGetEngine(opt.onLoad);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return ppocrRun(engine, img, opt);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PPOCR_MODELS, ppocrRun, ppocrRotate, ppocrSkewFromBoxes, ppocrCharsFromMeta, ppocrBoxesFromProb, ppocrCtcDecode, ppocrAssembleLines, ppocrSampleCHW };
}
