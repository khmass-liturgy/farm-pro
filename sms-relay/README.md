# sms-relay — 알리고 고정 IP 중계 서버

## 이게 왜 필요한가

알리고는 관리자 페이지(발송 서버 IP 등록)에 미리 등록해둔 IP에서 온 요청만
허용합니다. 등록 안 된 IP로 호출하면 `인증오류입니다.-IP` 오류가 납니다.
Supabase Edge Function은 서버리스라 나가는 IP가 매번 달라질 수 있어, 알리고를
직접 호출할 수 없습니다.

그래서 고정 IP를 가진 이 작은 서버(`server.js`)를 알리고 앞에 하나 세우고,
알리고에는 **이 서버의 IP 하나만** 등록해둡니다.

```
브라우저 → Supabase Edge Function(로그인 확인) → 이 서버(고정 IP) → 알리고
```

알리고 인증키(`ALIGO_API_KEY`/`ALIGO_USER_ID`)는 이 서버의 환경변수에만
있고, Edge Function은 이 서버를 부르는 `SMS_RELAY_URL` / `SMS_RELAY_SECRET`
두 값만 압니다.

## 준비물

- Oracle Cloud 계정 (Always Free 티어로 충분, 카드 등록은 필요하지만 이 용도로는
  과금되지 않습니다)
- `server.js`를 올릴 서버 하나 (Ubuntu 기준으로 아래 설명)

## 1. VM 생성

Oracle Cloud 콘솔 → Compute → Instances → **Create instance**

- Image: **Ubuntu 22.04** (Always Free eligible로 표시된 것)
- Shape: Always Free eligible shape 아무거나 (E2.1.Micro 또는 Ampere A1)
- 나머지는 기본값으로 생성하고, **공인 IP 주소를 메모**해둡니다.

## 2. 방화벽 열기 (80, 443)

**두 군데 다 열어야 합니다** — Oracle 콘솔에서 하나, VM 안에서 하나. 하나만
열면 계속 접속이 안 됩니다.

**(1) Oracle 콘솔**: VM 상세 → Subnet → Security List (또는 VM에 연결된
Network Security Group) → Ingress Rules 추가:
- Source `0.0.0.0/0`, TCP, 대상 포트 `80`
- Source `0.0.0.0/0`, TCP, 대상 포트 `443`

규칙을 추가한 뒤 **기존 SSH(22) 규칙이 그대로 남아 있는지 반드시 확인하세요.**
편집 과정에서 22번 규칙이 사라지면 그 VCN에 속한 모든 인스턴스에 SSH가
안 됩니다(인스턴스는 Running인데 접속만 타임아웃 나서 원인을 찾기 어렵습니다).

**(2) VM 안 (SSH 접속 후)** — Oracle의 Ubuntu 이미지는 iptables가 기본으로
80/443을 막아둡니다.

**주의: 삽입 위치가 중요합니다.** INPUT 체인에는 "나머지 전부 거부"하는 REJECT
규칙이 들어 있는데, ACCEPT 규칙을 그 **뒤에** 넣으면 아예 평가되지 않아 포트가
계속 막힌 것처럼 보입니다(겉보기엔 규칙이 있는데 접속은 타임아웃). 그래서 위치를
고정된 숫자로 찍지 말고, REJECT 규칙의 실제 줄 번호를 먼저 확인해 그 앞에 넣습니다:

```bash
sudo iptables -L INPUT -n --line-numbers   # REJECT 규칙이 몇 번인지 확인 (보통 5)
REJECT_LINE=$(sudo iptables -L INPUT -n --line-numbers | awk '$2=="REJECT"{print $1; exit}')
sudo iptables -I INPUT $REJECT_LINE -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT $REJECT_LINE -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
sudo iptables -L INPUT -n --line-numbers   # 80/443이 REJECT보다 위에 있는지 재확인
```

## 3. Node.js 설치

Ubuntu 22.04의 apt 기본 버전은 오래됐으므로 NodeSource로 최신 LTS를 받습니다
(내장 `fetch`를 쓰므로 Node 18 이상이 필요합니다):

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node --version   # v20.x 확인
```

## 4. Caddy 설치 (자동 HTTPS)

도메인이 없어도 [nip.io](https://nip.io) 무료 매직 DNS로 인증서를 받을 수
있습니다. VM의 공인 IP가 `140.238.55.10`이라면 호스트명은
`140-238-55-10.nip.io` 처럼 IP를 대시(`-`)로 이어붙인 형태입니다.

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
```

