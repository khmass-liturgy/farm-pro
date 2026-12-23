// ─── 문자 발송 (알리고 SMS API, Supabase Edge Function 경유) ────────────────
// 알리고 인증키는 이 파일 어디에도 없다. 여기서는 수신자(등록된 농장) 선택 UI와
// 바이트수 표시만 담당하고, 실제 발송은 sb.functions.invoke('send-sms', ...)로
// Edge Function(supabase/functions/send-sms)에 위임한다 — 인증키는 그 함수의
// 서버 쪽 환경변수에만 있고 브라우저로는 절대 내려오지 않는다.
//
// 내용은 직접입력이 기본이지만, 투약 프로그램을 골라 "내용 채우기"를 누르면 그
// 프로그램의 일자별 약품·백신 일정을 문자 내용에 채워 넣는다(그 뒤에도 자유롭게
// 고쳐서 보낼 수 있다). dayDrugLabel/dayVaccineLabel/programDayDateShort는
// js/programs.js에 있다 — sms.js가 그보다 먼저 로드되지만, 함수 본문 안에서
// 참조하는 것뿐이라 실제 호출(사용자가 버튼을 누르는 시점)엔 이미 다 로드돼 있다.
// 처방전/보고서 내용도 필요해지면 같은 방식으로 추가하면 된다.
//
// 수신자는 두 가지를 섞어서 쓸 수 있다: 등록된 농장 선택 + 번호 직접 입력.
// 아직 농장으로 등록하지 않은 곳(신규 상담처 등)에도 보내야 하는 경우가 있어서다.

const SMS_BYTE_LIMIT_SMS = 90;   // 표준 단문(SMS) 바이트 한도
const SMS_BYTE_LIMIT_LMS = 2000; // 장문(LMS) 바이트 한도(알리고 기준)
const SMS_MAX_TARGETS = 50;      // 1회 발송 상한 — Edge Function/sms-relay의 MAX_TARGETS와 같은 값이어야 한다

let smsSelectedFarmIds = new Set();

// "01012345678, 010-9876-5432" 처럼 자유롭게 적은 걸 숫자만 남긴 번호 배열로 바꾼다.
// 구분자로 쉼표·세미콜론·공백·줄바꿈을 모두 허용한다 — 엑셀이나 메모에서 그대로
// 붙여넣는 경우가 많아 형식을 강제하면 오히려 쓰기 불편해지기 때문이다.
function parseSmsManualNumbers() {
  const raw = document.getElementById('sms-manual-numbers')?.value || '';
  return raw.split(/[,;\s]+/).map(s => s.replace(/[^0-9]/g, '')).filter(Boolean);
}

// 국내 번호는 지역번호 포함 9~11자리다. 이 범위를 벗어나면 오타로 보고 발송 전에 막는다.
function invalidSmsNumbers(numbers) {
  return numbers.filter(n => n.length < 9 || n.length > 11);
}

// EUC-KR 근사 바이트 계산: ASCII 1바이트, 그 외(한글 등)는 2바이트로 어림한다.
// supabase/functions/send-sms/index.ts의 byteLength()와 반드시 같은 방식이어야
// 한다 — 여기서 "SMS"로 보여준 걸 서버(알리고)가 "LMS"로 판정하면 요금/글자수가 어긋난다.
function smsByteLength(text) {
  let bytes = 0;
  for (const ch of text) bytes += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  return bytes;
}

function openSmsModal() {
  smsSelectedFarmIds = new Set();
  document.getElementById('sms-farm-search').value = '';
  document.getElementById('sms-manual-numbers').value = '';
  document.getElementById('sms-from').value = DEFAULT_VET_PHONE;
  document.getElementById('sms-content').value = '';
  renderSmsFarmList();
  populateSmsProgramSelect();
  updateSmsByteCount();
  renderSmsAutoLog();
  openModal('modal-sms');
}

// ─── 자동 발송 내역 (출하 완료 문자, supabase/functions/auto-ship-sms) ──────────
// 아래 규칙은 그 함수의 RULES·판정과 같아야 한다(여기서는 "다음 발송 예정일"을 보여주는 데만 쓴다).
const SMS_AUTO_RULES = [
  { farmName: '충청농장', recipientFarmName: '대한가축약품', shipAge: 35 },
];
const SMS_AUTO_CYCLE_GAP_DAYS = 14;
const smsAutoEsc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SMS_AUTO_STATUS = { sent: '발송 완료', failed: '실패 · 다음날 재시도', sending: '발송 중' };

function smsAutoAddDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 규칙마다 "이번 회차 마지막 입추일 → 출하 다음날 09시 발송 예정"을 한 줄로 만든다.
function smsAutoRuleLine(rule, sentKeys) {
  const farm = load('farms').find(f => f.name === rule.farmName);
  const head = `<strong>${smsAutoEsc(rule.farmName)}</strong> → ${smsAutoEsc(rule.recipientFarmName)}`;
  if (!farm) return `${head} · 농장 목록에 '${smsAutoEsc(rule.farmName)}'이 없어 보내지 않습니다.`;
  const recipient = load('farms').find(f => f.name === rule.recipientFarmName);
  const noPhone = recipient?.phone ? '' : ` · <span style="color:var(--red)">${smsAutoEsc(rule.recipientFarmName)} 연락처가 없어 보내지 못합니다(농장 등록/관리에서 입력)</span>`;
  const dates = [...new Set(load('batches').filter(b => b.farmId === farm.id && b.placementDate).map(b => b.placementDate))].sort();
  if (!dates.length) return `${head} · 입추 기록이 없습니다(입추 관리에 등록하면 출하 다음날 자동 발송).${noPhone}`;
  const last = dates[dates.length - 1];
  const cycle = dates.filter(d => (new Date(last) - new Date(d)) / 86400000 <= SMS_AUTO_CYCLE_GAP_DAYS);
  const sendDate = smsAutoAddDays(last, rule.shipAge); // 입추일=1일령 → +35일 = 36일령(출하 다음날)
  const cycleText = `이번 회차 입추 ${cycle.map(d => d.slice(5).replace('-', '/')).join('·')}`;
  if (sentKeys.has(`${farm.id}:${last}`)) return `${head} · ${cycleText} · 이번 회차는 발송했습니다.${noPhone}`;
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const when = sendDate >= todayStr ? `${sendDate.slice(5).replace('-', '/')} 오전 9시 발송 예정` : '발송 시기가 지났습니다(다음 입추부터 다시 보냄)';
  return `${head} · ${cycleText} · ${when}${noPhone}`;
}

