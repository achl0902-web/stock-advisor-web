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
