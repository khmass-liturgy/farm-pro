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

// ─── 투약 프로그램 PDF 파일로 저장 ─────────────────────────────────────────
// 휴대폰에서 「인쇄 → PDF로 저장」을 하면 휴대폰 다크 모드(안드로이드 크롬·삼성 인터넷)가 인쇄 서식의
// 바탕색 칸(표 머리글·줄무늬·일령 칸)을 어둡게 바꿔 검은 칸으로 찍는 일이 있었다(사용자 보고).
// 그래서 브라우저 인쇄를 거치지 않고 앱이 직접 PDF 파일을 만든다: 인쇄 서식을 숨은 iframe에 그려
// html2canvas로 그림을 뜨고(그림은 다크 모드가 바꾸지 못한다) jsPDF로 A4에 붙인다(이동승인서 PDF 저장과 같은 방식).
// 한 장을 넘으면 표의 줄 경계에서 끊고, 다음 장 맨 위에 표 머리글을 다시 그린다(브라우저 인쇄와 같은 모양).
const PROG_PDF_MM = { width: 190, height: 277, margin: 10 };   // A4 210×297mm에서 여백 10mm씩
async function buildProgramPdf(prog) {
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
    area.innerHTML = buildProgramPrintHtml(prog);
    if (doc.fonts?.ready) await doc.fonts.ready;
    const page = area.querySelector('.print-page');
    const canvas = await window.html2canvas(page, { scale: 2, backgroundColor: '#ffffff', useCORS: true });
    const k = canvas.width / page.getBoundingClientRect().width;          // CSS px → 그림 px
    const pxPerMm = canvas.width / PROG_PDF_MM.width;
    const pageH = Math.floor(PROG_PDF_MM.height * pxPerMm);
    const top0 = page.getBoundingClientRect().top;
    const y = el => (el.getBoundingClientRect().top - top0) * k;
    const yb = el => (el.getBoundingClientRect().bottom - top0) * k;
    // 끊어도 되는 자리: 표 각 줄의 아래, 표·안내문·아래 상자의 위/아래.
    const cuts = new Set([canvas.height]);
    page.querySelectorAll('.print-table tbody tr').forEach(tr => cuts.add(Math.round(yb(tr))));
    [...page.children].forEach(el => { cuts.add(Math.round(y(el))); cuts.add(Math.round(yb(el))); });
    const cutList = [...cuts].filter(c => c > 0 && c <= canvas.height).sort((a, b) => a - b);
    const table = page.querySelector('.print-table');
    const thead = table?.querySelector('thead');
    const headTop = thead ? Math.round(y(thead)) : 0, headBottom = thead ? Math.round(yb(thead)) : 0;
    const tableBottom = table ? Math.round(yb(table)) : 0;

    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    let start = 0, first = true;
    while (start < canvas.height - 2) {
      // 표 중간에서 시작하는 장이면 맨 위에 머리글을 다시 그린다.
      const repeatHead = !first && thead && start > headBottom && start < tableBottom;
      const headH = repeatHead ? headBottom - headTop : 0;
      const limit = start + pageH - headH;
      let end = canvas.height;
      if (limit < canvas.height) {
        end = cutList.filter(c => c > start + 20 && c <= limit).pop() || limit;   // 줄 경계가 없으면 그 자리에서 자른다
      }
      const slice = document.createElement('canvas');
      slice.width = canvas.width; slice.height = headH + (end - start);
      const ctx = slice.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, slice.width, slice.height);
      if (headH) ctx.drawImage(canvas, 0, headTop, canvas.width, headH, 0, 0, canvas.width, headH);
      ctx.drawImage(canvas, 0, start, canvas.width, end - start, 0, headH, canvas.width, end - start);
      if (!first) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', PROG_PDF_MM.margin, PROG_PDF_MM.margin, PROG_PDF_MM.width, slice.height / pxPerMm);
      start = end; first = false;
    }
    return pdf;
  } finally { frame.remove(); }
}
function programPdfFileName(prog) {
  return `투약프로그램_${String(prog.name || prog.farmName || '').replace(/[\\/:*?"<>|]/g, '_').trim() || '프로그램'}.pdf`;
}
async function downloadProgramPdf(id, btn) {
  const prog = load('programs').find(p => p.id === id);
  if (!prog) return;
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'PDF 만드는 중…'; }
  try {
    const pdf = await buildProgramPdf(prog);
    pdf.save(programPdfFileName(prog));
  } catch (e) {
    alert('PDF 저장 실패: ' + (e?.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

// 투약 프로그램 인쇄 서식(.print-page, 내용이 많으면 인쇄 때 두 장으로 나뉜다) — 인쇄와 카톡 발송(서식 이미지)이 같이 쓴다.
function buildProgramPrintHtml(prog) {
  const farm = load('farms').find(f => f.id === prog.farmId);
  const today = new Date().toLocaleDateString('ko-KR');

  // 품종이 지정된 프로그램만 목표 온·습도 열을 함께 인쇄한다(편집 화면과 같은 기준).
  const showEnv = programHasEnv(prog);

  // 약품투약이나 백신사항이 있는 날짜만 출력한다(빈 날짜는 생략).
  let tableRows = '';
  for (let i = 1; i <= prog.duration; i++) {
    const d = prog.days.find(x => x.day === i);
    const hasPlan = d && ((d.drugs && d.drugs.length) || d.vaccine);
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

    <div class="print-section-title">일령별 투약 계획 <span style="font-weight:400;font-size:8.5pt">(약품투약/백신사항이 있는 날짜만 표시)</span></div>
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
