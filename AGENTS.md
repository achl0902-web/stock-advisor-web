# 작업 규칙

- 계좌 잔고·주문·체결은 이 저장소에서 바꾸지 않는다. stock-advisor 저장소 `skill/ledger.md`의 `python -m advisor.ledger` 명령으로만 반영하고, 그쪽 `config/accounts.json`의 잔고 칸과 `config/open_orders.json`은 손으로 고치지 않는다.
- PR은 병합하기 전에 사용자에게 묻는다.
- 감사·계획 문서를 날짜별로 쌓지 않는다. 제품 동작과 검사 방법은 README, 디자인 규범은 [판단 기준](docs/design/DESIGN_PRINCIPLES.md), 감사 근거와 변경 경위는 PR 설명에 둔다.
- UI 작업은 요청 범위와 README의 제품·공유 정책, 판단 기준의 MUST를 먼저 확인한다. [SEED](docs/design/DESIGN_SEED.md)는 SHOULD, [컴포넌트 가이드](docs/design/COMPONENT_GUIDELINES.md)는 사례다. 대안을 자율적으로 선택할 수 있으며 예외별 승인·정당화 문서는 요구하지 않는다.
- 기존 테스트가 표현 수단을 고정하면 보호하던 동작과 접근성을 동등 이상으로 검증하도록 함께 조정한다. 금융·기능·접근성·개인정보 검사를 약화하지 않는다. 합성 데이터만 사용한다.
- F안 검수 산출물 13–21은 사용자 승인 범위의 고정 감사 세트로만 유지한다. 동일 문서 날짜별 복제 금지. CI 실패·미검증을 성공으로 기록하지 않는다.

- F3: `test-browser/f3-mutation.test.mjs` requires passing clean controls and intended assertion failures; `test-browser/f3-metrics.test.mjs` validates cross-document measurement. Use identical synthetic fixtures/time/fonts for before/after. Real browser zoom, computed text stress, actual device and expert judgement are different evidence categories. Do not approve partial tests as PASS.
