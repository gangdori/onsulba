# 스타베리 온술바 🍸

간판 없는 빌딩 17층, 아는 사람만 올라가는 **온라인 루프탑 칵테일 바**.
로그인 없이 문을 두드리고 올라가 자리에 앉으면, 옆자리 손님과 텍스트로 대화하고 서로 원하면 실제 음성 통화까지 할 수 있습니다.

## 주요 기능

- **입장 연출** — 1층 골목의 간판 없는 문 → 전망 엘리베이터(도시 야경) → 루프탑 로비 → 호스트가 문을 열어 주면 걸어서 자리까지
- **실제로 줄 서는 대기열** — 성비가 맞지 않거나 자리가 없으면 로비의 로프 줄에 내 아바타가 서서 기다리고, 차례가 오면 문이 열림
- **루프탑 바 공간** — 달의 정원에 노을·달빛·새벽 세 구역이 있고, 각 바의 8개 좌석 사이로 직원이 오가며 서빙
- **걸어서 이동** — 입장·자리 옮기기·퇴장 모두 카운터와 스툴을 피해 걷는 경로로 움직임 (순간이동 없음)
- **성비 맞춤** — 남/여 자리를 번갈아 배치해 옆자리는 항상 이성
- **칵테일 메뉴판과 직원 주문** — 자리에 앉으면 직원이 걸어와 종이 메뉴판을 건넴. `주문하기`로 언제든 다시 호출. 주문하면 직원이 백바에서 만들어 가져다줌
- **코인과 머무는 시간** — 하루에 한 번 코인 20개 지급. 한 잔 주문할 때마다 코인을 내고 그 잔의 시간(15~30분)만큼 머무름. 산 시간이 끝나면 자리에서 일어나야 함
- **3분 안에 첫 주문** — 앉은 뒤 3분 안에 주문하지 않으면 자리에서 내보내고, 5분 동안 다시 올라올 수 없음
- **옆자리 대화** — 왼쪽/오른쪽 손님과 1:1 채팅, 같은 바 전체 채팅, 말풍선
- **실제 음성 통화** — 옆자리 손님에게 통화 요청 → 상대가 수락하면 WebRTC(P2P)로 연결
- 건배 🍻, 차단, 새로고침·잠깐 끊김 시 자리 유지, 느린 기기에서 자동 화질 조정

### 달의 정원

- **정원 둘러보기**에서 입장하지 않고 17층을 볼 수 있습니다. 전체 또는 세 구역을 선택하고 드래그로 회전하거나 확대하세요. **감상 모드**에서 메뉴를 감췄다면 **메뉴 보기** 또는 Esc로 돌아옵니다.
- **풍경**에서 하늘, 날씨, 시즌 장식을 개별로 고릅니다. 설정은 이 브라우저에만 저장됩니다. 자동 하늘은 한국 시간 04–09시 새벽, 16–20시 노을, 그 외 달밤입니다. 자동 날씨는 같은 날짜의 손님에게 같은 연출을 보여 줍니다. 실제 기상 정보나 위치 권한을 사용하지 않습니다. 3–4월 벚꽃, 6–8월 여름밤, 10월 할로윈, 12월 크리스마스 장식이 자동 적용됩니다.
- 입장과 동시에 서버가 자리를 정합니다. 구역 버튼은 카메라만 바꿉니다. **자리 옮기기**에서 구역을 선택한 뒤 이동 가능한 빈자리의 ＋를 누릅니다. **내 시점**으로 돌아오면 나와 옆자리 위주로 화면이 맞춰집니다. 인접한 두 사람이 잔을 받고 1.3초 안에 차례로 건배하면 두 잔을 맞댑니다.
- 편집 원본은 `art/garden.blend` (Blender 4.3.2), 실제 로드 파일은 `public/models/garden.glb`입니다. 정점 색상이 포함된 GLB를 Y 위쪽, 원점 기준, 배율 1로 내보낸 뒤 `gltfpack -i Garden.glb -o public/models/garden.glb -cc -kn -vp 16`으로 압축했습니다. 바닥·야경·계절 효과는 `public/js/garden.js`가 그립니다. 모델 로딩 중이거나 실패한 경우에도 기본 카운터와 24석을 사용할 수 있습니다.
- 배치 변경 시 `shared/layout.js`와 모델의 좌석 좌표, 직원 통로, 잔 높이를 함께 확인하세요. `npm test`에서 압축 모델을 직접 읽어 24개 좌면을 검증합니다.

### 코인 규칙

