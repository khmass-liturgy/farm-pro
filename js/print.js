// ─── 인쇄 쪽수 맞추기 ───────────────────────────────────────────────────
// 인쇄 서식(.print-page)은 @media print 안에서만 스타일이 적용돼서 화면에서는 높이를 잴 수 없다.
// 그래서 보이지 않는 iframe에 같은 스타일을 "항상 적용"으로 바꿔 넣고 A4 인쇄 폭(190mm)으로
// 그려서 높이를 잰다(A4 한 장 = 위아래 여백 10mm씩 빼고 277mm).
// 예전에는 무조건 한 장에 넣으려고 절반 크기까지 줄여서 글자가 너무 작았다(사용자 요청으로 변경).
// 지금은: 한 장보다 조금(12%까지) 넘치면 살짝만 줄여 한 장에, 그보다 많으면 줄이지 않고 두 장으로 나눈다.
// 두 장에도 안 들어가면 최대 80%까지만 줄여 두 장에 맞추고, 그래도 넘치면 그대로 다음 장으로 넘긴다.
// 장이 넘어가면 표 머리글(thead)은 브라우저가 새 장 맨 위에 다시 찍는다.
const PRINT_PAGE_HEIGHT_PX = 277 / 25.4 * 96 - 16; // 277mm를 96dpi 픽셀로, 반올림 오차 여유 16px
const PRINT_ONE_PAGE_SLACK = 1.12;   // 한 장보다 이만큼까지 넘치면 줄여서 한 장에
const PRINT_ONE_PAGE_MIN_SCALE = 0.88;
const PRINT_TWO_PAGE_MIN_SCALE = 0.8;
const PRINT_TWO_PAGE_FILL = 0.94;     // 두 장으로 나눌 때 줄 단위로 끊기며 생기는 빈칸 몫

async function fitPrintHtmlToPages(html) {
  try {
    const link = document.querySelector('link[rel="stylesheet"][href*="styles.css"]');
    const css = (await (await fetch(link.href)).text())
      .replace(/@page\s*\{[^}]*\}/g, '')
      .replace(/@media print/g, '@media all');
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:190mm;height:1200px;border:0;visibility:hidden';
    document.body.appendChild(frame);
    // 주어진 html을 그려서 .print-page의 높이(px)를 잰다.
    const measure = async variant => {
      await new Promise(resolve => {
        frame.onload = resolve;
        frame.srcdoc = `<!doctype html><meta charset="utf-8"><style>${css}</style><body style="margin:0"><div id="print-area">${variant}</div></body>`;
      });
      const page = frame.contentDocument.querySelector('.print-page');
      return page ? page.getBoundingClientRect().height : 0;
    };
    const withScale = scale => html.replace(/<div class="(print-page[^"]*)">/, (m, cls) => `<div class="${cls}" style="zoom:${scale.toFixed(4)};width:${(190 / scale).toFixed(2)}mm">`);
    // 줄이면 줄바꿈이 달라져 높이가 정확히 비례하지 않으므로, 실제로 들어갈 때까지 다시 재며 조금씩 더 줄인다.
    const shrinkTo = async (height, target, minScale) => {
      let scale = Math.max(minScale, target / height);
      for (let i = 0; i < 5 && scale > minScale; i++) {
        const h = await measure(withScale(scale));
        if (h <= target) break;
        scale = Math.max(minScale, scale * target / h * 0.99);
      }
      return scale;
    };
    const height = await measure(html);
    let out = html;
    if (height > PRINT_PAGE_HEIGHT_PX) {
      if (height <= PRINT_PAGE_HEIGHT_PX * PRINT_ONE_PAGE_SLACK) {
        out = withScale(await shrinkTo(height, PRINT_PAGE_HEIGHT_PX, PRINT_ONE_PAGE_MIN_SCALE));
      } else {
        const twoPages = PRINT_PAGE_HEIGHT_PX * 2 * PRINT_TWO_PAGE_FILL;
        if (height > twoPages) out = withScale(await shrinkTo(height, twoPages, PRINT_TWO_PAGE_MIN_SCALE));
      }
    }
    frame.remove();
    return out;
  } catch (e) {
    console.warn('[farm-pro] 인쇄 쪽수 맞춤 계산 실패(원래 크기로 인쇄합니다):', e);
    return html;
  }
}