`/etc/caddy/Caddyfile`을 열어(`sudo nano /etc/caddy/Caddyfile`) 전체 내용을
아래로 바꿉니다 (자기 IP로 바꿔서):

```
140-238-55-10.nip.io {
    reverse_proxy localhost:8080
}
```

```bash
sudo systemctl restart caddy
```

## 5. server.js 올리기

이 폴더의 `server.js`를 VM의 `/opt/sms-relay/server.js`로 복사합니다 (scp,
또는 `sudo nano /opt/sms-relay/server.js`로 붙여넣기 — 외부 npm 패키지가
없는 파일이라 그대로 붙여넣어도 됩니다).

```bash
sudo mkdir -p /opt/sms-relay
# server.js 내용을 /opt/sms-relay/server.js 에 붙여넣기
```

## 6. 환경변수 파일

알리고 관리자 페이지 → **API 연동 관리**에서 확인한 실제 값으로 채웁니다.
`RELAY_SECRET`은 아무 문자열이나 직접 만든 긴 무작위 값이면 됩니다(예:
`openssl rand -hex 32`로 생성).

```bash
sudo tee /etc/sms-relay.env > /dev/null <<'EOF'
ALIGO_API_KEY=실제_알리고_API_Key
ALIGO_USER_ID=실제_알리고_로그인_아이디
ALIGO_SENDER=발신번호(숫자만, 예:01091508844)
RELAY_SECRET=여기에_긴_무작위_문자열
PORT=8080
EOF
sudo chmod 600 /etc/sms-relay.env
```

## 7. systemd 서비스 등록 (재부팅해도 자동 실행)

```bash
sudo tee /etc/systemd/system/sms-relay.service > /dev/null <<'EOF'
[Unit]
Description=SMS relay for Aligo (fixed-IP proxy)
After=network.target

[Service]
EnvironmentFile=/etc/sms-relay.env
ExecStart=/usr/bin/node /opt/sms-relay/server.js
Restart=always
User=nobody

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now sms-relay
sudo systemctl status sms-relay   # active (running) 확인
```

## 8. 동작 확인

VM 안에서:
```bash
curl http://localhost:8080/health   # {"ok":true}
```

밖에서 (본인 PC에서):
```bash
curl https://140-238-55-10.nip.io/health
```
(IP는 실제 값으로 바꾸세요) — 여기서도 `{"ok":true}`가 나오면 Caddy까지
정상입니다.

## 9. 알리고에 이 서버의 IP 등록

알리고 관리자 페이지 → **API 연동 관리** → "발송 서버 IP"에서, 지금까지
등록했던 PC IP 등이 있다면 삭제하고 **이 VM의 공인 IP**를 새로 추가합니다.

## 10. Supabase 시크릿 갱신

Supabase 대시보드 → Edge Functions → Secrets에서:
- `SMS_RELAY_URL` = `https://140-238-55-10.nip.io/send-sms` (실제 IP로)
- `SMS_RELAY_SECRET` = 6번에서 `/etc/sms-relay.env`에 넣은 `RELAY_SECRET`과
  **정확히 같은 값**
- 기존에 있던 `ALIGO_API_KEY`, `ALIGO_USER_ID`는 삭제(이제 이 함수가 아니라
  sms-relay 서버 쪽에만 있으면 됨)

그리고 Edge Functions → `send-sms` → Code 탭에서 `supabase/functions/send-sms/index.ts`의
최신 코드(중계 서버로 전달하는 버전)를 붙여넣고 다시 배포합니다.

## 11. 최종 테스트

farm-pro 앱에서 Ctrl+F5 → **💬 문자 발송** → 본인 번호로 테스트 발송.

## 추가 경로: `GET /fetch-mafra` (pb 저장소용)

pb(polcon.cc) 저장소의 GitHub Actions가 농식품부 「배합사료 생산실적」을 매일
수집하는데, 농식품부(mafra.go.kr)는 해외 IP 접속을 막아 GitHub(미국)에서 직접
받을 수 없다. 그래서 국내 리전인 이 서버가 대신 받아 그대로 돌려준다.

