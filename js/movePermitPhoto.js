// ─── 이동승인서: 출하차량 리스트 사진 → 일괄 발급 ─────────────────────────────
// 도계장이 보내 주는 "○○○ 농가 출하차량 리스트"(기사명·차량번호·축산차량등록번호·연락처·비고 표) 사진이나
// 캡처 화면을 "엑셀·사진 일괄 발급"으로 올리면 글자를 읽어 엑셀 일괄 발급과 같은 미리보기(modal-mp-bulk)로 넘긴다.
//
// - 글자 인식은 약품 거래명세표와 같은 Tesseract 작업자(dstGetWorker, js/drugStatements.js)를 함께 쓴다.
// - 한 번 읽어서는 이름·지역명·차량번호 가운데 한글을 자주 틀린다(지응규→지음규, 서울→서물, 아→Of).
//   그래서 크기·흑백 처리·분할 방식을 바꿔 세 번 읽고, 같은 차량(전화·차량번호 숫자로 묶음)끼리 칸마다 다수결로 고른다.
// - 그래도 남는 오류는 운송인 명단(carriers)과 지난 승인서에서 같은 전화번호·차량번호를 찾아 바로잡는다.
// - 미리보기에서 성명·차량번호·전화를 직접 고칠 수 있고, 발급하면 운송인 명단에도 저장한다(축산차량등록번호는 비고).
// - 농장은 제목의 "○○○ 농가"(농장주)로, 출하처는 "○○식품" 같은 회사명으로 고른다.

const MP_PLATE_REGIONS = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
// 축산차량등록번호 "경기-화성-12-0112"의 둘째 칸(시·군). 글자를 틀리게 읽었을 때 가장 가까운 이름으로 고친다.
const MP_SIGUN = ('수원 성남 고양 용인 부천 안산 안양 남양주 화성 평택 의정부 시흥 파주 김포 광명 광주 군포 하남 오산 이천 안성 의왕 '
  + '양주 구리 포천 동두천 과천 여주 양평 가평 연천 춘천 원주 강릉 동해 태백 속초 삼척 홍천 횡성 영월 평창 정선 철원 화천 양구 인제 고성 양양 '
  + '청주 충주 제천 보은 옥천 영동 증평 진천 괴산 음성 단양 천안 공주 보령 아산 서산 논산 계룡 당진 금산 부여 서천 청양 홍성 예산 태안 '
  + '전주 군산 익산 정읍 남원 김제 완주 진안 무주 장수 임실 순창 고창 부안 목포 여수 순천 나주 광양 담양 곡성 구례 고흥 보성 화순 장흥 강진 해남 '
  + '영암 무안 함평 영광 장성 완도 진도 신안 포항 경주 김천 안동 구미 영주 영천 상주 문경 경산 의성 청송 영양 영덕 청도 고령 성주 칠곡 예천 봉화 '
  + '울진 울릉 창원 진주 통영 사천 김해 밀양 거제 양산 의령 함안 창녕 남해 하동 산청 함양 거창 합천 제주 서귀포 세종').split(' ');

// 한글 한 글자를 초성·중성·종성으로 나눈다(한글 음절이 아니면 null).
function mpJamo(ch) {
  const c = ch.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171) return null;
  return [Math.floor(c / 588), Math.floor((c % 588) / 28), c % 28];
}
// 같은 길이의 두 한글 낱말이 자모 몇 개만큼 다른지. 길이가 다르거나 한글이 아니면 Infinity.
function mpJamoDist(a, b) {
  if (a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    const x = mpJamo(a[i]), y = mpJamo(b[i]);
    if (!x || !y) return Infinity;
    d += (x[0] !== y[0]) + (x[1] !== y[1]) + (x[2] !== y[2]);
  }
  return d;
}
// 목록에 있는 낱말이면 그대로, 아니면 자모가 가장 덜 다른 낱말 하나(maxDist 이내, 동점이 없을 때)로 고친다. 못 고치면 ''.
function mpFixWord(s, list, maxDist = 2) {
  s = String(s || '').replace(/[^가-힣]/g, '');
  if (!s) return '';
  if (list.includes(s)) return s;
  let best = '', bd = Infinity, tie = false;
  for (const w of list) {
    const d = mpJamoDist(s, w);
    if (d < bd) { bd = d; best = w; tie = false; } else if (d === bd) tie = true;
  }
  return bd <= maxDist && !tie ? best : '';
}

