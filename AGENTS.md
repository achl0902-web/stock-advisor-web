# 작업 규칙

- 계좌 잔고·주문·체결은 이 저장소에서 바꾸지 않는다. stock-advisor 저장소 `skill/ledger.md`의 `python -m advisor.ledger` 명령으로만 반영하고, 그쪽 `config/accounts.json`의 잔고 칸과 `config/open_orders.json`은 손으로 고치지 않는다.
- PR은 병합하기 전에 사용자에게 묻는다.
- 감사·계획 문서를 날짜별 파일로 쌓지 않는다. 지킬 규칙은 README '지키는 규칙'·'개발·검사'에, 경위는 PR 설명에 둔다. 디자인 토큰 거버넌스 규칙도 같은 위치에 두며, 검사는 `scripts/check-design-tokens.mjs`(`npm run check:tokens`)가 한다.
- UI 변경 전 `docs/design/DESIGN_SEED.md`, `DESIGN_PRINCIPLES.md`, `COMPONENT_GUIDELINES.md`를 읽는다. 새 카드·아이콘·여백·그룹은 목적과 조작 비용으로 정당화한다. 금융 범위·기준일·실제/가상 구분을 미감보다 우선하며, 기존 토큰과 단일 DOM 조작부를 재사용한다.
- F안 검수 산출물 13–21은 사용자 승인 범위의 고정 감사 세트로만 유지한다. 동일 문서 날짜별 복제 금지. CI 실패·미검증을 성공으로 기록하지 않는다.

- F3: `test-browser/f3-mutation.test.mjs` requires passing clean controls and intended assertion failures; `test-browser/f3-metrics.test.mjs` validates cross-document measurement. Use identical synthetic fixtures/time/fonts for before/after. Real browser zoom, computed text stress, actual device and expert judgement are different evidence categories. Do not approve partial tests as PASS.