- 코인은 **기기 단위**(브라우저에 저장된 기기 ID)로 관리하고, 한국 날짜 기준 하루 한 번 `DAILY_COINS` 만큼 지급합니다 (최대 `COIN_CAP` 까지 누적).
- 입장은 무료지만 앉은 뒤 `ORDER_GRACE_MS`(3분) 안에 첫 잔을 주문해야 합니다. 나갔다 다시 와도 이 마감은 늘어나지 않습니다.
- 산 시간이 남아 있는 동안에는 나갔다 다시 들어와도 추가 주문 없이 머물 수 있습니다.
- `DATABASE_URL` 이 있으면 지갑은 DB 에 보관됩니다. 없으면 서버가 서명한 지갑 사본을 브라우저가 보관했다가 재접속 때 제시합니다(서명 키 `WALLET_SECRET`). 이 경우 서버 재시작 직후 코인을 쓰기 전 사본으로 되돌리는 것이 가능합니다.
- 로그인이 없으므로 브라우저 데이터를 지우면 새 기기로 인식되어 다시 지급받을 수 있습니다. 실제 유료 재화로 쓰려면 계정과 DB가 필요합니다.
- 메뉴·가격·시간은 `shared/layout.js` 의 `DRINKS`, `WALLET` 에서 바꿉니다.

## 실행

```bash
npm install
npm start          # http://localhost:3000
npm test           # 좌석 배정·대기열·서버 프로토콜 테스트
```

혼자 테스트할 때는 브라우저 탭을 두 개 열어 남성/여성으로 각각 입장하면 옆자리에 배정됩니다.

## 배포

**Vercel** — 저장소를 연결하면 그대로 배포됩니다 (`vercel.json`, 진입점 `server.js`, 서울 리전).
빌드 단계(`npm run build`)가 브라우저용 라이브러리를 `public/` 으로 복사합니다.

실서비스로 쓰려면 Vercel 프로젝트 설정 → Environment Variables 에 아래 세 가지를 넣어 주세요.

1. **`DATABASE_URL`** (Postgres, Neon 권장) — 코인·산 시간·주문 마감·재입장 제한이 서버 재시작과 무관하게 이어지고,
   브라우저에 남은 옛 사본으로 잔액을 되돌릴 수 없게 됩니다. 테이블은 서버가 처음 뜰 때 스스로 만듭니다.
   없으면 서버 메모리 + 서명된 브라우저 사본으로 동작합니다(지인들과 써 보는 단계에는 충분).
2. **`WALLET_SECRET`** — 지갑 사본 서명 키. 임의의 긴 문자열.
3. **`CF_TURN_KEY_ID` / `CF_TURN_KEY_TOKEN`** — Cloudflare 대시보드 → Realtime → TURN 에서 키를 만들어 넣으면,
   접속할 때마다 짧게 유효한 TURN 자격을 발급해 회사·통신사 망에서도 통화가 연결됩니다. 다른 TURN 을 쓰려면 `ICE_SERVERS`.

- Vercel Functions 는 일정 시간마다 WebSocket 연결을 끊습니다. 화면은 자동으로 다시 연결하고 자리·통화는 유지됩니다.
- 좌석·대기열·채팅은 서버 인스턴스의 메모리에 있습니다. 접속이 몰려 Vercel 이 인스턴스를 여러 개로 늘리면 손님이 서로 다른 바에
  나뉠 수 있습니다. `DATABASE_URL` 이 있으면 인스턴스끼리 서로를 알아보고 첫 화면에 "다른 층에 N명"으로 알려 주며,
  서버 로그에 경고를 남깁니다. 동시 접속이 수십 명을 넘기면 상시 실행 서버 한 대(`Dockerfile` 포함)로 옮기는 편이 확실합니다.

**공통**

- 마이크(통화)는 브라우저 정책상 **HTTPS** 에서만 동작합니다 (localhost 제외).
- 통화는 P2P(WebRTC)입니다. TURN 이 없으면 일부 망에서 연결되지 않을 수 있습니다.