async function renderSmsAutoLog() {
  const box = document.getElementById('sms-auto-log');
  if (!box) return;
  let rows = [];
  let loadError = '';
  try {
    const { data, error } = await sb.from('auto_sms_log').select('key,farm_name,to_number,content,status,created_at,updated_at').order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    rows = data || [];
  } catch (e) {
    loadError = e.message || String(e);
  }
  const sentKeys = new Set(rows.filter(r => r.status !== 'failed').map(r => r.key));
  const ruleHtml = SMS_AUTO_RULES.map(r => `<div>${smsAutoRuleLine(r, sentKeys)}</div>`).join('');
  const fmt = t => {
    const d = new Date(t);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const listHtml = loadError
    ? `<div class="text-muted" style="color:var(--red)">내역을 불러오지 못했습니다: ${smsAutoEsc(loadError)}</div>`
    : rows.length
      ? rows.map(r => `<div class="sms-auto-row">
          <span class="when">${fmt(r.updated_at || r.created_at)}</span>
          <span class="sms-auto-badge ${smsAutoEsc(r.status)}">${SMS_AUTO_STATUS[r.status] || smsAutoEsc(r.status)}</span>
          <span class="msg">${smsAutoEsc(r.content || '')} <span class="text-muted">→ ${smsAutoEsc(r.to_number || '')}</span></span>
        </div>`).join('')
      : '<div class="sms-auto-row text-muted">아직 자동으로 보낸 문자가 없습니다. 위 예정일에 처음 발송되면 여기에 나타납니다.</div>';
  box.innerHTML = `<div class="sms-auto-rule">${ruleHtml}</div>${listHtml}`;
}

// 최근 등록한 프로그램이 위로 오게 정렬한다(방금 만든 프로그램을 보내는 경우가 많다).
function populateSmsProgramSelect() {
  const sel = document.getElementById('sms-program-select');
  if (!sel) return;
  const programs = load('programs').slice()
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  sel.innerHTML = '<option value="">프로그램 선택...</option>' + programs.map(p =>
    `<option value="${p.id}">${p.farmName || '농장 미지정'} - ${p.name}</option>`).join('');
}

// 프로그램의 일자별 계획 중 약품·백신(·콕시듐 원충검사)이 실제로 있는 날만 골라 문자로 보낼 수 있는
// 텍스트로 줄인다. 입추일이 있으면 "N일령(월/일)"로, 없으면 "N일령"만 적는다.
function buildProgramSmsText(p) {
  const lines = [`[투약 프로그램 안내] ${p.farmName || ''} - ${p.name}`];
  (p.days || []).slice().sort((a, b) => a.day - b.day).forEach(d => {
    const drug = dayDrugLabel(d);
    const vaccine = dayVaccineLabel(d);
    const test = dayTestLabel(d); // 콕시듐 원충검사(비고에 적힘) — 농가가 시료를 보내야 하는 날이라 문자에도 넣는다
    if (!drug && !vaccine && !test) return;
    const dateLabel = p.placementDate ? `(${programDayDateShort(p.placementDate, d.day)})` : '';
    const parts = [drug, vaccine && `백신 ${vaccine}`, test].filter(Boolean).join(' / ');
    lines.push(`${d.day}일령${dateLabel}: ${parts}`);
  });
  if (lines.length === 1) lines.push('등록된 투약·백신 일정이 없습니다.');
  return lines.join('\n');
}

// "내용 채우기" 버튼. 내용을 채우는 김에 그 프로그램의 농장도 수신자로 함께 체크해준다
// (프로그램을 보낼 때는 대개 그 농장에 보내는 것이므로) — 이미 체크돼 있으면 그대로 둔다.
function fillSmsFromProgram() {
  const sel = document.getElementById('sms-program-select');
  const prog = load('programs').find(p => p.id === sel.value);
  if (!prog) { alert('불러올 투약 프로그램을 선택해주세요.'); return; }
  document.getElementById('sms-content').value = buildProgramSmsText(prog);
  updateSmsByteCount();
  if (prog.farmId && !smsSelectedFarmIds.has(prog.farmId)) {
    smsSelectedFarmIds.add(prog.farmId);
    renderSmsFarmList();
  }
}

function renderSmsFarmList() {
  const q = document.getElementById('sms-farm-search').value || '';
  const farms = farmsByOwner().filter(f =>
    searchMatchAny([f.name, f.owner], q));
  const list = document.getElementById('sms-farm-list');
  if (!farms.length) { list.innerHTML = '<div class="text-muted" style="padding:8px">검색 결과가 없습니다.</div>'; return; }
  list.innerHTML = farms.map(f => {
    const checked = smsSelectedFarmIds.has(f.id) ? 'checked' : '';
    const noPhone = !f.phone;
    return `<label style="display:flex;align-items:center;gap:8px;padding:6px 4px;${noPhone ? 'opacity:0.5' : ''}">
      <input type="checkbox" style="width:auto;flex:none" ${checked} ${noPhone ? 'disabled' : ''} onchange="toggleSmsFarm('${f.id}', this.checked)">
      <span style="flex:1">${f.name} <span class="text-muted">(${f.owner})</span></span>
      <span class="text-muted" style="font-size:11px">${f.phone || '연락처 없음'}</span>
    </label>`;
  }).join('');
  updateSmsRecipientSummary();
}

function toggleSmsFarm(farmId, checked) {
  if (checked) smsSelectedFarmIds.add(farmId); else smsSelectedFarmIds.delete(farmId);
  updateSmsRecipientSummary();
}

function updateSmsRecipientSummary() {
  const manual = parseSmsManualNumbers();
  const total = smsSelectedFarmIds.size + manual.length;
  const el = document.getElementById('sms-recipient-summary');
  if (!total) { el.textContent = '선택된 수신자 없음'; el.style.color = ''; return; }

  const parts = [];
  if (smsSelectedFarmIds.size) parts.push(`농장 ${smsSelectedFarmIds.size}곳`);
  if (manual.length) parts.push(`직접입력 ${manual.length}개`);
  // 중복은 발송 시점에 합쳐지므로 여기 숫자는 "고르신 개수"이고, 실제 발송 건수는 이보다 적을 수 있다.
  let text = `선택된 수신자 ${total}명 (${parts.join(' + ')})`;

  const bad = invalidSmsNumbers(manual);
  if (bad.length) text += ` — 번호 형식 오류: ${bad.join(', ')}`;
  else if (total > SMS_MAX_TARGETS) text += ` — 1회 최대 ${SMS_MAX_TARGETS}명까지만 보낼 수 있습니다`;

  el.textContent = text;
  el.style.color = (bad.length || total > SMS_MAX_TARGETS) ? 'var(--red)' : '';
}

function updateSmsByteCount() {
  const bytes = smsByteLength(document.getElementById('sms-content').value);
  const type = bytes > SMS_BYTE_LIMIT_SMS ? 'LMS' : 'SMS';
  const limit = type === 'SMS' ? SMS_BYTE_LIMIT_SMS : SMS_BYTE_LIMIT_LMS;
  const el = document.getElementById('sms-byte-count');
  el.textContent = `${bytes} byte (${type} 예상, 최대 ${limit}byte)` + (bytes > limit ? ' — 한도 초과!' : '');
  el.style.color = bytes > limit ? 'var(--red)' : '';
}

// sb.functions.invoke()가 실패하면 error.message는 그냥 "Edge Function returned a
// non-2xx status code"로 뭉뚱그려진다. 실제로 무엇이 잘못됐는지(뿌리오 토큰 발급
// 실패, 발신번호 미등록 등)는 error.context(원본 Response)의 JSON 본문에 들어
// 있으므로, 그걸 직접 읽어야 send-sms/index.ts가 보낸 진짜 메시지를 보여줄 수 있다.
async function extractFunctionErrorMessage(error) {
  try {
    const body = await error.context?.clone().json();
    if (body?.error) return body.error;
  } catch (e) { /* 본문이 JSON이 아니거나 이미 읽혔으면 원래 메시지로 대체 */ }
  return error.message || String(error);
}

async function sendSms() {
  const farms = load('farms').filter(f => smsSelectedFarmIds.has(f.id));
  const manualNumbers = parseSmsManualNumbers();
  if (!farms.length && !manualNumbers.length) {
    alert('받는 사람을 선택하거나 번호를 직접 입력해주세요.');
    return;
  }
  const badNumbers = invalidSmsNumbers(manualNumbers);
  if (badNumbers.length) {
    alert('직접 입력한 번호 중 형식이 올바르지 않은 것이 있습니다:\n' + badNumbers.join(', '));
    return;
  }
  const content = document.getElementById('sms-content').value.trim();
  if (!content) { alert('내용을 입력해주세요.'); return; }
  if (smsByteLength(content) > SMS_BYTE_LIMIT_LMS) {
    alert(`내용이 너무 깁니다 (${smsByteLength(content)}byte, 최대 ${SMS_BYTE_LIMIT_LMS}byte).`);
    return;
  }
  const from = document.getElementById('sms-from').value.replace(/[^0-9]/g, '');
  if (!from) { alert('발신번호를 입력해주세요.'); return; }
  const withoutPhone = farms.filter(f => !f.phone);
  if (withoutPhone.length) {
    alert('연락처가 없는 농장이 있습니다: ' + withoutPhone.map(f => f.name).join(', '));
    return;
  }

  // 농장 연락처와 직접 입력한 번호가 겹치면 같은 사람이 문자를 두 번 받게 되므로 하나로 합친다.
  const targets = [];
  const seen = new Set();
  for (const f of farms) {
    const to = f.phone.replace(/[^0-9]/g, '');
    if (seen.has(to)) continue;
    seen.add(to);
    targets.push({ to, name: f.owner || '' });
  }
  for (const to of manualNumbers) {
    if (seen.has(to)) continue;
    seen.add(to);
    targets.push({ to });
  }

  // 서버(Edge Function/sms-relay)도 같은 상한을 검사하지만, 여기서 먼저 막아야
  // 사용자가 "발송 중..."을 거쳐 오류를 받는 대신 즉시 알 수 있다.
  if (targets.length > SMS_MAX_TARGETS) {
    alert(`한 번에 최대 ${SMS_MAX_TARGETS}명까지 보낼 수 있습니다. (현재 ${targets.length}명)`);
    return;
  }

  const btn = document.getElementById('sms-send-btn');
  btn.disabled = true;
  btn.textContent = '발송 중...';
  try {
    const { data, error } = await sb.functions.invoke('send-sms', { body: { from, content, targets } });
    if (error) throw new Error(await extractFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    alert(`문자 발송 완료 (${targets.length}명, ${data.messageType})`);
    closeModal('modal-sms');
  } catch (e) {
    alert('문자 발송 실패: ' + (e.message || e));
  } finally {
    btn.disabled = false;
    btn.textContent = '발송';
  }
}
