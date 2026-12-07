> F3 시점 기록입니다. 현재 기준은 `DESIGN_SEED.md`(제로베이스 F안)이며, 두 문서가 충돌하면 Seed를 따릅니다.

# Design principles
1. Financial scope and provenance precede decoration: do not confuse collection timestamp, price observation day, valuation date or requested period. Legacy unknown remains unknown. Never replace missing selected data with a subset.
2. Content-first reading order is actual DOM order, not merely CSS reordering. Actual balance remains actual even when hypothetical performance is enabled.
3. Progressive disclosure: compare actual account results on demand, identical endpoints and currency; do not change combined selection. No rank for incomparable windows. Keep range open; collapsed gift detail belongs to the period controls rather than below holdings.
4. Only persistent controls needed for the user's current task float. Preserve focus and reuse nodes; no duplicated slider/store.
5. Minimize nesting, decorative badges, gratuitous gradients, cards, shadows and explanatory text detached from action. Each grouping must identify a relationship.
6. Convention is a hypothesis: four tabs are retained because they preserve known work paths, not because four is ideal. Home change requires separate approval. Actual user evidence is distinct from synthetic browser metrics.
7. Respect keyboard, touch, text expansion, visible focus, sign/labels and theme contrast. Prefer semantic HTML and existing tokens, no new dependency or custom widget that recreates native semantics.

8. Today answers what requires attention; assets answers how much and why; market answers what moved and where to investigate; journal answers what was decided and how it performed. Do not force shared dashboard geometry. Use DOM order for priority and actual links for handoffs.
9. Distinguish full-page scroll extent from task scroll; compare with identical fixtures, dates and route state. Label browser assertions, subjective review and independent human review separately. A passing CI is not proof of visual quality or WCAG conformance.

10. Do not cap reached conditions, unknown-price conditions or orders awaiting fill confirmation. A summary count is not a substitute for actionable detail. A pointer-transparent native range is tested at its track/thumb and with real input changes, not at the center of an overlapping input rectangle.
11. Maintain one canonical selector for each shared surface when the existing cascade allows it. Replace prior rules rather than appending a new visual override layer; no new framework or library by default.