// 차량번호 가운데 글자. 한글이면 그대로, 영문으로 잘못 읽은 흔한 모양(아→Of·ot)은 고치고, 나머지는 모름('').
function mpFixPlateMid(s) {
  if (/^[가-힣]$/.test(s)) return s;
  if (/^(of|ot|0f|af|ol|oh)$/i.test(s)) return '아';
  return '';
}

const MP_PHOTO_NOT_NAME = new Set([...MP_PLATE_REGIONS, '기사', '사명', '기사명', '성명', '차량', '번호', '차량번호', '연락처', '비고', '합계']);

// OCR 글자 한 판을 줄 단위로 읽어 차량 줄 목록과 제목 정보(농장주·출하처·합계 대수)를 뽑는다.
function mpPhotoParsePass(text) {
  const out = { rows: [], owner: '', shipTo: '', total: null };
  const all = String(text || '');
  const om = all.replace(/[ \t]+/g, ' ').match(/([가-힣]{2,4})\s?농\s?가/);
  if (om) out.owner = om[1];
  const sm = all.match(/([가-힣]{2,6}(?:식품|푸드|축산|도계장|에프앤비|F&B))/);
  if (sm && !/출하|차량/.test(sm[1])) out.shipTo = sm[1];
  for (const raw of all.split(/\r?\n/)) {
    const line = raw.replace(/[|ㅣ)(\[\]{}_,;:'"“”‘’`~!?]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (/합\s?계/.test(line)) {
      const t = line.match(/(\d{1,3})\s?대/);
      if (t) out.total = Number(t[1]);
      continue;
    }
    const row = { name: '', region: '', num: '', mid: '', tail: '', phone: '', regNo: '', note: '' };
    let cut = line.length;
    // 차량번호: [지역 2자] 2~3자리 숫자 + 한 글자 + 4자리 숫자 ("경기 91 아 2886", "서울80바6462")
    const pm = line.match(/(?:([가-힣A-Za-z]{1,3}) ?)?(\d{2,3}) ?([가-힣]|[A-Za-z0-9]{1,2}(?= ?\d{4})) ?(\d{4})(?!\d)/);
    if (pm && !/-\s*$/.test(line.slice(0, pm.index))) {
      row.region = mpFixWord(pm[1], MP_PLATE_REGIONS);
      row.num = pm[2]; row.mid = mpFixPlateMid(pm[3]); row.tail = pm[4];
      cut = Math.min(cut, pm.index);
    }
    // 축산차량등록번호: 도-시군-2자리-4자리
    const rm = line.match(/([가-힣A-Za-z]{1,3}) ?- ?([가-힣A-Za-z]{1,4}) ?- ?(\d{2}) ?- ?(\d{4})(?!\d)/);
    if (rm) {
      const doName = mpFixWord(rm[1], MP_PLATE_REGIONS), sigun = mpFixWord(rm[2], MP_SIGUN);
      if (doName && sigun) row.regNo = `${doName}-${sigun}-${rm[3]}-${rm[4]}`;
      cut = Math.min(cut, rm.index);
    }
    // 연락처: 3~4자리-4자리(축산차량등록번호의 2자리-4자리와 겹치지 않는다). 앞자리를 못 읽어도 휴대폰(010)으로 본다.
    //   앞자리는 "0-"·"0o-"처럼 깨져 읽히기도 해서 0으로 시작하는 짧은 조각도 받아 준다. 숫자 바로 뒤에서는 시작하지 않는다
    //   (축산차량등록번호 끝 "0017"의 "017"을 앞자리로 잘못 붙이지 않게).
    const phs = [...line.matchAll(/(?<![\d-])(?:(01[016789]|0[1lIoO]?[0oO]?) ?-? ?)?(\d{3,4}) ?- ?(\d{4})(?!\d)/g)];
    const ph = phs.filter(m => !(rm && m.index >= rm.index && m.index < rm.index + rm[0].length)).pop();
    if (ph) {
      row.phone = `${/^01[016789]$/.test(ph[1] || '') ? ph[1] : '010'}-${ph[2]}-${ph[3]}`;
      cut = Math.min(cut, ph.index);
    }
    const nm = line.match(/H ?- ?(\d{1,3})(?!\d)/i);
    if (nm) row.note = 'H-' + nm[1];
    if (!row.tail && !(row.phone && row.regNo)) continue; // 차량 줄이 아님(제목·머리글·안내문)
    const names = (line.slice(0, cut).match(/[가-힣]{2,4}/g) || []).filter(w => !MP_PHOTO_NOT_NAME.has(w));
    row.name = names.length ? names[names.length - 1] : '';
    out.rows.push(row);
  }
  return out;
}

const mpPhotoDigits = s => String(s || '').replace(/\D/g, '');
function mpPhotoVehicle(r) {
  return r.region && r.num && r.mid && r.tail ? `${r.region}${r.num}${r.mid}${r.tail}` : '';
}
// 숫자 문자열 두 개가 같은 길이일 때 다른 자리 수(길이가 다르면 Infinity)
function mpDigitDist(a, b) {
  if (!a || a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += a[i] !== b[i];
  return d;
}

// 여러 판에서 읽은 줄을 같은 차량끼리 묶어 칸마다 다수결로 고른다. 판은 잘 읽히는 순서로 넘긴다(동점이면 앞 판).
function mpPhotoMerge(passes) {
  const clusters = [];
  const sim = (c, r) => {
    let s = 0;
    if (r.phone && c.rows.some(x => x.phone && mpDigitDist(mpPhotoDigits(x.phone).slice(-8), mpPhotoDigits(r.phone).slice(-8)) <= 1)) s += 3;
    if (r.tail && c.rows.some(x => x.tail && mpDigitDist(x.num + x.tail, r.num + r.tail) <= 1)) s += 2;
    if (r.regNo && c.rows.some(x => x.regNo === r.regNo)) s += 2;
    if (r.note && c.rows.some(x => x.note === r.note)) s += 1;
    if (r.name && c.rows.some(x => x.name === r.name)) s += 1;
    return s;
  };
  passes.forEach((p, pi) => p.rows.forEach((r, ri) => {
    let best = null, bs = 0;
    for (const c of clusters) {
      if (c.passes.has(pi)) continue;
      const s = sim(c, r);
      if (s > bs) { bs = s; best = c; }
    }
    if (best && bs >= 2) { best.rows.push(r); best.passes.add(pi); best.pos.push(ri / Math.max(1, p.rows.length)); }
    else clusters.push({ rows: [r], passes: new Set([pi]), pos: [ri / Math.max(1, p.rows.length)] });
  }));
  const vote = vals => {
    const cnt = new Map();
    vals.forEach(v => { if (v) cnt.set(v, (cnt.get(v) || 0) + 1); });
    let best = '', n = 0;
    for (const [v, k] of cnt) if (k > n) { best = v; n = k; }
    return { value: best, agree: n, total: vals.filter(Boolean).length };
  };
  const okName = v => /^[가-힣]{2,4}$/.test(v) && !MP_PHOTO_NOT_NAME.has(v);
  const rows = clusters.map(c => {
    const pick = (k, ok = v => !!v) => vote(c.rows.map(r => (ok(r[k]) ? r[k] : '')));
    const name = pick('name', okName), region = pick('region'), num = pick('num'), mid = pick('mid'), tail = pick('tail');
    const phone = pick('phone', v => /^01\d-\d{3,4}-\d{4}$/.test(v)), regNo = pick('regNo'), note = pick('note');
    const r = { name: name.value, region: region.value, num: num.value, mid: mid.value, tail: tail.value,
      phone: phone.value, regNo: regNo.value, note: note.value };
    r.vehicleNo = mpPhotoVehicle(r);
    // 판마다 다르게 읽었거나 한 판에서만 읽은 칸은 확인이 필요하다고 표시한다.
    const shaky = (f, label) => (!f.value || (passes.length > 1 && f.agree < Math.min(2, passes.length)) || f.agree < f.total / 2 ? [label] : []);
    r.unsure = [...shaky(name, '성명'), ...(r.vehicleNo ? [region, num, mid, tail].some(f => shaky(f, 'x').length) ? ['차량번호'] : [] : ['차량번호']),
      ...shaky(phone, '전화')];
    r.seen = c.passes.size;
    r.pos = c.pos.reduce((a, b) => a + b, 0) / c.pos.length;
    return r;
  });
  // 두 판 이상에서 보인 줄만 남긴다(한 판에서만 나온 줄은 글자 찌꺼기인 경우가 많다). 다만 판이 하나뿐이면 그대로.
  const keep = rows.filter(r => passes.length < 2 || r.seen >= 2 || (r.vehicleNo && r.phone));
  keep.sort((a, b) => a.pos - b.pos);
  const pickHead = k => vote(passes.map(p => p[k])).value;
  const totals = passes.map(p => p.total).filter(n => n != null);
  return { rows: keep, owner: pickHead('owner'), shipTo: pickHead('shipTo'), total: totals.length ? vote(totals.map(String)).value * 1 : null };
}

// 운송인 명단(carriers)과 지난 승인서로 바로잡는다. known: [{ name, vehicleNo, phone, regNo }]
function mpPhotoCorrect(rows, known) {
  const kv = known.filter(k => k.vehicleNo).map(k => ({ ...k, vk: String(k.vehicleNo).replace(/\s+/g, ''), dg: mpPhotoDigits(k.vehicleNo) }));
  // 앞 글자가 같고 한 글자 빠진 경우(남일 ↔ 남일우)도 같은 사람으로 본다.
  const isPrefix = (a, b) => a && b && Math.abs(a.length - b.length) === 1 && (a.startsWith(b) || b.startsWith(a));
  const nameClose = (a, b) => a && b && (a === b || mpJamoDist(a, b) <= 3 || isPrefix(a, b));
  return rows.map(r0 => {
    const r = { ...r0, fixed: [], unsure: [...(r0.unsure || [])], hint: '' };
    const dg = r.num + r.tail;
    const drop = label => { r.unsure = r.unsure.filter(x => x !== label); };
    // 명단의 이름은 사진에서 이름을 못 읽었거나(확인 필요), 한 글자 빠지게 읽었을 때만 쓴다.
    // 사진에서 또렷이 읽은 이름이 명단과 다르면(박동옥 ↔ 박동욱) 사진 쪽을 두고 노란 칸으로 비교하게 한다.
    const setName = (n, sure = false) => {
      if (!n || n === r.name) { if (n) drop('성명'); return; }
      if (sure || !r.name || r.unsure.includes('성명') || (isPrefix(n, r.name) && n.length > r.name.length)) {
        r.name = n; r.fixed.push('성명'); drop('성명');
      } else {
        r.hint = `운송인 명단에는 "${n}"`;
        if (!r.unsure.includes('성명')) r.unsure.push('성명');
      }
    };
    const setVeh = (v, label) => { if (v && v !== r.vehicleNo) { r.vehicleNo = v; r.fixed.push(label || '차량번호'); } drop('차량번호'); };
    // ① 전화번호가 같은 운송인
    const pd = mpPhotoDigits(r.phone);
    const byPhone = pd ? known.filter(k => mpPhotoDigits(k.phone) === pd) : [];
    if (byPhone.length) {
      const k = byPhone.find(x => nameClose(x.name, r.name)) || (byPhone.every(x => x.name === byPhone[0].name) ? byPhone[0] : null);
      if (k) {
        // 전화번호와 차량번호가 둘 다 명단의 같은 사람과 맞고 이름도 한두 자모만 다르면(박동목 ↔ 박동옥) 명단의 이름을 믿는다.
        const kd = kv.filter(x => x.name === k.name).map(x => x.dg);
        const vehOk = dg && kd.some(d => mpDigitDist(d, dg) <= 1);
        setName(k.name, vehOk && mpJamoDist(k.name, r.name || '') <= 2);
        drop('전화');
        const veh = kv.filter(x => x.name === k.name && (!dg || mpDigitDist(x.dg, dg) <= 2));
        if (veh.length && new Set(veh.map(x => x.vk)).size === 1) setVeh(veh[0].vk);
        if (!r.regNo && k.regNo) r.regNo = k.regNo;
      }
    }
    // ② 차량번호 숫자가 같은(또는 한 자리만 다른) 차량: 이름도 비슷하면 그 차량·이름으로
    if (dg) {
      const exact = kv.filter(x => x.dg === dg);
      const near = exact.length ? exact : kv.filter(x => mpDigitDist(x.dg, dg) === 1 && nameClose(x.name, r.name));
      const vs = [...new Set(near.map(x => x.vk))];
      if (vs.length === 1) {
        const hit = near[0];
        if (exact.length || nameClose(hit.name, r.name)) {
          setVeh(vs[0]);
          const names = [...new Set(near.map(x => x.name).filter(Boolean))];
          if (names.length === 1 && (!r.name || nameClose(names[0], r.name))) setName(names[0]);
          if (!r.phone) { const p = near.find(x => x.phone); if (p) r.phone = p.phone; }
          if (!r.regNo) { const g = near.find(x => x.regNo); if (g) r.regNo = g.regNo; }
        }
      }
    }
    // ③ 이름이 같은 운송인이 차량 한 대뿐이고 숫자가 두 자리 이내로 비슷하면 그 차량
    if (r.name && r.unsure.includes('차량번호')) {
      const veh = kv.filter(x => x.name === r.name && (!dg || mpDigitDist(x.dg, dg) <= 2));
      if (veh.length && new Set(veh.map(x => x.vk)).size === 1) setVeh(veh[0].vk);
    }
    if (!r.vehicleNo && (r.num || r.tail)) r.vehicleNo = `${r.region || '??'}${r.num}${r.mid || '?'}${r.tail}`;
    return r;
  });
}

// ─── 화면 ────────────────────────────────────────────────────────────────────
let mpBulkPhoto = null; // 사진 명단 모드일 때 { url, name, rows:[{name,vehicleNo,phone,regNo,note,...}], shipTo, total, owner, runId }

function mpPhotoIsImage(file) {
  return /^image\//.test(file.type || '') || /\.(png|jpe?g|webp|bmp|gif|heic|heif)$/i.test(file.name || '');
}

function mpLocalToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 모달을 엑셀/사진 모드에 맞게 바꾼다(제목·시트 선택·사진 칸).
function mpBulkSetMode(photo) {
  document.getElementById('mpbulk-title').textContent = photo ? '이동승인서 일괄 발급 — 출하차량 리스트 사진' : '이동승인서 일괄 발급 — 엑셀 명단 미리보기';
  document.getElementById('mpbulk-sheet-group').style.display = photo ? 'none' : '';
  document.getElementById('mpbulk-photo-box').style.display = photo ? '' : 'none';
  document.getElementById('mpbulk-photo-edit-hint').style.display = photo ? '' : 'none';
}

function mpPhotoSetStatus(html, kind) {
  const el = document.getElementById('mpbulk-photo-status');
  el.innerHTML = html;
  el.className = 'mpbulk-photo-status' + (kind ? ' ' + kind : '');
}

// 사진 한 장을 크기를 맞춰 캔버스로(작은 캡처는 키우고 큰 사진은 줄인다). 조금 기운 사진은 바로 세운다.
function mpPhotoCanvas(bmp, rotation, width) {
  const r = ((rotation % 360) + 360) % 360;
  const sw = r % 180 ? bmp.height : bmp.width;
  const scale = Math.max(0.25, Math.min(4, width / sw));
  let c = dstDrawRotated(bmp, r, Math.max(bmp.width, bmp.height) * scale + 1, Math.max(bmp.width, bmp.height) * scale);
  if (scale > 2) { // dstDrawRotated는 두 배까지만 키운다
    const big = document.createElement('canvas');
    big.width = Math.round(c.width * scale / 2); big.height = Math.round(c.height * scale / 2);
    const ctx = big.getContext('2d'); ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, big.width, big.height); ctx.drawImage(c, 0, 0, big.width, big.height);
    c = big;
  }
  const skew = dstEstimateSkew(c);
  return Math.abs(skew) >= 0.3 ? dstRotateBy(c, skew) : c;
}

// 시험해 보니 캡처 화면은 ①폭 1500px 회색조·한 열(PSM 4)이 가장 잘 읽혔고, ②폭 3000px 흑백·한 덩어리(PSM 6),
// ③폭 2300px 흑백·한 열이 그다음이었다. 판마다 틀리는 칸이 달라서 셋을 합치면 거의 다 맞는다.
const MP_PHOTO_PASSES = [
  { width: 1500, bin: false, psm: '4' },
  { width: 3000, bin: true, psm: '6' },
  { width: 2300, bin: true, psm: '4' },
];

async function mpPhotoReadPasses(blob, rotation, alive, onPass) {
  const worker = await dstGetWorker();
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const passes = [], texts = [];
  try {
    for (let i = 0; i < MP_PHOTO_PASSES.length; i++) {
      if (!alive()) return null;
      onPass(i);
      const p = MP_PHOTO_PASSES[i];
      const c = mpPhotoCanvas(bmp, rotation, p.width);
      await worker.setParameters({ tessedit_pageseg_mode: p.psm });
      const { data } = await worker.recognize(p.bin ? dstBinarize(c) : c);
      texts.push(data.text || '');
      passes.push(mpPhotoParsePass(data.text || ''));
      if (i === 0 && !passes[0].rows.length) break; // 첫 판에서 차량 줄이 하나도 없으면 방향부터 다시 본다
    }
  } finally { bmp.close?.(); }
  return { passes, texts };
}

function mpPhotoKnown() {
  const out = load('carriers').map(c => ({ name: c.name, vehicleNo: c.vehicleNo, phone: c.phone, regNo: /^[가-힣]{2}-[가-힣]{2,3}-\d{2}-\d{4}$/.test(c.note || '') ? c.note : '' }));
  load('movePermits').forEach(m => { if (m.carrierName && m.vehicleNo) out.push({ name: m.carrierName, vehicleNo: m.vehicleNo, phone: m.carrierPhone || '', regNo: '' }); });
  return out;
}

// 제목의 "○○○ 농가"(농장주) → 농장. 같은 농장주의 농장이 여럿이면 육계·사육 중인 농장을 먼저.
function mpPhotoFarmFor(owner, text) {
  const farms = load('farms');
  const flat = String(text || '').replace(/\s+/g, '');
  let hits = owner ? farms.filter(f => f.owner && (f.owner === owner || mpJamoDist(f.owner, owner) <= 1)) : [];
  if (!hits.length) hits = farms.filter(f => f.owner && f.owner.length >= 2 && flat.includes(f.owner + '농가'));
  if (!hits.length) hits = farms.filter(f => f.name && f.name.length >= 3 && flat.includes(f.name.replace(/\s+/g, '')));
  if (hits.length > 1) {
    const active = hits.filter(f => load('batches').some(b => b.farmId === f.id && b.status === 'active'));
    if (active.length === 1) return active[0];
  }
  return hits.length === 1 ? hits[0] : null;
}

async function onMpBulkPhoto(file) {
  if (mpBulkPhoto?.url) URL.revokeObjectURL(mpBulkPhoto.url);
  const runId = (mpBulkPhoto?.runId || 0) + 1;
  mpBulkPhoto = { url: URL.createObjectURL(file), name: file.name, rows: [], shipTo: '', total: null, owner: '', runId, busy: true };
  const st = mpBulkPhoto;
  const alive = () => mpBulkPhoto === st && st.runId === runId && document.getElementById('modal-mp-bulk').classList.contains('open');
  mpBulkWb = null;
  mpBulkRows = [];
  mpBulkSetMode(true);
  populateFarmSelect('mpbulk-farm', '');
  document.getElementById('mpbulk-use-vet').checked = false;
  document.getElementById('mpbulk-file-name').textContent = file.name || '붙여넣은 사진';
  document.getElementById('mpbulk-photo-img').src = st.url;
  const dateEl = document.getElementById('mpbulk-photo-date');
  if (!dateEl.value) dateEl.value = mpLocalToday();
  renderMpBulkPreview();
  openModal('modal-mp-bulk');

  const first = !dstWorker;
  dstProgressSink = m => {
    if (!alive()) return;
    const label = DST_STATUS_KO[m.status] || '준비 중';
    const pct = typeof m.progress === 'number' && m.progress > 0 && m.progress < 1 ? ` ${Math.round(m.progress * 100)}%` : '';
    mpPhotoSetStatus(`<span class="dst-spin"></span> ${st.passLabel || ''}${label}${pct}…` +
      (first ? '<div class="text-muted" style="font-size:11px">처음 한 번은 문자인식 자료(약 9MB)를 내려받느라 1~2분 걸릴 수 있습니다.</div>' : ''), 'busy');
  };
  try {
    mpPhotoSetStatus('<span class="dst-spin"></span> 사진을 읽을 준비를 하는 중…', 'busy');
    const onPass = i => { st.passLabel = `(${i + 1}/${MP_PHOTO_PASSES.length}번째 읽기) `; };
    let read = await mpPhotoReadPasses(file, 0, alive, onPass);
    if (!read) return;
    if (!read.passes[0].rows.length) {
      // 사진이 옆으로 눕거나 거꾸로 찍혔을 수 있다 — 거래명세표와 같은 방법으로 방향을 골라 다시 읽는다.
      mpPhotoSetStatus('<span class="dst-spin"></span> 사진 방향을 확인하는 중…', 'busy');
      const sink = dstProgressSink; dstProgressSink = null;
      const tried = await dstDetectRotation(file, await dstGetWorker(), alive);
      dstProgressSink = sink;
      if (!alive()) return;
      for (const t of (tried || []).filter(t => t.rot !== 0).slice(0, 2)) {
        const again = await mpPhotoReadPasses(file, t.rot, alive, onPass);
        if (!again) return;
        if (again.passes[0].rows.length) { read = again; break; }
      }
    }
    if (!alive()) return;
    const merged = mpPhotoMerge(read.passes);
    const rows = mpPhotoCorrect(merged.rows, mpPhotoKnown());
    st.rows = rows.map(r => ({ ...r, include: true }));
    st.shipTo = merged.shipTo; st.total = merged.total; st.owner = merged.owner;
    st.text = read.texts.join('\n\n───── 다른 방식으로 다시 읽은 글자 ─────\n\n');
    document.getElementById('mpbulk-photo-text').textContent = st.text;
    const farm = mpPhotoFarmFor(merged.owner, read.texts[0]);
    if (farm) document.getElementById('mpbulk-farm').value = farm.id;
    st.busy = false;
    loadMpBulkSheet();
    mpPhotoSummary(farm);
  } catch (e) {
    if (!alive()) return;
    st.busy = false;
    mpPhotoSetStatus('사진을 읽지 못했습니다: ' + mpEscapeHtml(e.message || String(e)), 'warn');
  } finally {
    if (mpBulkPhoto === st) st.passLabel = '';
  }
}

function mpPhotoSummary(farm) {
  const st = mpBulkPhoto;
  const n = st.rows.length;
  if (!n) {
    mpPhotoSetStatus('차량 줄을 찾지 못했습니다. 표가 화면에 크게 나오게 다시 찍거나 캡처해서 올려 주세요.', 'warn');
    return;
  }
  const parts = [`차량 ${n}대를 읽었습니다`];
  if (st.total != null) parts.push(st.total === n ? `사진의 합계 ${st.total}대와 같습니다` : `<strong>사진의 합계는 ${st.total}대</strong>입니다 — 빠진 차량이 있는지 확인하세요`);
  const fixed = st.rows.filter(r => r.fixed.length).length;
  if (fixed) parts.push(`${fixed}대는 운송인 명단·지난 승인서로 바로잡았습니다`);
  const unsure = st.rows.filter(r => r.unsure.length).length;
  if (unsure) parts.push(`<strong>${unsure}대는 노란 칸을 사진과 비교해 확인하세요</strong>`);
  parts.push(farm ? `농장: ${mpEscapeHtml(farm.name)}(${mpEscapeHtml(farm.owner || '')})` : (st.owner ? `"${mpEscapeHtml(st.owner)} 농가"와 맞는 농장을 찾지 못했습니다 — 농장을 고르세요` : '농장을 고르세요'));
  if (st.shipTo) parts.push(`출하처: ${mpEscapeHtml(st.shipTo)}`);
  mpPhotoSetStatus(parts.join(' · '), (st.total != null && st.total !== n) || unsure || !farm ? 'warn' : 'ok');
}

// 사진 명단 → 엑셀 명단과 같은 표(머리글 + 줄)로 만들어 mpParseRoster로 넘긴다. 농장·중복·서식 판단은 엑셀과 같다.
function mpPhotoBulkRows(farm, useVet) {
  const st = mpBulkPhoto;
  const issueDate = document.getElementById('mpbulk-photo-date').value || mpLocalToday();
  const sampling = mpSamplingDateFor(issueDate);
  const sheet = [['발급일', '운송인성명', '운송차량번호', '시료채취일', '출하처']];
  st.rows.forEach(r => sheet.push([issueDate, r.name, r.vehicleNo, sampling, st.shipTo || '']));
  const rows = mpParseRoster(sheet, farm, useVet) || [];
  rows.forEach(row => {
    const i = row.sheetRow - 2;
    const p = st.rows[i];
    row.photoIndex = i;
    row.draft.carrierPhone = p.phone || '';
    // 성명이 없거나 차량번호에 못 읽은 글자(?)가 남은 줄은 고칠 때까지 발급하지 않는다.
    const blocked = [];
    if (!p.name) blocked.push('성명을 적어주세요');
    if (/\?/.test(p.vehicleNo)) blocked.push('차량번호의 ? 글자를 고쳐주세요');
    if (blocked.length) { row.invalid = true; row.include = false; row.issues.unshift(...blocked); }
    else if (!row.invalid && !row.dup) row.include = p.include !== false;
    if (p.fixed.length) row.issues.push(`${p.fixed.join('·')}: 운송인 명단으로 보정`);
    if (p.unsure.length) row.issues.push(`확인: ${p.unsure.join('·')}`);
    if (p.hint) row.issues.push(p.hint);
  });
  return rows;
}

function mpPhotoEdit(i, field, value) {
  const p = mpBulkPhoto?.rows[i];
  if (!p) return;
  p[field] = String(value || '').trim();
  if (field === 'name') p.hint = '';
  if (field === 'vehicleNo') p.vehicleNo = p.vehicleNo.replace(/\s+/g, '');
  const label = { name: '성명', vehicleNo: '차량번호', phone: '전화' }[field];
  p.unsure = p.unsure.filter(x => x !== label);
  loadMpBulkSheet();
}

function mpPhotoToggleText() {
  const el = document.getElementById('mpbulk-photo-text');
  el.style.display = el.style.display === 'none' ? '' : 'none';
}

// 카톡 등에서 복사한 사진을 목록 화면에 바로 붙여넣어도 된다(Ctrl+V).
document.addEventListener('paste', e => {
  if (!document.getElementById('page-movepermit')?.classList.contains('active')) return;
  if (document.querySelector('.modal-bg.open:not(#modal-mp-bulk)')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
  const item = [...(e.clipboardData?.items || [])].find(x => x.kind === 'file' && /^image\//.test(x.type));
  if (!item) return;
  e.preventDefault();
  const f = item.getAsFile();
  onMpBulkPhoto(new File([f], '붙여넣은 사진.png', { type: f.type || 'image/png' }));
});
