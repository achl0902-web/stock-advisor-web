# 판단 일지 (stock-advisor-web)

비공개 [stock-advisor](https://github.com/achl0902-web/stock-advisor) 저장소의 분석 결과를 휴대폰에서 보는 페이지입니다.

- **이 저장소에는 데이터가 없습니다.** 화면 코드만 있고, 페이지를 열 때 각자 기기에 저장한 읽기 전용 토큰으로 stock-advisor를 GitHub API로 읽어 옵니다. 토큰은 그 브라우저의 localStorage에만 있고 api.github.com 말고는 보내지 않습니다(CSP로 막아 둠).
- stock-advisor에 분석이 커밋되면 다음에 페이지를 열거나 새로고침할 때 바로 반영됩니다. **데이터 반영에는 빌드가 필요 없지만**, 시세판 React 소스를 변경할 때는 `npm run build:chart`로 배포 번들을 다시 생성합니다.
- 파일 내용은 blob sha 기준으로 캐시해서, 바뀐 파일만 다시 받습니다.

## 화면

아래 탭 네 개(**오늘 → 자산 → 시장 → 기록**, 휴대폰은 하단 도크, 넓은 화면은 왼쪽 레일)로 움직입니다. 기본 주소(`/`)는 `log.html#/today`로 열리고, 시장 차트는 `index.html#market`에 있습니다. 이전의 `sise.html`, `#/log/levels`, `#/log/etf` 주소도 호환됩니다.

| 탭 | 내용 | 읽는 파일 |
| --- | --- | --- |
| 오늘 (`log.html#/today`, 기본 화면) | 시세 수집 시각·실패, 도달·미체결·미확인 조건 수, 운용 계좌 요약, 전체 도달 관심가 및 미체결 주문, 시세 미확인 조건, 다가오는 알림 일정, QLD 챔피언 전략(백테스터 `forecast`가 있으면 전일 종가 기준 복귀·각 축 예상일과 보정일), 가장 최근 판단, 가까운 주요 시장 일정. 첫 진입에는 최근 판단 1건만 불러오고 목록은 기록 탭에 들어갈 때 읽음 | `config/accounts.json`, `config/open_orders.json`, `config/price_alerts.json`, `reports/events.json`, `board-data` 브랜치, 최근 판단 1건, back-testing `qld/data/status.json` |
| 자산 (`#/assets`) | 주 계좌·바이오를 기본 선택하는 **단일 통합 화면**. DC·비트코인도 **상단 계좌 토글 하나로** 추가·제외하며 1개 선택 시 해당 계좌 상세, 여러 개 선택 시 합계를 표시. 선택 계좌의 **성과·수익률·크게 확장된 평가액 추이 다음에 보유종목 도넛과 목록**을 표시. 중복 계좌 구성 도넛·선택 목록은 제거. 기간 슬라이더는 기본으로 펼쳐두고 **시작/종료 손잡이 직접 선택, 1일/7일 미세 조정**을 제공하며, 정확한 날짜 직접 입력은 보조 옵션. 시작·종료일은 연도까지 표시하며 수익률 기초일을 설명. 차트의 **이전/다음 기록 버튼**으로 날짜별 평가액·원금을 직접 살펴볼 수 있고 키보드도 지원. 성과 상세와 실제/가상 구분, 접힌 동일 기간 계좌 비교를 제공하며 원/$ 표시 공통 적용. 이전 DC·코인 상세 주소는 통합 화면으로 이동 | `config/accounts.json`, `board-data` 브랜치 `networth--history.json` |
| 시장 (`index.html#market`) | 선택 종목의 가격일·가격·거래 세션과 Funnest Charts 트레이딩 차트(지표·그리기·평단/관심가), 보조 지수·환율·비트코인 띠, 관심종목, 가격선, 나스닥100·코스피 히트맵. 모바일에서 **차트 위 관심종목 빠른 전환**과 차트 아래 **과거·다음·축소·확대·최근** 버튼으로 긴 가로축을 탐색. 데이터·기존 주기 선택·분봉 캐시는 유지. **관심가 전체** (`#/market/levels`)와 **ETF 구성 감시** (`#/market/etf`)를 시장 아래에 연결. 시장 화면은 차트에 집중하고 QLD 전략·일정·가까운 관심가 요약 패널은 오늘로 이동 | `board-data` 브랜치, `config/price_alerts.json`, `etfwatch/reports/*.md` |
| 기록 (`#/log`) | **판단**: 과거 판단 목록(계좌별 필터(조작부 유지)와 불러온 판단의 종목·티커·날짜·판단 검색), 상세(주문 티켓·채점·최종 점검·리포트). **성적**: 거래일 기준 적중·벤치마크 대비·분할 효과. 390px 이하에서 판단/성적 행을 두 줄로 정돈해 숫자 잘림을 줄임. 기존 기록 상단의 최신 판단·미체결 주문·다가오는 날짜 요약은 오늘로 이동 | `runs/*/`, `reports/scorecard.json`, `config/scorecard_notes.json` |

판단 기록은 최근 20건만 먼저 읽고, 기록 탭 아래 "더 불러오기"를 누를 때마다 50건씩 더 읽습니다. 성적표에서 아직 읽지 않은 판단을 누르면 그 판단 하나만 읽어 옵니다. 궁금해서 돌린 참고용 판단(`runs/<id>/reference.json`이 있는 판단)은 판단 일지·성적에서 빠집니다.

기록 검색은 **이미 불러온 판단 안에서만** 수행합니다. 서버 전체 검색으로 추가 요청을 보내지 않으며, 지난 판단까지 찾으려면 "이전 판단 더 불러오기"로 범위를 넓힙니다. **오늘의 미체결 주문을 누르면 해당 티커로 기록 검색이 열리고**, **오늘의 관심가를 누르면 해당 종목 관심가로 이동**합니다. 모바일 검색 중에는 입력창 포커스를 유지합니다. 서로 다른 판단 상세를 빠르게 넘길 때 이전 화면의 늦은 리포트 응답은 버립니다.

자산 탭으로 먼저 들어오면 판단 기록 전체 트리와 최근 20건을 읽지 않습니다. 계좌 설정, 시세판 스냅숏, 평가액 추이만 불러오므로 초기 로딩이 가볍습니다. 다만 시세가 없어 최근 판단 시점의 대체 평가액이 필요하면 기존 방식으로 읽습니다. 자산에서 기록 탭으로 이동하면 그때 판단 기록을 추가로 불러옵니다.

평가액 추이는 시세판 수집 때 stock-advisor가 계좌 설정의 변경 기록과 그날 종가로 다시 계산합니다(입금·출금 포함). 투자손익 = 기말 − 기초(시작일 전날 마감) − 순 입출금, 투자수익률 = 투자손익 ÷ 투자원금(기초 + 순 입출금)으로 증권사 투자성과와 같은 식입니다. 계좌 탭의 원/$ 단추로 달러 기준을 고르면 날마다 그날 환율로 평가액·입출금을 달러로 바꿔 같은 식으로 계산하고, 실현손익·배당은 달러 원가로 다시 잰 값(`realized_usd`·`income_usd`)을 씁니다.

자산 탭의 기간 프리셋 바로 아래의 접힌 **상세 설정 → 증여 시나리오**는 기본값이 **증여 반영(실제)**입니다. **증여하지 않았다면**을 고르면 비공개 평가 이력의 증여 이벤트에 기록된 종목·수량을 계속 보유했다고 가정해, 같은 기간의 투자손익·수익률·평가액 추이를 다시 계산합니다. 증여일 순출금은 되돌리고 증여 후 해당 주식의 종가·환율을 반영하며, 추가 배당·세금·거래 비용·매매 계획 변경은 반영하지 않습니다. 실제 계좌 평가액·보유종목·원본 이력은 바꾸지 않고, 계산에 필요한 가격이 없으면 비교를 보류합니다. 공유 보기에는 상세 증여 설정과 개인 이벤트 설명이 나타나지 않습니다.

계좌 평가와 관심가까지의 거리는 종목별로 가장 최근 시세(판단 시점·가격 알림 점검·시세판 수집 중 늦은 것)로 계산합니다. 시세가 오래됐으면 시장 탭에서 새 수집을 요청할 수 있지만, **수집 시각이 갱신되었다고 모든 종목의 종가가 최신이 되었다는 뜻은 아닙니다.** 자산·오늘·시장 화면은 `board-data` 스냅숏의 `stale_quotes`를 읽어 최신 거래일 기준으로 뒤처진 종목·날짜를 별도 경고합니다. 화면은 원래 가격을 자동으로 최신값처럼 바꾸지 않으며, 지연된 종가가 계좌 평가액에 영향을 줄 수 있습니다. 실제 복구 여부는 다음 수집의 종목별 가격 날짜로 확인해야 합니다. 정상적인 휴장일과 반일장은 백엔드가 거래소 달력을 기준으로 판정합니다. 수집 실패 종목과 날짜 지연 종목은 중복 집계하지 않습니다. 공유 보기에서는 상세 티커를 노출하지 않습니다.

시세 수집·날짜 검증 규칙은 백엔드 README의 '트레이딩 보드' 절에 있습니다. 웹은 `test/asset-model.test.mjs`에서 **수집 시각이 최신이고 일부 종목 가격 날짜만 오래된 스냅숏**을 별도 회귀 검증합니다.

색은 국내 시장 관례대로 상승·매수 빨강, 하락·매도 파랑이며 항상 부호·글자와 함께 씁니다. 바탕은 60-30-10(바탕·패널·형광 포인트) 다크 테마 하나이고, 위쪽 동그라미를 누르면 테마 목록이 열려 **블랙 라임**(기본)·**에스프레소 민트**·**스톰 오렌지**(Storm Grey 60·Matte Black 30·Safety Orange 10)·**코발트 옐로**(Cobalt Night 60·Black Navy 30·Signal Yellow 10) 중에서 고릅니다. 선택은 `assets/theme.js`가 이 기기에 저장하고 판단 일지·시세·QLD 백테스터가 함께 씁니다. 색·글꼴 값은 `assets/tokens.css` 한 곳에 있습니다.

## 처음 설정

1. 이 저장소 **Settings → Pages → Build and deployment**에서 Source를 **GitHub Actions**로 설정하면 main의 검사 통과 후 배포할 수 있습니다. 기존 branch-based Pages는 main 병합 즉시 배포될 수 있으므로 병합 전에 실제 설정을 확인합니다. 배포 후 `https://achl0902-web.github.io/stock-advisor-web/` 에서 열립니다.
2. GitHub **Settings → Developer settings → Fine-grained tokens → Generate new token**
   - Repository access: **Only select repositories** → `stock-advisor`
   - Repository permissions: **Contents: Read-only** (Metadata 읽기는 자동). 시세 탭에서 새로 수집하려면 **Actions: Read and write**도 켭니다(워크플로 실행만 가능, 코드는 못 바꿈)
3. 페이지를 열고 토큰을 붙여 넣습니다. 휴대폰에서는 공유 → 홈 화면에 추가로 앱처럼 쓸 수 있습니다.

토큰이 만료되면 페이지가 연결 화면을 다시 띄웁니다. 기기를 잃어버리면 GitHub에서 토큰만 지우면 됩니다.

## 파일

- `log.html`: 판단 일지 뼈대와 CSP
- `assets/tokens.css`: 판단 일지·시세판 공용 색·글꼴 토큰과 아래 탭 모양
- `assets/nav.js`: 공용 탐색(오늘·자산·시장·기록)
- `assets/theme.js`: 네 가지 테마 고르기(블랙 라임·에스프레소 민트·스톰 오렌지·코발트 옐로)
- `assets/data.js`: GitHub REST 읽기, blob 캐시(큰 JSON은 화면에 쓰는 부분만 추려 저장)
- `assets/store.js`: 화면이 쓰는 데이터 모델(판단·계좌 평가·관심가·성적 계산). `node --test test/store.test.mjs`로 확인
- `assets/date-range.js`: 날짜 선택 경계를 평가 기록 날짜에 맞추는 순수 함수. 단일 날짜·비거래일·교차 입력 테스트 포함
- `assets/chart.js`: 도넛과 평가액 추이 선(SVG, 누르거나 올리면 그날 값)
- `assets/ui.js`: 공통 조각(숫자·날짜 표기, 도장, 판단 표시, 주문 티켓, 판단 한 줄)
- `assets/app.js`: 연결·불러오기·화면 이동
- `assets/update.js`: 새로 배포된 화면 파일이 있으면 한 번 다시 연다(판단 일지·홈 공용)
- `assets/home.js`: 홈 패널(QLD 전략·가까운 관심가·주요 일정)
- `assets/board-sync.js`: 시세판 수집 완료 시 홈 패널만 갱신(추가 GitHub 폴링 없이 표시 변화 관찰)
- `.github/workflows/check.yml`, `package.json`: PR 및 main 변경 시 Node 기반 구문·회귀 테스트와 Chromium·WebKit 모바일 렌더링 검사 자동 실행
- `test-browser/mobile-layout.test.mjs`: 가상 데이터 미리보기로 320·375·390·430px 날짜 입력 겹침·가로 넘침·하단 도크 가림·44px 조작부 및 계좌·기간 연동을 브라우저에서 검사. `npm run check:browser` 실행 전 `npx playwright install chromium` 필요. 실패 화면은 CI 아티팩트로 보관
- `assets/view-home.js`, `view-log.js`, `view-assets.js`: 탭별 화면
- `assets/md.js`: 리포트용 작은 마크다운 렌더러(모든 원문 이스케이프, http(s) 링크만)
- `assets/app.css`: 판단 일지 스타일
- `src/board-datafeed.js`, `src/github-board.js`, `src/chart-app.jsx`: 시세판 데이터·GitHub 수집·React 화면의 유지보수용 소스
- `scripts/build-chart.mjs`: `npm ci && npm run build:chart`로 `assets/sise.js`를 생성. 배포 번들을 직접 수정하지 않습니다.
- `index.html`(홈), `assets/sise.js`: 시세판 배포 파일. `sise.html`은 예전 주소를 홈으로 넘기는 호환 페이지. Funnest Charts(Apache-2.0)를 사용하며 체결 ▲▼·3초 수집 확인·테마가 소스에 반영되어 있습니다.

## 지키는 규칙

화면을 고칠 때 깨지면 안 되는 것들입니다(근거가 된 사용자 의견과 경위는 각 PR 설명에 있습니다).

- **자산 화면**: 선택 범위·실제 평가액·기간 성과·시세 상태 → 접힌 동일 기간 실제 계좌 비교 → 계좌 토글·기간 프리셋·통화·접힌 증여 설정·펼친 기간 슬라이더 → 추이 → 동일 기준의 보유 구성·도넛·목록 → 성과 상세 순서입니다. 기본 주 계좌+바이오, 최소 한 계좌 선택을 유지합니다. 계좌 비교는 선택·가상 성과에 영향을 주지 않습니다. 기간 슬라이더와 고정 조작부는 단일 DOM으로 유지합니다. 승인 공유 데이터가 없으므로 가족 보기는 개인 데이터와 요청을 차단합니다. 중복 도넛이나 별도 DC·코인 상세를 되살리지 않습니다.
- **증여 가정**: 기간 바로 아래 접힌 상세 설정에서만 전환합니다. 실제 증여 반영이 항상 기본이고, 시뮬레이션은 성과·추이만 바꿉니다. 개인 증여 정보와 옵션은 공유 보기에 노출하지 않습니다.
- **기간 슬라이더 좌표**: 두 `input[type=range]`는 늘 `min=0`, `max=N-1`이고, 선택 구간(`--a`, `--b`)도 같은 `index/(N-1)`로만 계산합니다(`rangePercent`). 교차 제한은 입력 때 JavaScript로만 하고 `min/max`를 바꾸지 않습니다. 스크롤하면 같은 DOM을 고정 바로 옮길 뿐 슬라이더를 복제하지 않습니다.
- **현재 평가액**: 가격일이 지난 종가·환율로 현재 평가액·수익률을 확정하지 않고, 마지막 검증된 자산 이력과 기준일을 보여 줍니다. 누락된 순입출금은 0으로 해석하지 않으며, 같은 날짜의 원천 반올림 오차 안에서만 과거 보유 구성을 재구성합니다. 과거 평가액은 해당 날짜의 환율로만 환산하고 다른 기준의 합계·구성은 보류합니다. 이력 끝에 '지금'을 붙이는 것은 현재 보유 수량·원화·달러 현금이 마지막 이력과 같을 때만입니다(입금이 수익으로 잡히지 않게).
- **시세 수집 요청**: 화면을 열 때 스냅숏이 정규장 중 10분, 코인 1시간보다 오래됐을 때만 자동으로 수집을 요청합니다. 새로 불러오기는 늘 됩니다. 수집 완료는 `board-data` SHA가 아니라 `market--snapshot.json`의 `asof`가 바뀌었는지로 판정합니다.
- **차트 로딩**: 처음에는 `barsrecent--*.json`(최근 600봉)만 읽고, 과거로 이동할 때 전체 `bars--*.json`을 받아 이어 붙입니다. 최근 파일이 없으면 전체 파일을 씁니다.
- **모바일·접근성**: 320·375·390·430px에서 가로 넘침·날짜 입력 겹침·하단 도크 가림이 없어야 하고, 조작부는 44px 이상입니다. 네 테마 모두 가장 약한 보조 글자색은 패널 대비 4.5:1, 경계색은 3:1 이상입니다. 상승·하락 색은 하드코딩하지 않고 토큰을 씁니다.

## 개발·검사

- 시세판(`assets/sise.js`)은 `src/`에서 `npm ci && npm run build:chart`로 만듭니다. 번들을 직접 고치지 않습니다(CI가 다시 빌드한 결과와 같은지 검사). 소스는 2026-11-27 배포 번들에서 기능 기준으로 재구성한 것이라 원래 작성 파일과 같지는 않습니다. React 19.2.0, Funnest Charts 0.6.31(Apache-2.0), esbuild 0.25.12로 고정했습니다.
- `npm run check`: 구문·단위·DOM 회귀. `npm run check:browser`(먼저 `npx playwright install chromium`), `PLAYWRIGHT_BROWSER=webkit npm run check:browser`: `preview-demo.html`의 가상 데이터로 위 모바일 규칙과 슬라이더 좌표를 실제 브라우저에서 잽니다. 실패 화면은 CI 아티팩트로 남습니다.
- 자동 검사는 실제 iPhone Safari·VoiceOver·실계좌 확인을 대신하지 않습니다. 화면을 크게 바꾼 뒤에는 휴대폰에서 날짜 입력, 슬라이더 드래그, 하단 도크, 종목별 가격일을 한 번 확인합니다.

## 비트코인 숨김

`assets/nav.js`의 `window.saHideCrypto = true` 한 줄이 스위치입니다. 켜져 있으면 **일반·가족 보기 모두**에서 시장의 비트코인 띠·코인 관심종목·목표 진행, 자산의 크립토 계좌 토글, 코인 관심가·주문, 기록·성적의 코인 판단이 보이지 않습니다. 데이터와 stock-advisor 쪽 기록은 그대로이고 화면에서만 뺍니다. 가족 보기는 승인 데이터가 없어 모두 차단합니다. 다시 보이려면 `false`로 바꾸면 되며 시세판 번들을 다시 빌드할 필요는 없습니다. 거르는 규칙은 `assets/crypto-visibility.js` 한 곳에 있고 `test/crypto-visibility.test.mjs`가 확인합니다.

## 가족 보기

`?view=family`는 공유 전용 데이터가 승인되기 전까지 **개인 저장소 요청과 자산 표시를 모두 차단하는 모드**다. 개인 토큰 입력 폼·기록·설정 및 개인 보기 전환 링크를 표시하지 않는다. 같은 브라우저의 `sa:view` 잠금은 URL의 `view=all`로 해제하지 않는다. 진입 시 프로젝트의 개인 토큰·캐시·탐색 상태·마지막 종목을 제거하며, 동일 origin의 열린 탭과 복원된 문서에도 잠금을 적용한다.

이것은 서버에서 권한이 분리된 공개 공유 서비스가 아니다. 이미 본 개인 데이터, 다른 origin·브라우저의 복제 데이터 또는 모든 OS/브라우저 캐시가 삭제된다는 보장은 없다. 승인된 최소 데이터셋과 별도 접근 제어가 준비되기 전에는 실제 자산을 공유하지 않는다. 실제 개인 토큰과 잔고를 테스트·캡처·외부 서비스에 넣지 않는다.

## F안 회귀 검증

- `npm run check`: 기존 단위·DOM 검증 및 금융 oracle. `npm run check:browser`: 실제 운영 HTML과 GitHub 요청 인터셉트 기반 합성 경로 검증.
- `test-browser/f-journeys.test.mjs`: J01–J20, R21–R30의 30개 독립 목적을 별도 assertion으로 실행. 결과 JSON은 PASS/PARTIAL/BLOCKED_PRODUCT/FAIL을 구분한다. 자동 클릭·키 입력·스크롤 거리와 화면 캡처를 보관한다. 자동화 통과는 실제 사용자의 목적 달성·미감 평가·WCAG 인증이 아니다.
- `F_JOURNEY_WIDTH`로 화면 폭을 고정하고 `PLAYWRIGHT_BROWSER=webkit`으로 엔진을 바꾼다. `F_TARGET_ROOT`로 원본 소스 체크아웃 경로를 지정하면 동일한 합성 데이터와 검수 코드를 원본에도 실행한다.
- CI는 기준 SHA `6778e75`와 후보를 7폭×2엔진으로 비교한다. 기준선 실패는 증거로 남기며 후보 실패를 무시하지 않는다. 제품에 승인 공유 데이터가 없으므로 J18은 차단으로 기록한다.
- 실제 iOS Safari/VoiceOver, 실제 생산자 시세 수집, 새 탭·권한 격리의 한계, 생애주기 원천 데이터 의미와 누락된 기능 시나리오는 수동/별도 검증이 필요하다. P0/P1 미해결 또는 중대한 UNVERIFIED 상태에서는 출시하지 않는다.

### F3 evidence
- `test-browser/f3-mutation.test.mjs`: 9 paired clean controls and intended mutant failures, synthetic network only. `test-browser/f3-metrics.test.mjs`: known-cost navigation control. Test instrumentation is never deployed.
- `test-browser/f3-compare.test.mjs`: frozen pre-F2R, F2R and candidate rendered from the same fixture, time, browser and fonts; evidence is per screen/environment, not a human design score. Text200 is computed-style enlargement, not native browser zoom. Record unsupported and failed evidence separately.
