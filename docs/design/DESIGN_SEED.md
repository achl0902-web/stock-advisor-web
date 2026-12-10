# Stock-Advisor-Web design seed (F3)
Purpose: correctly identify actual assets, period performance, required action with minimum manipulation. Preserve Today / Assets / Market / Log and existing default route. No invented figures or decorative content.
- Assets structure: scope and valuation basis → actual amount → period and actual/hypothetical performance → quote status → optional actual comparison → selection/range and collapsed gift settings → value and principal chart → one donut and holdings → calculation attribution. Phase 5 moved comparison and gift controls after measured scroll regression.
- Existing palette variables in assets/tokens.css are authoritative. Accent means an active control or reference line, warning means a material state; positive/negative with sign/text, never color alone. Five palettes preserved.
- Typography: existing --font-ui/--font-fig; tabular numeric text, actual amount 32–46px, performance 19–28px, section 20px (`--type-section` role token; editorial 16px), basis 13px. Wrap full numbers; no unexplained truncation.
- Spacing: 4px label relationship; 8–12px control groups; 16–18px section transition; responsive 14–24px surface inset. Use whitespace and rules before adding a filled card.
- Solid content surface; translucent floating control only when scrolling makes it necessary; reduce-transparency override, no decorative gradients. Native accessible semantics with existing custom visual controls. Do not draw new browser-default looking controls.
- Acceptance: 320/390 normal viewport shows financial summary/status; 44px major touch targets; 200% computed text stress; one range and donut; no private requests in family mode. Native iOS/VoiceOver not run per user. CI evidence is not WCAG certification.

- Red Team: avoid scroll compensation during focused controls; adapt account selection to one row when space permits; date entry precedes step controls; maintain visible period dates. Gift settings stay closed just below period presets and appear only with actual gift history. These placement decisions are subject to measured common-path scroll and focus checks.

- Today: action counts first (reached, orders awaiting fill confirmation, unknown quotes), then actual wealth and entry, then full reached/unknown/order details. Never cap required actions. Near conditions may be summarized with count and full-list route. Desktop pairs detailed actions and wealth; mobile DOM preserves entry before long lists. Judgment and calendar remain secondary.
- Market: selected symbol identity, observation date, quote and session form the header of the actual Funnest chart; watch and price ladder support that symbol. Macro/index tape and heatmap follow the primary workspace. The full price-condition and ETF routes are visible in the market title row; avoid an extra scroll just to enter those views. Desktop uses one side scroll area; mobile retains quick selection and chart navigation. No duplicate Today link. Never modify the engine to achieve a visual effect.
- Journal: title, judgment/score navigation, search and account filters, result basis, chronological rows with rules instead of repeated boxes. Filter updates only results, preserving controls and focus. Loaded vs total counts stay explicit; do not infer order/fill joins. Decision details and signed results remain visible without truncation.
- Surfaces: content is flat, rules separate topics, controls use contrast-bearing boundaries; existing floating period control retained. Avoid blur on ordinary headers. Five palettes, existing paths and initial selection preserved.

- Governance (canonical contract; README '지키는 규칙' summarizes it, it does not restate it differently): five palettes — graphite (default), midnight, stone, porcelain, editorial — defined once in `assets/tokens.css`. Meaning is fixed across palettes, only lightness differs: `--accent` active control or reference line, `--warn` material state, `--up`/`--down` signed gain/loss (never color alone), `--virtual` hypothetical values, `--ink`/`--sub`/`--dim` text. Text stays 4.5:1 and boundaries 3:1 on `--bg`/`--panel`/`--raised` in every palette. Four tabs (Today / Assets / Market / Log) and the floating period dock are retained.
- Selection winners — one winner declaration per scope; a second winner for the same selector in the same scope fails `npm run check:tokens` unless grandfathered in `scripts/design-tokens-allowlist.json` with a reason:

| Selection | Winner |
|---|---|
| `.seg [aria-pressed="true"]` | filled `--accent` background, `--accent-ink` text |
| `.chip[aria-pressed="true"]` | filled `--ink` background, `--bg` text |
| `.compare-pick[aria-pressed="true"]` | ✓ check mark + `--accent` border + inset shadow (base); inside `.asset-workspace`, `--accent-wash` background (no accent fill) |
| `.range-handles` / `.range-step-mode` button `[aria-pressed="true"]` | `--accent-wash` background, `--accent` text and border |
| `.period-dock` button `[aria-pressed="true"]` | `--accent` pill via `::before`, `--accent-ink` text |
| `.log-scope` button `[aria-pressed="true"]` | filled `--accent` background, `--accent-ink` text |
| `.tabbar a[aria-current="page"]` | underline via inset `box-shadow`: `--accent` underline (mobile bottom, desktop wide rail left); `--ink` underline (top) in editorial |
| Editorial palette (filled selections) | no fill; `--ink` underline instead |

- Token governance is enforced by `scripts/check-design-tokens.mjs` (`npm run check:tokens`, part of `npm run check`): no duplicate custom-property definition in the same scope, no undefined `var()` reference, no font-size / radius / spacing literal outside the approved baseline inventory in `scripts/design-tokens-allowlist.json`, and no selection rule without a winner. A new literal value or an intended override is added to the allowlist with its reason in the PR — never by silently widening the checker.