- 인증: 문자 발송과 같은 `Authorization: Bearer <RELAY_SECRET>`
- 허용 주소: `https://www.mafra.go.kr/bbs/home/789/`(배합사료), `bbs/FMD-AI2/851/`(고병원성 AI 발생·검출 현황, pb의 AI 발생지도용),
  `bbs/home/792/`(본 보도자료 — 26/27 시즌부터 AI 발생 보도자료가 여기 올라옴)·`bbs/FMD-AI2/393/`(가축전염병 보도자료, 25/26 시즌까지)
  — 둘 다 pb의 AI 「보도 기준」 빠른 집계용 — 의 목록(`artclList.do`)·글
  (`{id}/artclView.do`)·첨부(`{id}/download.do`)만. 다른 호스트·경로·http·리다이렉트로
  다른 호스트로 넘어가는 경우는 모두 거부(403/502)해서 열린 프록시가 되지 않는다.
- 사용 예: `GET /fetch-mafra?url=https%3A%2F%2Fwww.mafra.go.kr%2Fbbs%2Fhome%2F789%2FartclList.do`
- **코드 반영**: 서버의 `/opt/sms-relay/server.js`를 이 저장소 최신으로 바꾸고 `sudo systemctl restart sms-relay`.
  허용 목록 한 줄만 바꿀 때는 VM에서:
  ```bash
  sudo cp /opt/sms-relay/server.js /opt/sms-relay/server.js.bak
  sudo sed -i 's#(home\\/789|FMD-AI2\\/851|FMD-AI2\\/393)#(home\\/789|home\\/792|FMD-AI2\\/851|FMD-AI2\\/393)#' /opt/sms-relay/server.js
  grep -n "MAFRA_ALLOWED_PATH =" /opt/sms-relay/server.js        # home\/792 와 FMD-AI2\/393 이 들어갔는지 확인
  node --check /opt/sms-relay/server.js && sudo systemctl restart sms-relay
  ```
- 확인(VM 안에서, 200이면 성공·403이면 허용 목록 미반영):
  ```bash
  SECRET=$(sudo grep '^RELAY_SECRET=' /etc/sms-relay.env | cut -d= -f2-)
  curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $SECRET" \
    "http://localhost:8080/fetch-mafra?url=https%3A%2F%2Fwww.mafra.go.kr%2Fbbs%2Fhome%2F792%2FartclList.do"
  ```
- 문자 발송(`POST /send-sms`)과는 독립적이라, 이 경로가 실패해도 문자 발송에는 영향이 없다.

## 추가 경로: `GET /fetch-customs` (pb 저장소용)

pb 저장소의 「계란·닭고기 수입 통계 수집」이 관세청 「품목별 국가별 수출입실적」
(공공데이터포털 `apis.data.go.kr`)을 받는데, GitHub(미국)에서는 응답이 없다. 이 서버가 대신 받아 돌려준다.

- 인증: `Authorization: Bearer <RELAY_SECRET>` (문자 발송과 같음)
- 허용 주소: `https://apis.data.go.kr/1220000/Itemtrade/getItemtradeList`와 `…/nitemtrade/getNitemtradeList`(품목별 국가별) 두 경로뿐. 다른 호스트·경로·리다이렉트는 거부.
- 사용 예: `GET /fetch-customs?url=<위 주소 + ?serviceKey=…&strtYymm=…&endYymm=…&hsSgn=0207 를 URL 인코딩>`
- **코드 반영**: 서버의 `/opt/sms-relay/server.js`를 이 저장소 최신으로 바꾸고 `sudo systemctl restart sms-relay`
- 문자 발송과는 독립적이라 이 경로가 실패해도 문자 발송에는 영향이 없다.

## 추가 경로: `GET /fetch-krei` (pb 저장소용)

pb의 「육용종계 사육현황」 수집(`scripts/fetch_broiler_breeder.py`)이 KREI 농업관측센터(aglook.krei.re.kr)의
「축산관측 육계」 월보 PDF를 받는다. GitHub(미국)에서 직접 받히면 이 경로는 쓰이지 않고, 직접 접속이 막혔을 때만 우회한다.

- 인증: `Authorization: Bearer <RELAY_SECRET>` (문자 발송과 같음)
- 허용 주소: `https://aglook.krei.re.kr/main/uObserveMonth/OVR0000000014`(육계 월보 목록)와 그 첨부
  `…/OVR0000000014/download/{id}/ORGTEXT_FILE`(PDF)뿐. 다른 호스트·경로·리다이렉트는 거부(403/502).