| 환경 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `PORT` | `3000` | 서버 포트 |
| `MAX_GENDER_GAP` | `2` | 허용하는 남녀 인원 차이. 이를 넘기면 많은 쪽 성별은 대기 |
| `GRACE_MS` | `20000` | 연결이 끊긴 뒤 자리를 지켜 주는 시간(ms) |
| `DAILY_COINS` | `20` | 하루에 한 번 지급하는 코인 |
| `COIN_CAP` | `40` | 쌓아 둘 수 있는 코인 상한 |
| `WALLET_SECRET` | 자동 | 지갑 사본 서명 키. 배포 환경에서는 임의의 긴 문자열로 직접 설정 권장 |
| `STAY_SCALE` | `1` | 체류 시간 배율 (시험할 때 `0.05` 처럼 줄임) |
| `ORDER_GRACE_MS` | `180000` | 앉은 뒤 첫 주문까지 주어지는 시간(ms) |
| `GRACE_COOLDOWN_MS` | `300000` | 주문 없이 나간 뒤 다시 올라올 수 있을 때까지(ms) |
| `ICE_SERVERS` | 공개 STUN | WebRTC ICE 서버 JSON. 예: `[{"urls":"turn:turn.example.com","username":"u","credential":"p"}]` |
| `CF_TURN_KEY_ID`, `CF_TURN_KEY_TOKEN` | 없음 | Cloudflare TURN 키. 있으면 접속마다 6시간짜리 TURN 자격을 발급 |
| `DATABASE_URL` | 없음 | Postgres 연결 문자열. 있으면 지갑과 인스턴스 현황을 DB 에 보관 |
| `SITE_URL` | `https://onsulba.starberry.studio` | 검색엔진·공유 카드에 쓰는 대표 주소 (canonical, og:url, sitemap) |
| `REDIRECT_HOSTS` | 없음 | 대표 주소로 301 돌려보낼 옛 호스트(쉼표 구분). Vercel 운영 배포에서는 `*.vercel.app` 주소가 자동으로 대표 주소로 이동 |
| `NAVER_SITE_VERIFICATION`, `GOOGLE_SITE_VERIFICATION` | 없음 | 네이버 서치어드바이저·구글 서치콘솔 소유 확인 코드. 있으면 첫 화면 메타태그로 삽입 |

### 검색엔진·공유(SEO)

- 첫 화면에 제목·설명, canonical, Open Graph/트위터 카드, JSON-LD(WebSite·WebApplication), 아이콘·manifest 가 들어 있고
  `/robots.txt`, `/sitemap.xml` 은 서버가 `SITE_URL` 기준으로 만들어 줍니다. `/api/`, `/healthz`, `/ws` 는 색인에서 제외합니다.
- 공유 카드 이미지(`public/img/og.png`, 1200×630)와 아이콘(`favicon.ico`, `img/icon-*.png`, `apple-touch-icon.png`)은
  `node scripts/og.mjs` 로 다시 만듭니다 (`og` 또는 `icons` 인자로 하나만). 바 장면이 바뀌면 다시 생성하세요.
- 네이버 서치어드바이저(https://searchadvisor.naver.com)와 구글 서치콘솔(https://search.google.com/search-console)에
  대표 주소를 등록하고, 발급받은 메타태그 값을 위 환경 변수에 넣은 뒤 재배포하면 소유 확인이 끝납니다. 이후 사이트맵 주소로
  `https://onsulba.starberry.studio/sitemap.xml` 을 제출하세요.

## 구조

```
shared/layout.js             좌석·공간 배치, 걷는 경로, 칵테일 메뉴·코인 규칙 (서버와 화면이 함께 쓰는 단일 기준)
server/bar.js                좌석 배정 · 성비 균형 · 대기열 (순수 로직)
server/index.js              정적 파일 + WebSocket (입장/채팅/통화 신호 중계, 코인·체류 시간)
server/store.js              지갑·인스턴스 저장소 (Postgres, 없으면 메모리)
server/turn.js               통화용 STUN/TURN 서버 목록 (Cloudflare TURN 자격 발급)
public/js/scene.js           3D 연출 총괄: 카메라, 걷는 손님, 직원, 이름표
public/js/world-city.js      밤하늘·스카이라인·빌딩 외벽·1층 골목
public/js/world-elevator.js  전망 엘리베이터
public/js/world-roof.js      루프탑 바와 대기 로비
public/js/chars.js           캐릭터 모델 불러오기·애니메이션(앉기/서기/걷기)
public/js/kit.js             칵테일 모델, 공용 재질·도형
public/js/voice.js           음성 통화 (WebRTC)
public/js/main.js            화면 흐름과 UI
scripts/og.mjs               공유 카드 이미지·아이콘 생성 (scripts/og.html 을 렌더링)
```

## 외부 에셋

| 용도 | 출처 | 라이선스 |
| --- | --- | --- |
| 손님·직원·호스트 캐릭터 12종 (`public/models/characters/`) | [Kenney — Mini Characters](https://kenney.nl/assets/mini-characters), npm `@netforge/asset-library-files` 에 담긴 meshopt 최적화 사본 | CC0 1.0 |
| 캐릭터 선택 썸네일 (`public/img/chars/`) | 위 모델을 `node scripts/thumbs.mjs` 로 렌더링 | CC0 1.0 |

그 밖의 공간(건물·바·가구·칵테일·도시)은 코드로 만든 도형입니다 (three.js 내장 기능만 사용).
모델을 바꾸려면 같은 뼈 이름(`head`, `arm-left/right`, `torso`)과 애니메이션 이름(`idle`, `walk`, `sit`)을 가진 glb 를 같은 경로에 두면 됩니다.
