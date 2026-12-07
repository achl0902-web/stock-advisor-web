# Design principles
1. Financial scope and provenance precede decoration: do not confuse collection timestamp, price observation day, valuation date or requested period. Legacy unknown remains unknown. Never replace missing selected data with a subset.
2. Content-first reading order is actual DOM order, not merely CSS reordering. Actual balance remains actual even when hypothetical performance is enabled.
3. Progressive disclosure: compare actual account results on demand, identical endpoints and currency; do not change combined selection. No rank for incomparable windows. Keep range open; collapsed gift detail belongs to the period controls rather than below holdings.
4. Only persistent controls needed for the user's current task float. Preserve focus and reuse nodes; no duplicated slider/store.
5. Minimize nesting, decorative badges, gratuitous gradients, cards, shadows and explanatory text detached from action. Each grouping must identify a relationship.
6. Convention is a hypothesis: four tabs are retained because they preserve known work paths, not because four is ideal. Home change requires separate approval. Actual user evidence is distinct from synthetic browser metrics.
7. Respect keyboard, touch, text expansion, visible focus, sign/labels and theme contrast. Prefer semantic HTML and existing tokens, no new dependency or custom widget that recreates native semantics.