- 사용 예: `GET /fetch-krei?url=https%3A%2F%2Faglook.krei.re.kr%2Fmain%2FuObserveMonth%2FOVR0000000014`
- **코드 반영**: 서버의 `/opt/sms-relay/server.js`를 이 저장소 최신으로 바꾸고 `sudo systemctl restart sms-relay`
- 문자 발송과는 독립적이라 이 경로가 실패해도 문자 발송에는 영향이 없다.

## 따로 도는 서버: 카카오톡 보기 페이지 (공공기관망 우회, farm-pro 카톡 발송용)

farm-pro에서 카톡으로 보낸 카드를 누르면 `kakao-view.html`(서식·안내문 이미지 크게 보기)이나
`farm-map.html`(농장 주소로 카카오맵 검색)이 열린다. 이 페이지가 GitHub Pages(해외 IP)에 있어서, 외부·해외 IP를
막는 일부 공공기관망에서는 공무원이 카드를 눌러도 열리지 않는다. 같은 VM에서 `kakao-view-server.js`가 그 페이지를
국내 IP로 대신 내준다.

```
카드 누름 → https://<VM>/farm-pro/kakao-view.html?img=…  ┐
          → https://<VM>/kakao-img?u=…(이미지가 막힐 때)  ┴ Caddy → kakao-view-server.js (포트 8081)
그 밖의 주소(/send-sms, /health, /fetch-…)               → Caddy → server.js (문자 중계, 포트 8080, 그대로)
```

- **문자 중계 서버(`server.js`)는 건드리지 않는다.** 별도 프로그램·별도 서비스(`kakao-view`)라서 이쪽을 올리거나
  고치거나 멈춰도 문자 발송에는 영향이 없다. 비밀값(RELAY_SECRET·알리고 키)도 쓰지 않는다.
- **로그인 없이 열린다**(받는 사람은 farm-pro 계정이 없다). 대신 열린 프록시가 되지 않게 페이지는 고정된 파일 다섯 개
  (`/farm-pro/kakao-view.html`, `/farm-pro/farm-map.html`, 아이콘 3개)만, 이미지는 `https://*.kakaocdn.net`의
  이미지(`image/*`, 15MB 이하)만 허용하고 다른 호스트로 리다이렉트되면 거부한다. 127.0.0.1에서만 받으므로 Caddy를 거쳐야만 열린다.
- 저장소의 `kakao-view.html`을 고치면 이 서버는 다시 고칠 필요 없이 10분 안에 새 페이지를 내준다.

**켜는 순서** (순서가 바뀌면 카드 링크가 열리지 않는다. IP `140-238-55-10`은 실제 값으로):

1. 파일 올리기:
   ```bash
   sudo curl -fsSL -o /opt/sms-relay/kakao-view-server.js https://raw.githubusercontent.com/khmass-liturgy/farm-pro/main/sms-relay/kakao-view-server.js
   node --check /opt/sms-relay/kakao-view-server.js && echo OK
   ```
   (받아지지 않으면 `sudo nano /opt/sms-relay/kakao-view-server.js`로 저장소 파일 내용을 붙여넣는다.)
2. 서비스 등록:
   ```bash
   sudo tee /etc/systemd/system/kakao-view.service > /dev/null <<'EOF'
   [Unit]
   Description=farm-pro Kakao view page relay
   After=network.target

   [Service]
   ExecStart=/usr/bin/node /opt/sms-relay/kakao-view-server.js
   Restart=always
   User=nobody

   [Install]
   WantedBy=multi-user.target
   EOF
   sudo systemctl daemon-reload
   sudo systemctl enable --now kakao-view
   curl -s http://localhost:8081/farm-pro/kakao-view.html | head -3   # <!doctype html> … 이 나오면 정상
   ```
