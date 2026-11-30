# 작업 규칙

- 계좌 잔고·주문·체결은 이 저장소에서 바꾸지 않는다. stock-advisor 저장소 `skill/ledger.md`의 `python -m advisor.ledger` 명령으로만 반영하고, 그쪽 `config/accounts.json`의 잔고 칸과 `config/open_orders.json`은 손으로 고치지 않는다.
- PR은 병합하기 전에 사용자에게 묻는다.
- 감사·계획 문서를 날짜별 파일로 쌓지 않는다. 지킬 규칙은 README '지키는 규칙'·'개발·검사'에, 경위는 PR 설명에 둔다.
