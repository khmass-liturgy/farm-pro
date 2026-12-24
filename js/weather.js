// ─── 사이드바: 오늘의 날씨 · 이상기후 징후 ─────────────────────────────────────
// pb 저장소(khmass-liturgy/pb) index.html의 「날씨예측」 탭과 「이상기온 예측」 코드를 옮겨 온 것이다.
//  · 예보: MET Norway(Yr.no, api.met.no) — 무료·키 불필요·CORS 허용. 응답(시간대별)을 pb의 metConvert와 같은 규칙으로
//    Open-Meteo 모양({daily,hourly})으로 바꾼다. 직접 호출이 막히면 pb가 서버에서 미리 받아 커밋해 둔 전국 33개 지점 예보
//    (pb/weather/kr_forecast.json)에서 가장 가까운 지점을 쓰고, 그것도 안 되면 마지막으로 받은 예보(localStorage)를 보여 준다.
//  · 이상기온: Open-Meteo 앙상블 예보(ECMWF 51개·GEM 시나리오, 16일)를 ERA5 재분석 1991~2020 평년(같은 날짜 ±7일 × 30년의
//    평균 μ·표준편차 σ)과 비교해, 시나리오 중 μ±1.28σ(평년 상·하위 10%)를 벗어나는 비율을 이상고온·이상저온 확률로 본다.
//    폭염(최고 33℃↑)·한파(최저 −12℃↓)·호우(일 30mm↑)·기온 급변(하루 6℃↑)도 같은 방식으로 본다(pb anomCompute 그대로).
//  · 위치: 기본은 병원 소재지(파주). 날씨 창에서 지역 검색(Open-Meteo 지오코딩)이나 「현재 위치」로 바꾸면 이 기기에 저장된다.
// 사이드바에는 한두 줄로 요약하고, 누르면 7일 예보·이상기온 신호·판정 기준을 담은 창이 열린다.

const WX_DEFAULT_LOC = { lat: 37.7599, lng: 126.7800, name: '파주' };
const WX_CITIES_URL = 'https://raw.githubusercontent.com/khmass-liturgy/pb/main/weather/kr_forecast.json';
const WX_FRESH_MS = 30 * 60e3;          // 예보는 30분 안에 받은 것이면 다시 받지 않는다
const ANOM_FRESH_MS = 3 * 3600e3;       // 앙상블 이상기온 계산은 3시간
const ANOM_Z = 1.2816;                  // 정규분포 상·하위 10% 경계

const WX_ICONS = {
  0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️', 45: '🌫️', 48: '🌫️', 51: '🌦️', 53: '🌦️', 55: '🌧️',
  61: '🌧️', 63: '🌧️', 65: '🌧️', 71: '🌨️', 73: '🌨️', 75: '❄️', 77: '🌨️', 80: '🌦️', 81: '🌧️', 82: '⛈️',
  85: '🌨️', 86: '❄️', 95: '⛈️', 96: '⛈️', 99: '⛈️',
};
const WX_DESC = {
  0: '맑음', 1: '대체로 맑음', 2: '구름 조금', 3: '흐림', 45: '안개', 48: '안개',
  51: '가벼운 이슬비', 53: '이슬비', 55: '짙은 이슬비', 61: '가벼운 비', 63: '비', 65: '강한 비',
  71: '가벼운 눈', 73: '눈', 75: '강한 눈', 77: '싸락눈', 80: '소나기', 81: '강한 소나기', 82: '폭우',
  85: '소량 적설', 86: '강한 적설', 95: '뇌우', 96: '뇌우(우박)', 99: '강한 뇌우(우박)',
};

let wxState = { status: 'idle', loc: null, forecast: [], hourly: {}, source: '', fallbackCity: '', savedAt: 0, err: '' };
let wxAnom = { status: 'idle', key: '', data: null, err: '', savedAt: 0 };

const wxEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wxKstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const wxIsWinter = ds => { const m = parseInt(String(ds).slice(5, 7), 10); return m >= 11 || m <= 3; };
const wxFmtDay = ds => { const d = new Date(ds + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`; };
const wxRound = (v, n = 0) => (v == null ? '-' : (Math.round(v * 10 ** n) / 10 ** n).toString());
function wxStore(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* 저장 공간이 막혀도 화면은 그대로 */ } }
function wxRead(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
async function wxFetch(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { signal: ctl.signal }); } finally { clearTimeout(t); }
}
function wxLoc() {
  const s = wxRead('wx_loc_v1');
  return s && Number.isFinite(s.lat) && Number.isFinite(s.lng) ? s : WX_DEFAULT_LOC;
}

// ── 풍속 구간(pb windLevel) — 무창·유창계사 커튼·차광막은 특보(11m/s) 전부터 파손이 시작돼 낮은 값부터 경고한다.
function wxWindLevel(ms) {
  if (ms == null) return null;
  if (ms < 4) return { label: '약', color: '#2E7D32' };
  if (ms < 8) return { label: '보통', color: '#F57F17', note: '유창계사 커튼 고정 상태 점검' };
  if (ms < 14) return { label: '강함', color: '#E65100', note: '커튼·차광막 파손 위험 — 방제·소독 작업은 미루세요' };
  return { label: '매우강함', color: '#B71C1C', note: '강풍특보 수준 — 축사 개폐부 결속, 정전 대비' };
}

// ── MET Norway 응답 → {daily,hourly} (pb metSymbolToWmo·metConvert와 같은 규칙, KST 기준 일별 집계) ──
function wxMetSymbolToWmo(code) {
  if (!code) return null;
  const c = String(code).split('_')[0];
  if (c.includes('thunder')) return c.includes('heavy') ? 96 : 95;
  if (c.includes('sleet')) return c.includes('showers') ? 85 : c.includes('heavy') ? 73 : 71;
  if (c.includes('snow')) { const sh = c.includes('showers'); return c.includes('heavy') ? (sh ? 86 : 75) : c.includes('light') ? (sh ? 85 : 71) : (sh ? 85 : 73); }
  if (c.includes('rain')) { const sh = c.includes('showers'); return c.includes('heavy') ? (sh ? 82 : 65) : c.includes('light') ? (sh ? 80 : 61) : (sh ? 81 : 63); }
  return { fog: 45, cloudy: 3, partlycloudy: 2, fair: 1, clearsky: 0 }[c] ?? null;
}
const WX_SEVERITY = { 0: 0, 1: 1, 2: 2, 3: 3, 45: 4, 48: 4, 51: 5, 53: 6, 55: 7, 61: 8, 63: 9, 65: 11, 80: 8, 81: 9, 82: 12, 71: 8, 73: 9, 75: 11, 77: 7, 85: 8, 86: 11, 95: 13, 96: 14, 99: 14 };
function wxMetConvert(payload) {
  const ts = payload && payload.properties && payload.properties.timeseries;
  if (!Array.isArray(ts) || !ts.length) return null;
  const today = wxKstToday();
  const horizon = Date.parse(today + 'T00:00:00Z') + 6 * 86400e3;
  const pad = n => (n < 10 ? '0' : '') + n;
  const hourly = { time: [], temperature_2m: [], weather_code: [], precipitation: [], wind_speed_10m: [], relative_humidity_2m: [] };
  const agg = {};
  const sym = e => { const d = (e && e.data) || {}; for (const k of ['next_1_hours', 'next_6_hours', 'next_12_hours']) { const s = d[k] && d[k].summary && d[k].summary.symbol_code; if (s) return s; } return null; };
  const rain = e => { const d = (e && e.data) || {}; for (const k of ['next_1_hours', 'next_6_hours']) { const x = d[k] && d[k].details; if (x && x.precipitation_amount != null) return x.precipitation_amount; } return null; };
  for (const e of ts) {
    const ms = Date.parse(e && e.time);
    if (isNaN(ms)) continue;
    const kst = new Date(ms + 9 * 3600e3);
    const ds = kst.toISOString().slice(0, 10), hour = kst.getUTCHours();
    if (ds < today || Date.parse(ds + 'T00:00:00Z') > horizon) continue;
    const inst = ((e.data || {}).instant || {}).details || {};
    const wmo = wxMetSymbolToWmo(sym(e)), pr = rain(e);
    hourly.time.push(`${ds}T${pad(hour)}:00`);
    hourly.temperature_2m.push(inst.air_temperature ?? null);
    hourly.weather_code.push(wmo);
    hourly.precipitation.push(pr ?? 0);
    hourly.wind_speed_10m.push(inst.wind_speed ?? null);
    hourly.relative_humidity_2m.push(inst.relative_humidity ?? null);
    const b = agg[ds] || (agg[ds] = { t: [], w: [], h: [], p: 0, day: [], all: [] });
    if (inst.air_temperature != null) b.t.push(inst.air_temperature);
    if (inst.wind_speed != null) b.w.push(inst.wind_speed);
    if (inst.relative_humidity != null) b.h.push(inst.relative_humidity);
    if (pr != null) b.p += pr;
    if (wmo != null) { const s = [WX_SEVERITY[wmo] || 0, wmo]; b.all.push(s); if (hour >= 6 && hour < 18) b.day.push(s); }
  }
  const dates = Object.keys(agg).sort();
  if (!dates.length) return null;
  const daily = { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_sum: [], wind_speed_10m_max: [], relative_humidity_2m_mean: [] };
  dates.forEach(d => {
    const b = agg[d], syms = b.day.length ? b.day : b.all;
    daily.time.push(d);
    daily.weather_code.push(syms.length ? syms.reduce((a, x) => (x[0] > a[0] ? x : a))[1] : null);
    daily.temperature_2m_max.push(b.t.length ? Math.max(...b.t) : null);
    daily.temperature_2m_min.push(b.t.length ? Math.min(...b.t) : null);
    daily.precipitation_sum.push(Math.round(b.p * 10) / 10);
    daily.wind_speed_10m_max.push(b.w.length ? Math.max(...b.w) : null);
    daily.relative_humidity_2m_mean.push(b.h.length ? Math.round(b.h.reduce((x, y) => x + y, 0) / b.h.length) : null);
  });
  return { daily, hourly };
}
function wxNearestCity(cities, lat, lng) {
  let best = null, bd = Infinity;
  const cos = Math.cos(lat * Math.PI / 180);
  (cities || []).forEach(c => {
    if (!c || c.lat == null || c.lng == null) return;
    const d = (c.lat - lat) ** 2 + ((c.lng - lng) * cos) ** 2;
    if (d < bd) { bd = d; best = c; }
  });
  return best;
}
function wxApply(data, loc, source, fallbackCity) {
  const d = data.daily, h = data.hourly || {};
  const byDate = {};
  (h.time || []).forEach((t, i) => {
    (byDate[t.slice(0, 10)] = byDate[t.slice(0, 10)] || []).push({
      hour: parseInt(t.slice(11, 13), 10), code: h.weather_code[i], temp: h.temperature_2m[i],
      rain: h.precipitation[i], wind: h.wind_speed_10m[i], humidity: h.relative_humidity_2m[i],
    });
  });
  const today = wxKstToday();
  wxState.forecast = d.time.map((t, i) => ({
    date: t, code: d.weather_code[i], tMax: d.temperature_2m_max[i], tMin: d.temperature_2m_min[i],
    rain: d.precipitation_sum[i], wind: d.wind_speed_10m_max[i], hum: d.relative_humidity_2m_mean ? d.relative_humidity_2m_mean[i] : null,
  })).filter(x => x.date >= today);
  wxState.hourly = byDate;
  wxState.loc = loc;
  wxState.source = source;
  wxState.fallbackCity = fallbackCity || '';
}

async function wxLoadForecast(force) {
  const loc = wxLoc();
  const cache = wxRead('wx_cache_v1');
  const sameLoc = cache && cache.loc && Math.abs(cache.loc.lat - loc.lat) < 1e-4 && Math.abs(cache.loc.lng - loc.lng) < 1e-4;
  if (!force && sameLoc && Date.now() - cache.savedAt < WX_FRESH_MS && cache.data) {
    wxApply(cache.data, loc, cache.source, cache.fallbackCity);
    wxState.savedAt = cache.savedAt; wxState.status = wxState.forecast.length ? 'done' : 'idle';
    if (wxState.status === 'done') return;
  }
  wxState.status = 'loading'; wxState.err = '';
  wxRender();
  const errs = [];
  let data = null, source = '', city = '';
  try {
    const r = await wxFetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${loc.lat.toFixed(4)}&lon=${loc.lng.toFixed(4)}`, 15000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    data = wxMetConvert(await r.json());
    if (!data) throw new Error('응답 형식 오류');
    source = 'MET Norway(Yr.no)';
  } catch (e) { errs.push('MET Norway: ' + (e.message || e)); }
  if (!data) {
    try {
      const r = await wxFetch(WX_CITIES_URL + '?t=' + Date.now(), 10000);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const near = wxNearestCity(j && j.cities, loc.lat, loc.lng);
      if (!near || !near.daily || !near.daily.time) throw new Error('지점 없음');
      data = { daily: near.daily, hourly: near.hourly || {} };
      source = `MET Norway 지점 예보(${(j && j.updated) || ''})`;
      city = near.name;
    } catch (e) { errs.push('지점 예보: ' + (e.message || e)); }
  }
  if (data) {
    wxApply(data, loc, source, city);
    wxState.savedAt = Date.now();
    wxState.status = wxState.forecast.length ? 'done' : 'error';
    if (wxState.status === 'done') wxStore('wx_cache_v1', { loc, data, source, fallbackCity: city, savedAt: wxState.savedAt });
    else wxState.err = '오늘 이후 예보가 없습니다';
    return;
  }
  // 모두 실패 — 같은 위치의 마지막 예보(오늘 이후 날짜만)라도 보여 준다.
  if (sameLoc && cache.data) {
    wxApply(cache.data, loc, cache.source, cache.fallbackCity);
    if (wxState.forecast.length) { wxState.status = 'done'; wxState.savedAt = cache.savedAt; wxState.err = '최신 예보를 받지 못해 마지막으로 받은 예보를 보여 줍니다'; return; }
  }
  wxState.status = 'error'; wxState.err = errs.join(' / ');
}

