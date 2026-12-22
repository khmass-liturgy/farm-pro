// ─── 카카오톡 카드 보기 페이지 중계 서버 (farm-pro 카톡 발송용, 공공기관망 우회) ──────────────
// farm-pro에서 카톡으로 보낸 카드를 누르면 보기 페이지(kakao-view.html — 카카오 서버에 올린 서식 이미지를 크게 보여줌,
// farm-map.html — 농장 주소로 카카오맵 검색)가 열린다. 이 페이지가 GitHub Pages(khmass-liturgy.github.io, 해외 IP)에
// 있어서, 외부·해외 IP를 막는 일부 공공기관망에서는 공무원이 카드를 눌러도 열리지 않는다. 그래서 국내 리전인 Oracle VM이
// 같은 주소 모양(/farm-pro/kakao-view.html …)으로 그 페이지를 대신 내주고, 페이지 안의 카카오 이미지가 막히면
// /kakao-img 로 대신 받아 보여준다. (farm-pro js/config.js의 KAKAO_VIEW_BASE에 이 VM 주소를 넣으면 카드 링크가 이리로 온다.)
//
// 문자 중계 서버(server.js, 포트 8080)와는 따로 도는 별도 프로그램이다(기본 포트 8081). 같은 VM의 Caddy가
// /farm-pro/* 와 /kakao-img 만 이 프로그램으로, 나머지는 그대로 문자 중계 서버로 넘긴다(README 「카카오톡 보기 페이지」).
// 그래서 이 파일을 올리고 고쳐도 문자 발송에는 영향이 없고, 비밀값(RELAY_SECRET·알리고 키)도 쓰지 않는다.
//
// 받는 사람은 farm-pro 계정이 없으므로 로그인 없이 열린다. 그래서 열린 프록시가 되지 않게:
//  · 페이지는 아래 고정된 파일 몇 개만, 정해진 GitHub Pages 주소에서만 받아 온다(경로를 요청에서 조립하지 않음).
//  · 이미지는 https://*.kakaocdn.net 의 이미지(image/*)만, 크기 상한을 두고, 리다이렉트로 다른 호스트로 가면 거부한다.
// 페이지는 10분간 메모리에 두고 다시 받는다(GitHub Pages가 잠깐 안 열려도 마지막으로 받은 것을 내준다) — 저장소의
// kakao-view.html을 고치면 이 서버를 따로 고치지 않아도 10분 안에 반영된다.
//
// 외부 npm 패키지 없이 Node 18 이상(내장 fetch)만으로 돈다.
// 운영 명령 (systemd로 등록했다면):
//   sudo systemctl status kakao-view   # 상태 확인
//   sudo systemctl restart kakao-view  # 코드 수정 후 재시작
//   sudo journalctl -u kakao-view -f   # 실시간 로그

const http = require('http');

const PORT = Number(process.env.PORT) || 8081;

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
  res.end(payload);
}

const PAGES_ORIGIN = 'https://khmass-liturgy.github.io';
const PAGES_ALLOWED = new Set([
  '/farm-pro/kakao-view.html',
  '/farm-pro/farm-map.html',
  '/farm-pro/img/favicon-32.png',
  '/farm-pro/img/favicon.ico',
  '/farm-pro/img/apple-touch-icon.png',
]);
const PAGES_TTL_MS = 10 * 60 * 1000;
const PAGES_MAX_BYTES = 1024 * 1024;
const pagesCache = new Map();   // pathname → { at, status, type, buf }

async function handlePage(res, pathname) {
  let hit = pagesCache.get(pathname);
  if (!hit || Date.now() - hit.at > PAGES_TTL_MS) {
    try {
      const upstream = await fetch(PAGES_ORIGIN + pathname, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      if (buf.length > PAGES_MAX_BYTES) throw new Error('응답이 너무 큽니다.');
      hit = { at: Date.now(), type: upstream.headers.get('content-type') || 'application/octet-stream', buf };
      pagesCache.set(pathname, hit);
    } catch (e) {
      console.error(`[page] ${pathname} 받기 실패: ${e instanceof Error ? e.message : String(e)}`);
      if (!hit) {
        res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:40px;text-align:center">' +
          '페이지를 잠시 불러오지 못했습니다. 잠시 뒤 다시 열어주세요.</p>');
      }
    }
  }
  res.writeHead(200, {
    'Content-Type': hit.type,
    'Content-Length': hit.buf.length,
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  return res.end(hit.buf);
}

const KAKAO_IMG_HOST = /(^|\.)kakaocdn\.net$/;
const KAKAO_IMG_MAX_BYTES = 15 * 1024 * 1024;

async function handleKakaoImg(req, res) {
  const target = new URL(req.url, 'http://localhost').searchParams.get('u') || '';
  let u;
  try { u = new URL(target); } catch { return sendJson(res, 400, { error: 'u가 올바르지 않습니다.' }); }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !KAKAO_IMG_HOST.test(u.hostname)) {
    return sendJson(res, 403, { error: '허용되지 않은 주소입니다.' });
  }
  try {
    const upstream = await fetch(u, { signal: AbortSignal.timeout(20_000) });
    if (!KAKAO_IMG_HOST.test(new URL(upstream.url).hostname)) {
      return sendJson(res, 502, { error: '다른 호스트로 리다이렉트되어 거부했습니다.' });
    }
    if (!upstream.ok) return sendJson(res, upstream.status === 404 ? 404 : 502, { error: `카카오 이미지 HTTP ${upstream.status}` });
    const type = upstream.headers.get('content-type') || '';
    if (!/^image\//i.test(type)) return sendJson(res, 502, { error: '이미지가 아닙니다.' });
    const declared = Number(upstream.headers.get('content-length') || 0);
    if (declared > KAKAO_IMG_MAX_BYTES) return sendJson(res, 502, { error: '이미지가 너무 큽니다.' });
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > KAKAO_IMG_MAX_BYTES) return sendJson(res, 502, { error: '이미지가 너무 큽니다.' });
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(buf);
  } catch (e) {
    return sendJson(res, 502, { error: `카카오 이미지 요청 실패: ${e instanceof Error ? e.message : String(e)}` });
  }
}

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'GET만 지원합니다.' });
  try {
    if (PAGES_ALLOWED.has(path)) return await handlePage(res, path);
    if (path === '/kakao-img') return await handleKakaoImg(req, res);
    return sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    return sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`kakao-view listening on 127.0.0.1:${PORT}`));