async function printProgram(id) {
  const prog = load('programs').find(p => p.id === id);
  if (!prog) return;
  document.getElementById('print-area').innerHTML = await fitPrintHtmlToPages(buildProgramPrintHtml(prog));
  closeModal('modal-prog-view');
  setTimeout(() => window.print(), 200);
}

// ─── 서식을 PDF 파일로 저장(앱이 직접 만든다) ─────────────────────────────────
// 휴대폰에서 「인쇄 → PDF로 저장」을 하면 휴대폰 다크 모드(안드로이드 크롬·삼성 인터넷)가 인쇄 서식의
// 바탕색 칸(표 머리글·줄무늬·일령 칸)을 어둡게 바꿔 검은 칸으로 찍는 일이 있었다(사용자 보고).
// 그래서 브라우저 인쇄를 거치지 않고 앱이 직접 PDF 파일을 만든다: 인쇄 서식을 숨은 iframe에 그려
// html2canvas로 그림을 뜨고(그림은 다크 모드가 바꾸지 못한다) jsPDF로 A4에 붙인다(이동승인서 PDF 저장과 같은 방식).
//  - .print-page 하나가 PDF 한 장에서 시작한다(인쇄의 「한 건 = 한 장」과 같다).
//  - 한 장보다 조금(12%까지) 넘치면 살짝 줄여 한 장에 넣는다(fitPrintHtmlToPages와 같은 기준).
//  - 그보다 길면 줄이지 않고 여러 장으로 나눈다. 끊는 자리는 표의 줄 경계를 먼저 찾고, 글자 줄·그림은
//    절대 가로지르지 않는다. 표 중간에서 새 장이 시작되면 그 표의 머리글(thead)을 맨 위에 다시 그린다.
const PDF_PAGE_MM = { width: 190, height: 277, margin: 10 };   // A4 210×297mm에서 여백 10mm씩
const PDF_ONE_PAGE_SLACK = 1.12;
const PDF_MAX_CANVAS_PX = 14e6;   // 휴대폰(특히 아이폰) 캔버스 한도(약 1,600만 화소) 아래로 그림 배율을 맞춘다

