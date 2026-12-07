# 19 — Regression matrix (candidate, not final PASS)
| ID | Evidence / remaining |
|---|---|
| M01–03 | #149 passed synthetic financial oracle, producer v1/legacy dates, missing-flow and same-period comparison guards; subsequent authoritative rounding reconciliation added and tested on current candidate. Source publication and external DC completeness not established. |
| M04–06 | #127 passed; F4 WebKit R22 regression #130/#134; one-task overlay #136 passed in all 14 matrix jobs. |
| M07–10 | #127 text-size 200% proxy, seven widths, short viewport, focus/keyboard; F4 #136 both engines passed. Native iOS/VoiceOver excluded per user, NOT_RUN. No full WCAG certification. |
| M11–12 | Synthetic fail-closed and cross-tab canary test; actual approved share dataset BLOCKED_PRODUCT; no private data offered. |
| M13–14 | Mock real production fetch/dispatch, stale price, delay/connection fault tests; real producer dispatch not performed. |
| M15 | Existing today, chart, order, strategy routes; F5 record/detail/score/ETF/alias passed #149. |
| M16–17 | Gift actual/virtual, one donut and positive holdings; F5 negative cash and missing comparison passed #149. |
| M18 | No new dependency/store, existing routes. Hostile self review #69, remediations #70. Independent code/human review NOT_RUN. |
30 paths × 7 widths × 2 engines × 2 versions = 840 executions per full matrix; use latest CI evidence, not Phase 3 scores. PASS denotes narrow assertion only.
