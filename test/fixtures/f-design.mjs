export const dates = ["2026-12-01", "2026-12-02"];
export function fixtureFiles({ missing = false, gap = false, gift = false } = {}) {
  const holdings = symbol => [{ symbol, qty: 1, currency: "KRW", avg_price: 80 }];
  const accounts = {
    main: { label: "Synthetic A", holdings: holdings("SYN-A"), cash_krw: 0, cash_usd: 0 },
    pension: { label: "Synthetic B", holdings: holdings("SYN-B"), cash_krw: 0, cash_usd: 0 },
  };
  const worth = {
    t: dates, v: { main: [100, 120], ...(missing ? {} : { pension: [200, 210] }) },
    f: { main: [0, 0], pension: [0, 0] },
    pos: { main: [[0, { "SYN-A": 1 }, 0, 0, { "SYN-A": 80 }]],
      pension: [[0, { "SYN-B": 1 }, 0, 0, { "SYN-B": 80 }]] },
    px: { "SYN-A": [0, [100, gap ? null : 120]], "SYN-B": [0, [200, 210]] },
    cur: { "SYN-A": "KRW", "SYN-B": "KRW" }, fx: [1300, 1300],
  };
  if (gift) {
    worth.v.main = [200,120];
    worth.f.main = [0,-120];
    worth.pos.main = [[0,{"SYN-A":2},0,0,{"SYN-A":80}],[1,{"SYN-A":1},0,0,{"SYN-A":80}]];
    worth.events = {main:[{d:dates[1],label:"합성 증여",gifts:[{sym:"SYN-A",qty:1}]}]};
  }
  const raw = {
    "config/accounts.json": accounts,
    "config/price_alerts.json": { items: [] },
    "reports/alerts_state.json": { quotes: {}, fired: {} },
    "reports/scorecard.json": [],
    "config/scorecard_notes.json": {},
    "config/open_orders.json": { orders: [] },
  };
  const board = {
    "market--snapshot.json": { asof: "2026-12-02T16:00:00+09:00",
      watch: [{ code: "SYN-A", name: "Synthetic A", last: 120, date: dates[1] },
        { code: "SYN-B", name: "Synthetic B", last: 210, date: dates[1] }],
      macro: [], errors: [], stale_quotes: [] },
    "networth--history.json": worth,
  };
  return { raw, board };
}
