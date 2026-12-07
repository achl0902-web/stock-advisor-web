// Phase 0: synthetic input only. No GitHub credentials or network.
// Exercise the same model entry points as the production asset and log routes.
import test from "node:test";
import assert from "node:assert/strict";
import { loadAssetModel, loadModel, state, viewOn, worthSeries } from "../assets/store.js";

const dates = ["2026-12-01", "2026-12-02"];
function fixture({ missing = false, gap = false } = {}) {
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
  const read = (files, path, pick) => {
    assert.ok(Object.hasOwn(files, path), "unexpected fixture read: " + path);
    const data = structuredClone(files[path]);
    return typeof pick === "function" ? pick(data) : data;
  };
  return {
    headOnly: async () => "synthetic-head", index: async () => "synthetic-head",
    list: () => [], has: () => false,
    raw: async path => read(raw, path), json: async path => read(raw, path),
    board: async (path, pick) => read(board, path, pick),
  };
}

test("F baseline: both real loaders use the same complete fixture and scope", async () => {
  for (const load of [loadAssetModel, loadModel]) {
    const m = await load(fixture());
    assert.deepEqual(Object.keys(m.accounts), ["main", "pension"]);
    const { sum } = worthSeries(m.worth, ["main", "pension"], {}, null, dates[1]);
    assert.deepEqual([sum.base, sum.end, sum.flows, sum.pnl, sum.rate], [300, 330, 0, 30, 10]);
  }
});

// TODO is an explicit known release blocker, not a passing regression.
// Remove TODO in Phase 1, after the production contract is fixed.
test("RT01 P0: missing selected account must not produce an unlabeled total return", { todo: "Phase 1: selected scope completeness" }, async () => {
  const m = await loadAssetModel(fixture({ missing: true }));
  const series = worthSeries(m.worth, ["main", "pension"], {}, null, dates[1]);
  assert.equal(series.sum, null);
});

test("RT02 P0: carried price must expose its actual date", { todo: "Phase 1: historical price provenance" }, async () => {
  const previous = state.model;
  try {
    state.model = await loadAssetModel(fixture({ gap: true }));
    const v = viewOn("main", 1);
    assert.equal(v.on, dates[1]);
    assert.equal(v.rows[0].q.price, 100);
    assert.equal(v.rows[0].q.barDate, dates[0]);
  } finally {
    state.model = previous;
  }
});
