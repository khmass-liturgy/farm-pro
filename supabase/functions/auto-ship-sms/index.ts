// ─── 출하 완료 자동 문자 (매일 09:00 KST, pg_cron이 호출) ─────────────────────
// 지정한 농장의 이번 회차 계군이 모두 출하일령(35일령)을 지나면, 다음날 아침에
// 지정한 거래처(대한가축약품)로 "출하 완료" 문자를 한 번 보낸다.
//
//   pg_cron(매일 UTC 00:00) → net.http_post → 이 함수 → sms-relay(고정 IP) → 알리고
//
// ── 판정 ──────────────────────────────────────────────────────────────────
// - batches(입추 관리)에서 그 농장의 입추일을 모은다. 가장 최근 입추일에서
//   CYCLE_GAP_DAYS일 안쪽에 들어온 계군을 "이번 회차"로 묶는다(충청농장은 11/16·11/18처럼
//   며칠 간격으로 나눠 입추한다). 오래전 계군이 '사육중'으로 남아 있어도 섞이지 않는다.
// - 회차의 마지막(가장 늦게 들어온) 계군이 출하일령+1일령(=출하 다음날)이 되면 보낸다.
//   함수가 하루 못 돌았을 때를 위해 그 뒤 MAX_LATE_DAYS일까지는 늦게라도 보내고,
//   그보다 오래된 회차(입추 기록을 늦게 입력한 경우 등)는 보내지 않는다.
// - 같은 회차는 auto_sms_log(key = 농장id:마지막 입추일)로 한 번만 보낸다. 발송이
//   실패하면 failed로 남겨 다음날 다시 시도한다.
//
// ── 인증 ──────────────────────────────────────────────────────────────────
// verify_jwt는 끄고 여기서 직접 확인한다: pg_cron은 x-cron-token 헤더(볼트에 있는
// auto_ship_sms_token, auto_sms_token_ok()로 대조)로, 사람이 시험할 때는 로그인 세션으로.
// 둘 다 없으면 401. 본문 {"dry": true}면 보내지 않고 판정 결과만 돌려준다.
//
// 필요한 시크릿: SMS_RELAY_URL, SMS_RELAY_SECRET(send-sms와 같은 값, 이미 등록됨).
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY는 자동 주입된다.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const RULES = [
  { farmName: '충청농장', recipientFarmName: '대한가축약품', shipAge: 35 },
];
const FROM = '01091508844'; // 병원 발신번호(js/farms.js DEFAULT_VET_PHONE)
const CYCLE_GAP_DAYS = 14;
const MAX_LATE_DAYS = 7;

const DAY = 86400000;
const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const dayNum = (s: string) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
// js/batches.js computeDayAge()와 같은 계산: 입추일 = 1일령.
const dayAge = (placement: string, today: string) => dayNum(today) - dayNum(placement) + 1;
const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST만 지원합니다.' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // ── 인증 ──
  let authed = false;
  const token = req.headers.get('x-cron-token');
  if (token) {
    const { data } = await admin.rpc('auto_sms_token_ok', { t: token });
    authed = data === true;
  } else if (req.headers.get('Authorization')) {
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization')! } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    authed = !!user;
  }
  if (!authed) return json({ error: '인증이 필요합니다.' }, 401);

  const body = await req.json().catch(() => ({}));
  const dry = body?.dry === true;
  const today = typeof body?.today === 'string' && dry ? body.today : kstToday(); // 날짜 바꿔 시험은 dry에서만
  const results: unknown[] = [];

  for (const rule of RULES) {
    const { data: farms } = await admin.from('farms').select('id,name,phone').in('name', [rule.farmName, rule.recipientFarmName]);
    const farm = farms?.find(f => f.name === rule.farmName);
    const recipient = farms?.find(f => f.name === rule.recipientFarmName);
    if (!farm) { results.push({ rule: rule.farmName, skip: '농장을 찾지 못함' }); continue; }
    const to = String(recipient?.phone || '').replace(/[^0-9]/g, '');
    if (!to) { results.push({ rule: rule.farmName, skip: `${rule.recipientFarmName} 연락처 없음` }); continue; }

    const { data: batches } = await admin.from('batches').select('placement_date').eq('farm_id', farm.id).not('placement_date', 'is', null);
    const dates = [...new Set((batches || []).map(b => String(b.placement_date)))]
      .filter(d => dayNum(d) <= dayNum(today)).sort();
    if (!dates.length) { results.push({ rule: rule.farmName, skip: '입추 기록 없음' }); continue; }
    const last = dates[dates.length - 1];
    const cycle = dates.filter(d => dayNum(last) - dayNum(d) <= CYCLE_GAP_DAYS);
    const lastAge = dayAge(last, today);
    const sendFrom = rule.shipAge + 1;
    const info = { rule: rule.farmName, today, cycle, lastAge, sendOnAge: sendFrom };
    if (lastAge < sendFrom) { results.push({ ...info, skip: `아직 출하 전 (${sendFrom}일령에 발송)` }); continue; }
    if (lastAge > sendFrom + MAX_LATE_DAYS) { results.push({ ...info, skip: '발송 기한이 지난 회차' }); continue; }

    const key = `${farm.id}:${last}`;
    const content = `[대한동물병원] ${farm.name} ${rule.shipAge}일령 출하 완료되었습니다.`;
    const { data: prev } = await admin.from('auto_sms_log').select('status').eq('key', key).maybeSingle();
    if (prev && prev.status !== 'failed') { results.push({ ...info, skip: `이미 처리됨 (${prev.status})` }); continue; }
    if (dry) { results.push({ ...info, wouldSend: { to, content } }); continue; }

    const row = { key, farm_id: farm.id, farm_name: farm.name, to_number: to, content, status: 'sending', updated_at: new Date().toISOString() };
    const claim = prev
      ? await admin.from('auto_sms_log').update(row).eq('key', key).eq('status', 'failed').select('key')
      : await admin.from('auto_sms_log').insert(row).select('key');
    if (claim.error || !claim.data?.length) { results.push({ ...info, skip: '다른 실행이 처리 중' }); continue; }

    let status = 'failed';
    let result: unknown;
    try {
      const relayRes = await fetch(Deno.env.get('SMS_RELAY_URL')!, {
        method: 'POST',
        headers: { Authorization: `Bearer ${Deno.env.get('SMS_RELAY_SECRET')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, content, targets: [{ to, name: rule.recipientFarmName }], refKey: `auto-ship:${key}` }),
      });
      result = await relayRes.json().catch(() => ({ http: relayRes.status }));
      if (relayRes.ok) status = 'sent';
    } catch (e) {
      result = { error: e instanceof Error ? e.message : String(e) };
    }
    await admin.from('auto_sms_log').update({ status, result, updated_at: new Date().toISOString() }).eq('key', key);
    results.push({ ...info, status, to, content, result });
  }
  return json({ ok: true, dry, results });
});