async function buildPrintPdf(html, onProgress) {
  await Promise.all(MP_PDF_LIBS.map(mpLoadScript));
  const css = await kakaoPrintCss();
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:1200px;border:0;';
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="color-scheme" content="only light"><base href="${document.baseURI}"><style>${css}</style></head><body style="margin:0;background:#fff"><div id="print-area" style="width:190mm;max-width:none;margin:0"></div></body></html>`);
    doc.close();
    const area = doc.getElementById('print-area');
    area.innerHTML = html;
    await Promise.race([
      Promise.all([...area.querySelectorAll('img')].map(img => img.complete ? null : new Promise(res => { img.onload = img.onerror = res; }))),
      new Promise(res => setTimeout(res, 20000)),
    ]);
    if (doc.fonts?.ready) await doc.fonts.ready;
    let pages = [...area.querySelectorAll('.print-page')].filter(el => !el.parentElement.closest('.print-page'));
    if (!pages.length) pages = [area];
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    let first = true;
    for (let i = 0; i < pages.length; i++) {
      if (onProgress) onProgress(i + 1, pages.length);
      await addPrintPageToPdf(pdf, pages[i], first);
      first = false;
    }
    return pdf;
  } finally { frame.remove(); }
}

async function addPrintPageToPdf(pdf, page, first) {
  const doc = page.ownerDocument;
  const box = page.getBoundingClientRect();
  // 도장처럼 서식 밖으로 조금 삐져나온 것도 잘리지 않게 담는다.
  let right = box.right, bottom = box.bottom;
  page.querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width && r.height) { right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom); }
  });
  const cssW = Math.ceil(right - box.left), cssH = Math.ceil(bottom - box.top);
  const scale = Math.max(1, Math.min(2, Math.sqrt(PDF_MAX_CANVAS_PX / (cssW * cssH))));
  const canvas = await window.html2canvas(page, { scale, backgroundColor: '#ffffff', useCORS: true, width: cssW, height: cssH });
  const k = canvas.width / cssW;                        // CSS px → 그림 px
  const pxPerMm = canvas.width / PDF_PAGE_MM.width;     // 그림 폭을 인쇄 폭(190mm)에 맞춘다
  const pageH = Math.floor(PDF_PAGE_MM.height * pxPerMm);
  const addImage = (cv, w, h) => {
    if (!first) pdf.addPage();
    first = false;
    pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', PDF_PAGE_MM.margin + (PDF_PAGE_MM.width - w) / 2, PDF_PAGE_MM.margin, w, h);
  };

  // 한 장(조금 넘치면 살짝 줄여서)
  if (canvas.height <= pageH * PDF_ONE_PAGE_SLACK) {
    const shrink = Math.min(1, pageH / canvas.height);
    addImage(canvas, PDF_PAGE_MM.width * shrink, canvas.height / pxPerMm * shrink);
    return;
  }

  // 여러 장: 끊어도 되는 자리를 모은다.
  const y = v => Math.round((v - box.top) * k);
  const solid = [];   // 가로지르면 안 되는 것(글자 줄, 그림)의 [위, 아래]
  const walker = doc.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.height) solid.push([y(r.top), y(r.bottom)]);
  }
  page.querySelectorAll('img, svg, canvas').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.height) solid.push([y(r.top), y(r.bottom)]);
  });
  const crosses = c => solid.some(([a, b]) => a < c - 1 && b > c + 1);
  const rowCuts = new Set();   // 표의 줄 경계·서식 덩어리 경계(먼저 쓴다)
  page.querySelectorAll('tr').forEach(tr => rowCuts.add(y(tr.getBoundingClientRect().bottom)));
  [...page.children].forEach(el => { const r = el.getBoundingClientRect(); rowCuts.add(y(r.top)); rowCuts.add(y(r.bottom)); });
  const lineCuts = new Set();  // 글자 줄 사이(줄 경계가 없을 때)
  solid.forEach(([a, b]) => { lineCuts.add(a - 1); lineCuts.add(b + 1); });
  const pick = (set, lo, hi) => {
    let best = 0;
    for (const c of set) if (c > lo && c <= hi && c > best && !crosses(c)) best = c;
    return best;
  };
  const heads = [...page.querySelectorAll('table')].map(t => {
    const th = t.tHead;
    if (!th) return null;
    return { top: y(th.getBoundingClientRect().top), bottom: y(th.getBoundingClientRect().bottom), end: y(t.getBoundingClientRect().bottom) };
  }).filter(Boolean);

  let start = 0;
  while (start < canvas.height - 2) {
    // 표 중간에서 시작하는 장이면 맨 위에 그 표의 머리글을 다시 그린다.
    const head = start > 0 ? heads.filter(h => start >= h.bottom && start < h.end - 2).pop() : null;
    const headH = head ? head.bottom - head.top : 0;
    const limit = start + pageH - headH;
    let end = canvas.height;
    if (limit < canvas.height) {
      const fill = start + (pageH - headH) * 0.6;   // 장이 너무 비지 않게, 되도록 60% 이상 채운 자리에서 끊는다
      end = pick(rowCuts, fill, limit) || pick(lineCuts, fill, limit)
        || pick(rowCuts, start + 20, limit) || pick(lineCuts, start + 20, limit) || limit;
    }
    const slice = document.createElement('canvas');
    slice.width = canvas.width; slice.height = headH + (end - start);
    const ctx = slice.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, slice.width, slice.height);
    if (headH) ctx.drawImage(canvas, 0, head.top, canvas.width, headH, 0, 0, canvas.width, headH);
    ctx.drawImage(canvas, 0, start, canvas.width, end - start, 0, headH, canvas.width, end - start);
    addImage(slice, PDF_PAGE_MM.width, slice.height / pxPerMm);
    start = end;
  }
}

// PDF 파일 이름: 「서식명_YYMMDD」(오늘) / 「서식명_YYYY-MM」(달을 고르는 보고서)
function pdfDatedName(base) {
  const d = new Date();
  return `${base}_${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
function pdfMonthName(base, monthInputId) {
  const ym = document.getElementById(monthInputId)?.value || '';
  return ym ? `${base}_${ym}` : pdfDatedName(base);
}
// onclick='...' 안에 넣을 이름 조각(따옴표·꺾쇠는 뺀다)
function pdfAttrText(v) {
  return String(v || '').replace(/['"\\<>&`]/g, '');
}
function pdfSafeName(name) {
  return String(name || '').replace(/[\\/:*?"<>|]/g, '_').trim() || '서식';
}

async function savePrintHtmlAsPdf(html, name, btn) {
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'PDF 만드는 중…'; }
  try {
    const pdf = await buildPrintPdf(html, (i, n) => { if (btn && n > 1) btn.textContent = `PDF 만드는 중 ${i}/${n}`; });
    pdf.save(pdfSafeName(name) + '.pdf');
  } catch (e) {
    alert('PDF 저장 실패: ' + (e?.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

// 기존 인쇄 함수(printXxx)를 그대로 써서 PDF로 저장한다: 인쇄 함수들은 모두 #print-area를 채운 뒤
// window.print()를 부르므로, 그 순간만 window.print를 가로채 인쇄 창 대신 그 내용으로 PDF를 만든다.
// 그래서 PDF 내용은 항상 인쇄와 똑같다(서식마다 PDF용 코드를 따로 두지 않는다). 인쇄 함수가 체크한 건이
// 없다는 등의 안내를 띄우고 인쇄하지 않고 끝나면 PDF도 만들지 않는다.
let pdfFromPrintBusy = false;
async function pdfFromPrint(btn, name, printFn, ...args) {
  if (pdfFromPrintBusy) return;
  pdfFromPrintBusy = true;
  const realPrint = window.print;
  let resolvePrinted;
  const printed = new Promise(res => { resolvePrinted = res; });
  window.print = () => resolvePrinted(true);
  try {
    await printFn(...args);
    const ok = await Promise.race([printed, new Promise(res => setTimeout(() => res(false), 3000))]);
    window.print = realPrint;
    if (!ok) return;
    await savePrintHtmlAsPdf(document.getElementById('print-area').innerHTML, name, btn);
  } catch (e) {
    alert('PDF 저장 실패: ' + (e?.message || e));
  } finally {
    window.print = realPrint;
    pdfFromPrintBusy = false;
  }
}

function programPdfFileName(prog) {
  return `투약프로그램_${prog.name || prog.farmName || ''}`;
}
async function downloadProgramPdf(id, btn) {
  const prog = load('programs').find(p => p.id === id);
  if (!prog) return;
  return savePrintHtmlAsPdf(buildProgramPrintHtml(prog), programPdfFileName(prog), btn);
}

// 투약 프로그램 인쇄 서식(.print-page, 내용이 많으면 인쇄 때 두 장으로 나뉜다) — 인쇄와 카톡 발송(서식 이미지)이 같이 쓴다.
function buildProgramPrintHtml(prog) {
  const farm = load('farms').find(f => f.id === prog.farmId);
  const today = new Date().toLocaleDateString('ko-KR');

  // 품종이 지정된 프로그램만 목표 온·습도 열을 함께 인쇄한다(편집 화면과 같은 기준).
  const showEnv = programHasEnv(prog);

  // 약품투약이나 백신사항이 있는 날짜만 출력한다(빈 날짜는 생략). 콕시듐 원충검사(1일령 에반트 → 14·21일령,
  // 비고에 적힘)는 농가가 시료를 보내야 하는 날이라 약품·백신이 없어도 출력한다(카톡 이미지·PDF도 이 서식을 쓴다).
  let tableRows = '';
  for (let i = 1; i <= prog.duration; i++) {
    const d = prog.days.find(x => x.day === i);
    const hasPlan = d && ((d.drugs && d.drugs.length) || d.vaccine || dayTestLabel(d));
    if (!hasPlan) continue;
    const env = showEnv ? programEnvFor(prog, i) : null;
    tableRows += `<tr>
      <td class="day-no">${i}</td>
      <td class="day-date">${programDayDateShort(prog.placementDate, i)}</td>
      <td class="drug-cell">${dayDrugLabel(d)}</td>
      <td class="vacc-cell">${dayVaccinePrintHtml(d)}</td>
      ${showEnv ? `<td class="env-cell">${env ? `${env.tRange}<br>${env.rhRange}` : '-'}</td>` : ''}
      <td>${d?.note || ''}</td>
    </tr>`;
  }
  if (!tableRows) {
    tableRows = `<tr><td colspan="${showEnv ? 6 : 5}" style="text-align:center;color:#999;padding:10pt">약품투약/백신사항이 등록된 날짜가 없습니다.</td></tr>`;
  }

  const feedItems = prog.feedItems || [];
  let feedTableHTML = '';
  if (feedItems.length) {
    const fRows = feedItems.map(it => `<tr><td>${it.name}</td><td>${it.dose||'-'}</td><td>${it.period||'-'}</td></tr>`).join('');
    feedTableHTML = `<table class="print-feed-table">
      <thead><tr><th>제품명</th><th>첨가량</th><th>첨가 시기</th></tr></thead>
      <tbody>${fRows}</tbody>
    </table>`;
  } else if (prog.feedMemo) {
    feedTableHTML = `<p>${prog.feedMemo}</p>`;
  } else {
    feedTableHTML = '<p style="color:#999">-</p>';
  }

  // 입추수수·동수는 한 칸에 「60,000수 / 8동」으로(사용자 요청). 프로그램에 없으면 농장 정보로 대신한다.
  const birdsRaw = prog.birdCount || farm?.count;
  const housesRaw = prog.houses || farm?.houses;
  const birdsText = birdsRaw ? Number(birdsRaw).toLocaleString() + '수' : '-';
  const housesText = housesRaw ? housesRaw + '동' : '-';

  const html = `
  <div class="print-page prog-print">
    <div class="print-header">
      <div style="display:flex;justify-content:space-between;align-items:flex-end">
        <h1>🐔 투약관리 프로그램</h1>
        <div style="font-size:9pt;color:#666">출력일: ${today}</div>
      </div>
      <div class="ph-meta">
        <span>프로그램명: <strong>${prog.name}</strong></span>
        <span>농장: <strong>${prog.farmName}</strong></span>
        ${farm ? `<span>농장주: <strong>${farm.owner}</strong></span>` : ''}
        ${farm?.phone ? `<span>연락처: <strong>${farm.phone}</strong></span>` : ''}
      </div>
    </div>

    <!-- 상단 정보는 한 줄(4칸): 사육기간·담당수의사·수의사 연락처는 사용자 요청으로 뺐고, 입추수수·동수는 한 칸으로 합쳤다. -->
    <div class="print-info-grid">
      <div class="print-info-cell"><div class="lbl">주소</div><div class="val">${farm?.address||'-'}</div></div>
      <div class="print-info-cell"><div class="lbl">축종</div><div class="val">${prog.species||farm?.type||'-'}</div></div>
      <div class="print-info-cell"><div class="lbl">입추수수 / 동수</div><div class="val">${birdsText} / ${housesText}</div></div>
      <div class="print-info-cell"><div class="lbl">입추예정일</div><div class="val" ${prog.placementDate ? '' : 'style="color:#aaa"'}>${prog.placementDate || '　'}</div></div>
    </div>

    ${prog.focus ? `<div class="print-focus">⚠️ 중점관리사항: ${prog.focus}</div>` : ''}

    <div class="print-section-title">일령별 투약 계획 <span style="font-weight:400;font-size:8.5pt">(약품투약·백신사항·검사가 있는 날짜만 표시)</span></div>
    <table class="print-table">
      <colgroup><col style="width:30pt"><col style="width:40pt"><col style="width:${showEnv ? 24 : 28}%"><col style="width:${showEnv ? 18 : 20}%">${showEnv ? '<col style="width:60pt">' : ''}<col></colgroup>
      <thead>
        <tr>
          <th>일령</th><th>날짜</th><th>약품투약</th><th>백신사항</th>${showEnv ? '<th>목표 온·습도</th>' : ''}<th>중요사항 / 비고</th>
        </tr>
      </thead>
      <tbody>${tableRows}</tbody>
    </table>
    ${showEnv ? `<div style="font-size:8.5pt;color:#666;margin-top:3pt">
      목표 온·습도는 ${programBreedName(prog)} 사양매뉴얼 기준의 계사 내부 값입니다. 온도계 수치보다 계군의 행동(헐떡임·웅크림·분산)을 우선 판단 기준으로 삼으세요.
    </div>` : ''}

    <div class="print-bottom">
      <div class="print-box">
        <div class="print-box-title">💊 투약 관리 포인트</div>
        <p>${prog.notes || '-'}</p>
      </div>
      <div class="print-box">
        <div class="print-box-title">🌾 사료 첨가제</div>
        ${feedTableHTML}
        ${prog.feedMemo ? `<p style="margin-top:4pt;font-size:9.5pt;color:#555">📝 ${prog.feedMemo}</p>` : ''}
      </div>
    </div>

    <div style="margin-top:6pt;font-size:8.5pt;color:#888;text-align:center">
      ※ 본 프로그램은 기본 프로그램으로 질병 상황에 따라 수의사와 상의 후 조정될 수 있습니다.
    </div>
  </div>`;
  return html;
}