3. Caddy가 두 주소만 이 서버로 넘기게(먼저 `cat /etc/caddy/Caddyfile`로 지금 내용이 아래 "전"과 같은 모양인지 본다.
   다르면 고치지 말고 그 내용을 farm-pro 작업 세션에 보여준다):
   ```bash
   sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak
   sudo nano /etc/caddy/Caddyfile
   ```
   전:
   ```
   140-238-55-10.nip.io {
       reverse_proxy localhost:8080
   }
   ```
   후:
   ```
   140-238-55-10.nip.io {
       handle /farm-pro/* {
           reverse_proxy localhost:8081
       }
       handle /kakao-img {
           reverse_proxy localhost:8081
       }
       handle {
           reverse_proxy localhost:8080
       }
   }
   ```
   ```bash
   sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
   ```
   `Valid configuration`이 안 나오면 reload하지 말고 `sudo cp /etc/caddy/Caddyfile.bak /etc/caddy/Caddyfile`로 되돌린다.
4. 확인 (본인 PC 브라우저에서):
   - `https://140-238-55-10.nip.io/farm-pro/kakao-view.html` → "이미지 주소가 올바르지 않습니다."가 보이면 정상(이미지 없이 열었기 때문)
   - `https://140-238-55-10.nip.io/health` → `{"ok":true}` (문자 중계 서버가 그대로인지)
5. 카카오 개발자 콘솔(developers.kakao.com) → **대한동물병원** 앱(JavaScript 키가 `671da3fb…`인 앱) →
   **[앱] → [제품 링크 관리] → 웹 도메인**에 `https://140-238-55-10.nip.io` 를 **추가**한다. 기존
   `https://khmass-liturgy.github.io`는 지우지 말고 맨 위(기본 웹 도메인)에 둔다. 등록 안 된 도메인의 카드 링크는
   카카오가 기본 웹 도메인으로 보낸다. ([앱] → [플랫폼 키] → JavaScript SDK 도메인은 고치지 않는다 — SDK는 계속
   GitHub Pages의 앱에서만 쓴다.)
6. farm-pro의 `js/config.js`에서 `window.KAKAO_VIEW_BASE = 'https://140-238-55-10.nip.io';` 로 넣고 배포.
   이때부터 새로 보내는 카톡 카드의 링크가 이 서버로 간다(이미 보낸 카드는 예전 GitHub Pages 주소 그대로).

**주의**
- 이 서버가 꺼져 있으면 새로 보낸 카드가 누구에게도 열리지 않는다(GitHub Pages로 자동으로 돌아가지 않는다).
  잠시 끄거나 IP가 바뀌면 `KAKAO_VIEW_BASE`를 비우면 원래대로 돌아간다.
- **VM의 공인 IP가 바뀌면** 위 3번(Caddyfile 호스트명), 5번(카카오 웹 도메인), 6번(`KAKAO_VIEW_BASE`)도 새 IP로 맞춘다.
- 2026-12-22 실제 VM(`168-138-195-121.nip.io`)에 켜 두었다.
- 기관망이 `nip.io` 같은 와일드카드 DNS 자체를 막는 곳이면 이 방법도 안 열린다. 그때는 이 VM에 진짜 도메인을
  하나 연결해(Caddyfile 호스트명을 그 도메인으로) 같은 순서로 등록한다.
- 로그 보기: `sudo journalctl -u kakao-view -f`

## 운영 중 참고

- **코드 수정 후**: `/opt/sms-relay/server.js`를 고치고 `sudo systemctl restart sms-relay`
- **VM의 `server.js`는 이 저장소 파일과 다를 수 있다**(2026-12 확인: VM 쪽은 187줄에 `require('crypto')`가 있는데
  이 저장소에는 그런 버전이 없었다). 저장소 파일로 통째로 바꾸기 전에 `diff`로 비교하고, VM에만 있는 부분이 있으면
  통째 교체 대신 필요한 부분만 옮긴다 — 그렇지 않으면 VM에만 있던 기능이 사라진다.
- **로그 보기**: `sudo journalctl -u sms-relay -f`
- **VM의 공인 IP가 바뀌면** (재시작 등으로): 알리고 IP 등록, Caddyfile의
  호스트명, Supabase의 `SMS_RELAY_URL` 세 곳을 모두 새 IP로 맞춰야 합니다.
  (카톡 보기 페이지를 켰다면 카카오 개발자 콘솔의 제품 링크 관리 웹 도메인과 farm-pro `js/config.js`의 `KAKAO_VIEW_BASE`도.)
  Oracle Cloud는 인스턴스를 중지했다가 다시 켜면 공인 IP가 바뀔 수 있으니,
  가능하면 **예약 공인 IP(Reserved Public IP)**를 할당해 고정해두세요.
