# 작업 규칙

## 데이터 · 저장소
- 계좌 잔고·주문·체결은 이 저장소에서 바꾸지 않는다. stock-advisor 저장소 `skill/ledger.md`의 `python -m advisor.ledger` 명령으로만 반영하고, 그쪽 `config/accounts.json`의 잔고 칸과 `config/open_orders.json`은 손으로 고치지 않는다.
- PR은 병합하기 전에 사용자에게 묻는다.
- 감사·계획 문서를 날짜별 파일로 쌓지 않는다. 지킬 규칙은 README '지키는 규칙'·'개발·검사'에, 경위는 PR 설명에 둔다.
- F안 검수 산출물 13–21(F3 이력)과 `docs/design/zero-base/`는 고정 기록이다. 복제하거나 날짜별로 다시 만들지 않는다.

## 디자인 (자세한 체계는 `docs/design/DESIGN_SEED.md`, 참조 구현은 `prototypes/f-final/`)
- UI를 바꾸기 전에 Design Seed를 읽는다. **Invariant는 지키고, Default는 이유가 있으면 바꾸되 PR에 근거를 쓴다.** Seed를 기계적으로 적용하지 않는다. 규칙이 더 나쁜 화면을 만든다면 규칙을 고치자고 제안한다.
- 기능을 추가하기 전에 기존 정보·조작 구조를 먼저 본다. 요소를 추가하기 전에 **제거하거나 기존 요소와 합칠 수 있는지** 먼저 따진다. 화면이 지금보다 복잡해지면 그 이유를 PR에 쓴다.
- 위계는 타이포그래피(크기·명도)와 간격으로 먼저 만든다. 카드·박스·테두리·배지·그림자는 기본 레이아웃 수단이 아니다.
- 의미 없는 제목·배지·아이콘·설명 문구, 빈 공간을 채우려는 콘텐츠를 만들지 않는다. 같은 정보를 두 번 표시하지 않는다.
- 모든 요소의 위치·그룹·여백은 "왜 여기에, 이 크기로?"에 답할 수 있어야 한다. 시각적 균형이나 리듬도 정당한 답이다.
- 콘텐츠는 조작부보다 먼저, 더 강하게 보여야 한다. 유리 재질은 도크와 기간 캡슐에만 쓴다.
- 브라우저 기본 위젯 외형을 노출하지 않는다. 단, 네이티브 의미 구조·키보드·스크린리더 지원은 유지한다.
- 의미 색(상승 빨강·하락 파랑·가상 보라·주의 노랑)과 부호 병기, 실제/가상 구분, 기준일 표시는 어떤 화면 모양에서도 바꾸지 않는다. 새 모양을 추가할 때는 5종 전부에서 대비를 확인한다.
- 전형적인 AI 대시보드 패턴(KPI 카드 반복, 중첩 카드, 장식 그라데이션, 과도한 둥근 박스, 영문 소제목)이 생기면 지운다.
- **실제 렌더링(최소 390px, 1440px, 그리고 에디토리얼 + 기본 모양 하나)을 확인하기 전에는 디자인 작업을 완료로 보고하지 않는다.** 테스트 통과를 디자인 품질의 근거로 쓰지 않는다.
- 금융 범위·기준일·계산 정확성이 미감보다 우선한다. 기존 사용자 요구(README '지키는 규칙')를 지킨다.

## 검증
- CI 실패나 미검증 항목을 성공으로 기록하지 않는다. 부분적인 테스트를 PASS로 승인하지 않는다.
- F3: `test-browser/f3-mutation.test.mjs` requires passing clean controls and intended assertion failures; `test-browser/f3-metrics.test.mjs` validates cross-document measurement. Use identical synthetic fixtures/time/fonts for before/after. Real browser zoom, computed text stress, actual device and expert judgement are different evidence categories. Do not approve partial tests as PASS.