// ── 이상기온: 평년(ERA5 1991~2020)과 앙상블(16일) — pb anomLoadClimatology·anomLoadEnsemble·anomCompute ──
const ANOM_MD_START = (() => { const a = [0]; [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].forEach((n, i) => a.push(a[i] + n)); return a; })();
const anomDoy = ds => ANOM_MD_START[parseInt(ds.slice(5, 7), 10) - 1] + parseInt(ds.slice(8, 10), 10) - 1;
const anomMean = a => a.reduce((s, x) => s + x, 0) / a.length;
const anomSd = (a, m) => Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / Math.max(1, a.length - 1));
const anomPct = (s, p) => { const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };

async function anomLoadClimatology(lat, lng) {
  const ck = 'anom_clim_v1_' + lat.toFixed(1) + '_' + lng.toFixed(1);
  const c = wxRead(ck);
  if (c && c.d && c.d.length === 366) return c;
  const r = await wxFetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&start_date=1991-01-01&end_date=2020-12-31&daily=temperature_2m_mean&timezone=Asia%2FSeoul`, 30000);
  if (!r.ok) throw new Error('평년 HTTP ' + r.status);
  const j = await r.json();
  const t = j.daily && j.daily.time, v = j.daily && j.daily.temperature_2m_mean;
  if (!t || !v) throw new Error('평년 자료 없음');
  const years = {};
  t.forEach((ds, i) => { if (v[i] == null) return; const y = ds.slice(0, 4); (years[y] = years[y] || new Array(366).fill(null))[anomDoy(ds)] = v[i]; });
  const yl = Object.values(years);
  yl.forEach(a => { if (a[59] == null && a[58] != null && a[60] != null) a[59] = (a[58] + a[60]) / 2; });
  const d = [];
  for (let k = 0; k < 366; k++) {
    const pool = [];
    yl.forEach(a => { for (let o = -7; o <= 7; o++) { const x = a[(k + o + 366) % 366]; if (x != null) pool.push(x); } });
    const m = anomMean(pool);
    d.push([+m.toFixed(2), +anomSd(pool, m).toFixed(2)]);
  }
  const out = { d };
  wxStore(ck, out);
  return out;
}
async function anomLoadEnsemble(lat, lng) {
  const r = await wxFetch(`https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation&models=ecmwf_ifs025,gem_global&forecast_days=16&timezone=Asia%2FSeoul`, 30000);
  if (!r.ok) throw new Error('앙상블 HTTP ' + r.status);
  const j = await r.json();
  if (!j.hourly || !j.hourly.time) throw new Error('앙상블 자료 없음');
  return j.hourly;
}
function anomCompute(h, clim) {
  const MODELS = ['ecmwf_ifs025', 'gem_global'];
  const groups = {};
  Object.keys(h).forEach(k => {
    const kind = k.startsWith('temperature_2m') ? 't' : k.startsWith('precipitation') ? 'p' : null;
    if (!kind) return;
    const mdl = MODELS.find(m => k.includes(m)) || 'x';
    (groups[mdl] = groups[mdl] || { t: [], p: [] })[kind].push(k);
  });
  const order = MODELS.concat(['x']).filter(m => groups[m] && groups[m].t.length);
  if (!order.length) throw new Error('기온 시나리오 없음');
  const dates = [], idx = {};
  h.time.forEach((dt, i) => { const d = dt.slice(0, 10); if (!idx[d]) { idx[d] = []; dates.push(d); } idx[d].push(i); });
  const valid = (mdl, d) => idx[d].filter(i => h[groups[mdl].t[0]][i] != null).length >= 20;
  const share = (arr, f) => arr.filter(f).length / arr.length;
  const days = [];
  dates.forEach(d => {
    const mdl = order.find(m => valid(m, d));
    if (!mdl) return;
    const g = groups[mdl], ix = idx[d];
    const mem = g.t.map(k => { const a = ix.map(i => h[k][i]).filter(x => x != null); return a.length ? { mean: anomMean(a), max: Math.max(...a), min: Math.min(...a) } : null; }).filter(Boolean);
    if (!mem.length) return;
    const rain = g.p.map(k => { const a = ix.map(i => h[k][i]).filter(x => x != null); return a.length ? a.reduce((s, x) => s + x, 0) : null; }).filter(x => x != null);
    const c = clim.d[anomDoy(d)], cm = c[0], cs = Math.max(c[1], 0.5);
    const means = mem.map(m => m.mean).sort((a, b) => a - b);
    days.push({
      date: d, model: mdl, clim: cm, sd: cs, mean: anomMean(means), p10: anomPct(means, 0.1), p90: anomPct(means, 0.9),
      pHot: share(mem, m => m.mean >= cm + ANOM_Z * cs), pCold: share(mem, m => m.mean <= cm - ANOM_Z * cs),
      pHeat: share(mem, m => m.max >= 33), pFreeze: share(mem, m => m.min <= -12),
      pHeavy: rain.length ? share(rain, r => r >= 30) : null, n: mem.length,
    });
  });
  return { days };
}
async function anomRunBg(force) {
  const loc = wxLoc(), key = loc.lat.toFixed(3) + ',' + loc.lng.toFixed(3);
  const cache = wxRead('wx_anom_v1');
  if (!force && cache && cache.key === key && Date.now() - cache.savedAt < ANOM_FRESH_MS && cache.data) {
    Object.assign(wxAnom, { status: 'done', key, data: cache.data, savedAt: cache.savedAt, err: '' });
    return;
  }
  wxAnom.status = 'loading'; wxAnom.key = key;
  try {
    const [clim, ens] = await Promise.all([anomLoadClimatology(loc.lat, loc.lng), anomLoadEnsemble(loc.lat, loc.lng)]);
    wxAnom.data = anomCompute(ens, clim);
    wxAnom.savedAt = Date.now(); wxAnom.status = 'done'; wxAnom.err = '';
    wxStore('wx_anom_v1', { key, data: wxAnom.data, savedAt: wxAnom.savedAt });
  } catch (e) {
    console.warn('[farm-pro] 이상기온 계산 실패:', e);
    if (cache && cache.key === key && cache.data) { Object.assign(wxAnom, { status: 'done', data: cache.data, savedAt: cache.savedAt, err: '' }); return; }
    wxAnom.status = 'error'; wxAnom.err = String(e && e.message || e);
  }
}

// 오늘 판정(pb anomTodayLine): 오늘 예보 일평균((최고+최저)/2)을 평년과 비교한 z — ±1.28이면 이상고온/이상저온, ±0.7이면 다소 높음/낮음.
function wxTodayJudge() {
  const f0 = wxState.forecast[0];
  const days = wxAnom.status === 'done' && wxAnom.data && wxAnom.data.days;
  if (!f0 || !days || !days.length) return null;
  const t0 = days.find(d => d.date === f0.date) || days[0];
  const hasF = f0.tMax != null && f0.tMin != null;
  const mean = hasF ? (f0.tMax + f0.tMin) / 2 : t0.mean, diff = mean - t0.clim, z = diff / Math.max(t0.sd || 2, 0.5);
  let level = 'normal', label = '평년 수준', color = '#2E7D32';
  if (z >= ANOM_Z) { level = 'hot'; label = '이상고온'; color = '#C62828'; }
  else if (z <= -ANOM_Z) { level = 'cold'; label = '이상저온'; color = '#1565C0'; }
  else if (z >= 0.7) { level = 'warm'; label = '평년보다 다소 높음'; color = '#E65100'; }
  else if (z <= -0.7) { level = 'cool'; label = '평년보다 다소 낮음'; color = '#1E88E5'; }
  return { t0, mean, diff, z, level, label, color };
}

// 이상기후 징후 목록 — ① 앙상블(앞으로 10일, pb anomPointsHtml 기준: 이상고온·저온 40%↑, 폭염·한파·호우 30%↑, 기온 급변 6℃↑)
// ② 오늘·내일 예보 자체(강풍 8m/s↑, 비 30mm↑, 강한 눈, 최고 33℃↑, 최저 −12℃↓). 급한 순서로 정렬한다.
function wxSignals() {
  const out = [];
  const add = (rank, icon, text, tip, color) => out.push({ rank, icon, text, tip, color });
  const fc = wxState.forecast.slice(0, 2);
  fc.forEach((d, i) => {
    const when = i === 0 ? '오늘' : '내일';
    const wl = wxWindLevel(d.wind);
    if (d.wind != null && d.wind >= 8) add(i, '💨', `${when} 강풍 최대 ${wxRound(d.wind, 1)}m/s`, wl.note, wl.color);
    if (d.rain != null && d.rain >= 30) add(i, '🌧️', `${when} 많은 비 ${wxRound(d.rain, 1)}mm`, '배수로·지붕·발전기 점검, 깔짚 습기 관리', '#0277BD');
    if ([75, 86].includes(d.code)) add(i, '❄️', `${when} 강한 눈`, '지붕 적설 하중·진입로 제설, 사료 차량 일정 확인', '#1565C0');
    if (d.tMax != null && d.tMax >= 33) add(i, '☀️', `${when} 최고 ${wxRound(d.tMax)}°C 폭염`, '환기·쿨링 가동, 음수·전해질 점검', '#C62828');
    if (d.tMin != null && d.tMin <= -12) add(i, '🥶', `${when} 최저 ${wxRound(d.tMin)}°C 한파`, '급수라인·니플 동결, 난방 연료 확인', '#1565C0');
  });
  const days = wxAnom.status === 'done' && wxAnom.data ? wxAnom.data.days.slice(0, 10) : [];
  const list = arr => arr.map(d => wxFmtDay(d.date)).join('·');
  const hot = days.filter(d => d.pHot >= 0.4), cold = days.filter(d => d.pCold >= 0.4);
  if (hot.length) {
    const pk = hot.reduce((a, b) => (b.pHot > a.pHot ? b : a));
    add(2, '🔥', `이상고온 예상 ${list(hot)} (최고 ${Math.round(pk.pHot * 100)}%, 평년보다 +${(pk.mean - pk.clim).toFixed(1)}°C)`,
      wxIsWinter(pk.date) ? '낮·밤 일교차가 커집니다 — 한낮엔 환기량을 조금 늘리고 해 질 무렵 다시 줄여 보온' : '환기팬·쿨링 점검, 입추·이동·백신 같은 스트레스 작업은 피하세요', '#D84315');
  }
  if (cold.length) {
    const pk = cold.reduce((a, b) => (b.pCold > a.pCold ? b : a));
    add(2, '🥶', `이상저온 예상 ${list(cold)} (최고 ${Math.round(pk.pCold * 100)}%, 평년보다 ${(pk.mean - pk.clim).toFixed(1)}°C)`,
      '보온·난방기 점검, 틈새풍 차단, 육추계사 예열을 앞당기고 최소환기량은 유지', '#1565C0');
  }
  const heat = days.filter(d => d.pHeat >= 0.3 && !wxIsWinter(d.date)), frz = days.filter(d => d.pFreeze >= 0.3), heavy = days.filter(d => d.pHeavy != null && d.pHeavy >= 0.3);
  if (heat.length) add(3, '☀️', `폭염(33°C↑) 가능 ${heat.map(d => `${wxFmtDay(d.date)} ${Math.round(d.pHeat * 100)}%`).join(', ')}`, '산란율·난각질, 육계 출하체중·폐사 관리', '#C62828');
  if (frz.length) add(3, '❄️', `한파(−12°C↓) 가능 ${frz.map(d => `${wxFmtDay(d.date)} ${Math.round(d.pFreeze * 100)}%`).join(', ')}`, '급수라인·니플 동결, 난방 연료 잔량 확인', '#1565C0');
  if (heavy.length) add(3, '🌧️', `호우(30mm↑) 가능 ${heavy.map(d => `${wxFmtDay(d.date)} ${Math.round(d.pHeavy * 100)}%`).join(', ')}`, '배수로·지붕·발전기 점검', '#0277BD');
  for (let i = 1; i < days.length; i++) {
    const dv = days[i].mean - days[i - 1].mean;
    if (Math.abs(dv) >= 6) add(3, '↕️', `기온 급변 ${wxFmtDay(days[i].date)} 전일 대비 ${dv > 0 ? '+' : ''}${dv.toFixed(1)}°C`, '환기 단계·보온을 하루 전에 조정, 호흡기 질병(CRD·대장균) 경계', '#7B1FA2');
  }
  return out.sort((a, b) => a.rank - b.rank);
}

// ── 사이드바 요약 ─────────────────────────────────────────────────────────────
function wxRender() {
  const box = document.getElementById('sidebar-weather');
  if (!box) return;
  if (wxState.status === 'loading' && !wxState.forecast.length) { box.innerHTML = '<div class="wx-line wx-muted">🌤️ 날씨 불러오는 중…</div>'; return; }
  if (wxState.status === 'error' && !wxState.forecast.length) {
    box.innerHTML = `<div class="wx-line wx-muted">🌤️ 날씨를 불러오지 못했습니다 <span class="wx-link">다시 시도</span></div>`;
    return;
  }
  const f0 = wxState.forecast[0];
  if (!f0) { box.innerHTML = ''; return; }
  const loc = wxState.loc || wxLoc();
  const icon = WX_ICONS[f0.code] || '🌡️', desc = WX_DESC[f0.code] || '';
  const j = wxTodayJudge();
  const sig = wxSignals();
  const anomLine = j
    ? `<span class="wx-badge" style="background:${j.color}">${j.level === 'normal' ? '정상' : j.label}</span> 평년 ${j.t0.clim.toFixed(1)}° 대비 ${j.diff >= 0 ? '+' : ''}${j.diff.toFixed(1)}°`
    : wxAnom.status === 'loading' || wxAnom.status === 'idle' ? '<span class="wx-muted">평년과 비교하는 중…</span>' : '<span class="wx-muted">평년 비교 자료 없음</span>';
  const sigHtml = sig.length
    ? sig.slice(0, 2).map(s => `<div class="wx-sig" style="border-left-color:${s.color}">${s.icon} ${wxEsc(s.text)}</div>`).join('') + (sig.length > 2 ? `<div class="wx-muted wx-small">외 ${sig.length - 2}건 — 눌러서 보기</div>` : '')
    : (j ? '<div class="wx-sig wx-ok">✅ 앞으로 10일 뚜렷한 이상기후 신호 없음</div>' : '');
  box.innerHTML = `
    <div class="wx-line"><span class="wx-icon">${icon}</span><span class="wx-temp">${wxRound(f0.tMax)}°<span class="wx-muted">/${wxRound(f0.tMin)}°</span></span>
      <span class="wx-desc">${wxEsc(desc)}</span></div>
    <div class="wx-line wx-small wx-muted">📍 ${wxEsc(loc.name)}${wxState.fallbackCity ? `(${wxEsc(wxState.fallbackCity)} 예보)` : ''} · 💨 ${wxRound(f0.wind, 1)}m/s · ☔ ${wxRound(f0.rain, 1)}mm${f0.hum != null ? ` · 💧${f0.hum}%` : ''}</div>
    <div class="wx-line wx-small">🌡️ ${anomLine}</div>
    ${sigHtml}`;
  box.title = '눌러서 7일 예보와 이상기후 징후 자세히 보기';
  const modal = document.getElementById('modal-weather');
  if (modal && modal.classList.contains('open')) wxRenderModal();
}

// ── 자세히 보기 창 ─────────────────────────────────────────────────────────────
function openWeatherModal() {
  if (wxState.status === 'error' && !wxState.forecast.length) { wxRefresh(true); return; }
  let m = document.getElementById('modal-weather');
  if (!m) {
    m = document.createElement('div');
    m.id = 'modal-weather';
    m.className = 'modal-bg';
    m.innerHTML = '<div class="modal" style="max-width:640px"><div class="modal-header"><div class="modal-title">🌤️ 오늘의 날씨 · 이상기후 징후</div><button class="modal-close" onclick="closeModal(\'modal-weather\')">✕</button></div><div class="modal-body" id="wx-modal-body"></div></div>';
    m.addEventListener('click', e => { if (e.target === m) closeModal('modal-weather'); });
    document.body.appendChild(m);
  }
  wxRenderModal();
  m.classList.add('open');
}
function wxRenderModal() {
  const body = document.getElementById('wx-modal-body');
  if (!body) return;
  const loc = wxState.loc || wxLoc();
  const j = wxTodayJudge();
  const sig = wxSignals();
  const anomDays = wxAnom.status === 'done' && wxAnom.data ? wxAnom.data.days : [];
  const rows = wxState.forecast.map((d, i) => {
    const a = anomDays.find(x => x.date === d.date);
    const tags = [];
    if (a && a.pHot >= 0.4) tags.push(`<span class="wx-chip" style="background:#FFEBEE;color:#C62828">🔥 이상고온 ${Math.round(a.pHot * 100)}%</span>`);
    if (a && a.pCold >= 0.4) tags.push(`<span class="wx-chip" style="background:#E3F2FD;color:#1565C0">🥶 이상저온 ${Math.round(a.pCold * 100)}%</span>`);
    const wl = wxWindLevel(d.wind);
    return `<tr${i === 0 ? ' style="background:var(--accent-light)"' : ''}>
      <td style="white-space:nowrap">${i === 0 ? '<strong>오늘</strong>' : wxFmtDay(d.date)}</td>
      <td style="white-space:nowrap">${WX_ICONS[d.code] || ''} ${wxEsc(WX_DESC[d.code] || '-')}</td>
      <td style="white-space:nowrap;text-align:right"><strong style="color:#C62828">${wxRound(d.tMax)}°</strong> / <span style="color:#1565C0">${wxRound(d.tMin)}°</span></td>
      <td style="text-align:right">${a ? `${a.clim.toFixed(1)}°` : '-'}</td>
      <td style="text-align:right">${wxRound(d.rain, 1)}mm</td>
      <td style="text-align:right;white-space:nowrap"><span style="color:${wl ? wl.color : 'inherit'}">${wxRound(d.wind, 1)}m/s</span></td>
      <td>${tags.join(' ')}</td>
    </tr>`;
  }).join('');
  const judge = j
    ? `<div class="wx-judge" style="border-color:${j.color}"><strong style="color:${j.color}">🌡️ 이상기온 체크: ${j.level === 'normal' ? '정상' : j.label}</strong> — 오늘 평균 ${j.mean.toFixed(1)}°C, 평년(1991~2020 같은 날짜 ±7일) ${j.t0.clim.toFixed(1)}°C보다 <strong>${j.diff >= 0 ? '+' : ''}${j.diff.toFixed(1)}°C</strong>${j.level === 'cold' ? ' — 보온·최소환기·급수라인 동결 점검' : j.level === 'hot' ? (wxIsWinter(j.t0.date) ? ' — 한낮 환기량을 조금 늘리고 저녁에 다시 줄이세요' : ' — 환기량·급수·사료 급이 시간 점검') : ''}</div>`
    : `<div class="wx-judge" style="border-color:var(--border)">🌡️ ${wxAnom.status === 'error' ? `평년 비교 자료를 받지 못했습니다(${wxEsc(wxAnom.err)}). <a href="#" onclick="wxRefresh(true);return false">다시 계산</a>` : '평년과 비교하는 중…'}</div>`;
  const sigHtml = sig.length
    ? sig.map(s => `<div class="wx-sig-row" style="border-left-color:${s.color}"><div><strong style="color:${s.color}">${s.icon} ${wxEsc(s.text)}</strong></div><div class="text-muted" style="font-size:12px">${wxEsc(s.tip || '')}</div></div>`).join('')
    : `<div class="wx-sig-row" style="border-left-color:#2E7D32">✅ 앞으로 10일 평년 대비 뚜렷한 이상기후 신호가 없습니다.</div>`;
  const stale = wxState.err ? `<div class="text-muted" style="font-size:11px;margin-top:4px">⚠ ${wxEsc(wxState.err)}</div>` : '';
  body.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <strong>📍 ${wxEsc(loc.name)}</strong>${wxState.fallbackCity ? `<span class="text-muted" style="font-size:12px">(가장 가까운 ${wxEsc(wxState.fallbackCity)} 지점 예보)</span>` : ''}
      <span style="flex:1"></span>
      <input id="wx-loc-q" type="search" placeholder="지역 검색 (예: 양주, 고양)" autocomplete="off" style="flex:0 1 170px;padding:6px 10px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-size:13px" onkeydown="if(event.key==='Enter'&&!event.isComposing){event.preventDefault();wxSearchLoc()}">
      <button class="btn btn-outline btn-sm" onclick="wxSearchLoc()">검색</button>
      <button class="btn btn-outline btn-sm" onclick="wxUseGps()">📍 현재 위치</button>
      ${wxLoc() !== WX_DEFAULT_LOC ? `<button class="btn btn-outline btn-sm" onclick="wxSetLoc(null)">기본(${WX_DEFAULT_LOC.name})</button>` : ''}
    </div>
    <div id="wx-loc-results"></div>
    ${judge}
    <div style="font-weight:700;margin:14px 0 6px">⚠️ 이상기후 징후</div>
    ${sigHtml}
    <div style="font-weight:700;margin:14px 0 6px">📅 7일 예보</div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>날짜</th><th>날씨</th><th style="text-align:right">최고/최저</th><th style="text-align:right">평년</th><th style="text-align:right">강수</th><th style="text-align:right">최대풍속</th><th>이상기온</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div class="text-muted" style="font-size:11px;line-height:1.7;margin-top:10px">
      이상기온 판정: 앙상블 예보(ECMWF 51개 시나리오, 15일 이후 GEM) 중 일평균기온이 평년(ERA5 1991~2020, 같은 날짜 ±7일 × 30년)의 μ±1.28σ(상·하위 10%)를
      벗어나는 시나리오 비율이 40% 이상이면 이상고온·이상저온, 폭염(최고 33°C↑)·한파(최저 −12°C↓)·호우(일 30mm↑)는 30% 이상이면 표시합니다.
      평소에도 약 10%는 나오는 값이라 그보다 훨씬 높을 때가 신호입니다. 풍속은 커튼·차광막 파손을 고려해 8m/s부터 경고합니다.
      기상청 공식 예보·특보와 다를 수 있으니 중요한 판단은 기상청 발표를 함께 확인하세요.<br>
      출처: ${wxEsc(wxState.source || 'MET Norway')} · Open-Meteo Ensemble/ERA5 · ${wxState.savedAt ? `받은 시각 ${new Date(wxState.savedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}` : ''}
      · <a href="#" onclick="wxRefresh(true);return false">새로 받기</a>
    </div>${stale}`;
}
async function wxSearchLoc() {
  const q = (document.getElementById('wx-loc-q')?.value || '').trim();
  const out = document.getElementById('wx-loc-results');
  if (!q || !out) return;
  out.innerHTML = '<div class="text-muted" style="font-size:12px;margin-bottom:8px">찾는 중…</div>';
  try {
    const r = await wxFetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=ko&format=json`, 8000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = ((await r.json()).results || []).filter(x => x.country_code === 'KR' || !x.country_code);
    out.innerHTML = list.length
      ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${list.map(x => {
        const label = [x.name, x.admin2, x.admin1].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ');
        return `<button class="btn btn-outline btn-sm" onclick='wxSetLoc(${JSON.stringify({ lat: x.latitude, lng: x.longitude, name: x.name })})'>${wxEsc(label)}</button>`;
      }).join('')}</div>`
      : '<div class="text-muted" style="font-size:12px;margin-bottom:8px">찾는 지역이 없습니다. 시·군 이름(예: 양주, 포천)으로 찾아 보세요.</div>';
  } catch (e) {
    out.innerHTML = `<div class="text-muted" style="font-size:12px;margin-bottom:8px">지역 검색 실패: ${wxEsc(e.message || e)}</div>`;
  }
}
function wxUseGps() {
  if (!navigator.geolocation) { alert('이 기기에서는 위치를 확인할 수 없습니다.'); return; }
  navigator.geolocation.getCurrentPosition(
    p => wxSetLoc({ lat: p.coords.latitude, lng: p.coords.longitude, name: '현재 위치' }),
    e => alert('현재 위치를 가져오지 못했습니다: ' + (e.message || e.code)),
    { timeout: 10000, maximumAge: 600000 });
}
function wxSetLoc(loc) {
  if (loc) wxStore('wx_loc_v1', { lat: +loc.lat, lng: +loc.lng, name: String(loc.name || '선택한 위치') });
  else { try { localStorage.removeItem('wx_loc_v1'); } catch (e) { /* 무시 */ } }
  wxState.forecast = []; wxAnom.data = null; wxAnom.status = 'idle';
  wxRefresh(true);
}

async function wxRefresh(force) {
  await wxLoadForecast(force);
  wxRender();
  if (wxState.status !== 'done') return;
  await anomRunBg(force);
  wxRender();
}

(function wxInit() {
  const box = document.getElementById('sidebar-weather');
  if (!box) return;
  box.addEventListener('click', () => openWeatherModal());
  box.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openWeatherModal(); } });
  wxRefresh(false);
  // 하루 종일 열어 두는 화면이라 30분마다 새로 받는다(캐시가 신선하면 네트워크를 쓰지 않는다).
  setInterval(() => { if (document.visibilityState === 'visible') wxRefresh(false); }, WX_FRESH_MS);
})();
