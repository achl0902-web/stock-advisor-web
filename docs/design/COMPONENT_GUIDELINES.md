> F3 시점 기록입니다. 현재 기준은 `DESIGN_SEED.md`(제로베이스 F안)이며, 두 문서가 충돌하면 Seed를 따릅니다.

# Component guidelines
| Element | Contract | Why / rejection criterion |
|---|---|---|
| Asset header | explicit selected scope, basis, actual valuation | first question is what and how much; do not place filter above amount |
| Period performance | requested date interval, currency, signed P&L/rate, warnings | never visually blend actual and hypothetical |
| Quote status | collection and stale details | near summary because affects trust; no new status card |
| Account buttons | one source of selection, 44px, pressed+check | grouping describes scope; not unrelated decorative chips |
| Period range | one native-semantic, custom-styled range and date input | stable drag/keyboard; float only on demand, preserve focus |
| Chart | one existing worth/principal line with legend | trend not additional KPI boxes |
| Comparison | closed by default; actual history only, common base/end, same currency, missing shown as dash | adjacent to summary so comparison requires one disclosure without scrolling, not a second portfolio summary |
| Holdings | one existing donut and list, actual observation dates | composition plus precise values; no second allocation chart |
| Details | gift mode collapsed below period; calculation/attribution facts below holdings | useful but secondary, no invented return formulas |
| Navigation | existing four tabs and route | continuity; no new menu for fashion |
| Today action groups | reached conditions, open orders, approaching conditions, schedules; all reached/unknown conditions and orders; approaching preview with full-list link | never present near as reached; actual data status first |
| Market | selected-symbol quote header, existing chart engine and selectors, secondary macro tape, first-viewport price-condition and ETF links, single side scroll area | retain chart state, price basis, tools and refresh semantics |
| Journal | chronological list, search and account filters before entries, score basis and detail link | search covers loaded entries only; keep controls mounted during filtering and preserve order, score and report evidence |
| Shared navigation | flat active indicator, four routes, 44px targets, safe area | no decorative shadows or duplicated tab controls |
