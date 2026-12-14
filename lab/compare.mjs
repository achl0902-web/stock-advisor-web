// Capture the unchanged product with the same in-memory observations as the lab.
// No token, user profile, or live network. All external requests terminate here.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchBrowser, serveDemo, root } from "../test-browser/helpers/browser.mjs";
import { stocks, held, labels, days, end, decisions, score, series, fills, worth } from "./model.js";

const clock = "2026-12-02T07:00:00Z";
const account = (s) => labels[s.key];
const watch = held.map((s, n) => {
  const last = s.prices[end],
    prev = s.prices[end - 1];
  return {
    code: s.code,
    name: s.name,
    date: days[end],
    last,
    prev,
    yf: s.code,
    doc: s.code,
    market: "KR",
    chg_pct: (last / prev - 1) * 100,
    spark: s.prices.slice(-18),
    accounts: [],
    orders: [],
    levels: [],
    lines: [],
    fills: fills
      .filter((f) => f.symbol === n)
      .map((f) => [days[f.i], f.qty > 0 ? "buy" : "sell", f.price, Math.abs(f.qty), s.key]),
  };
});
const raw = {
  "config/accounts.json": {},
  "reports/events.json": { items: [] },
  "reports/scorecard.json": [],
  "config/scorecard_notes.json": {},
  "reports/alerts_state.json": { quotes: {}, fired: {} },
  "config/price_alerts.json": {
    items: stocks.map((s) => ({
      name: s.name,
      account: account(s),
      market: "KR",
      code: s.code,
      alerts: [{ id: s.code, price: s.alert, op: s.op === "이상" ? ">=" : "<=", msg: s.note }],
    })),
  },
  "config/open_orders.json": {
    orders: held
      .filter((s) => s.order)
      .map((s) => ({
        name: s.name,
        account: account(s),
        market: "KR",
        code: s.code,
        side: "buy",
        limit: s.order.price,
        qty: s.order.qty,
      })),
  },
};
const board = {
  "networth--history.json": worth,
  "market--snapshot.json": {
    asof: clock,
    history_asof: clock,
    watch,
    macro: [
      {
        sym: "KRW=X",
        name: "USD/KRW",
        last: 1300,
        prev: 1300,
        chg_pct: 0,
        date: days[end],
        doc: "fx",
        spark: [1300, 1300],
      },
    ],
    errors: [],
    stale_quotes: [],
    heat_us: [],
    heat_kr: [],
  },
};
held.forEach((s, n) => {
  const r = series[n][end],
    c = s.prices,
    o = c.map((p, i) => (i ? c[i - 1] : p));
  raw["config/accounts.json"][s.key] = {
    label: account(s),
    cash_krw: r.cash,
    cash_usd: 0,
    holdings: [{ symbol: s.code, currency: "KRW", qty: r.qty, avg_price: r.avg }],
  };
  board["barsrecent--" + s.code + ".json"] = board["bars--" + s.code + ".json"] = {
    sym: s.code,
    d: {
      t: days,
      c,
      o,
      h: c.map((p, i) => Math.max(p, o[i]) + 200),
      l: c.map((p, i) => Math.min(p, o[i]) - 200),
      v: c.map((_, i) => 10000 + i),
    },
  };
});
for (const d of decisions) {
  const s = stocks[d.symbol],
    at = days[d.i],
    run = at.replaceAll("-", "") + "-1600-" + s.code;
  const dir = "runs/" + run + "/",
    price = s.prices[d.i],
    decision = { 매수: "buy", 관망: "hold", 매도: "sell" }[d.side];
  raw[dir + "brief.json"] = {
    meta: {
      symbol: s.code,
      name: s.name,
      market: "KR",
      currency: "KRW",
      collected_at: at + "T16:00:00+09:00",
    },
    quote: { price },
    gate: d.blocked ? { execution_blocked: { reason: d.blocked } } : {},
  };
  raw[dir + "final_decision.json"] = { decision, confidence: 4, rationale: d.reason };
  raw[dir + "account.json"] = { id: s.key, holdings: [{ symbol: s.code }] };
  raw[dir + "plan.json"] = { session: "정규장", currency: "KRW", price_now: price };
  raw[dir + "checks.json"] = [];
  raw[dir + "report.md"] = d.reason + "\n\n" + d.risk;
  const x = score(d, end);
  if (x.bench != null)
    raw["reports/scorecard.json"].push({
      run,
      symbol: s.code,
      name: s.name,
      at,
      decision,
      h: {
        now: {
          date: days[end],
          days: end - d.i,
          ret: x.ret / 100,
          bench: x.bench / 100,
          excess: x.excess / 100,
          hit: decision === "buy" ? x.excess > 0 : x.excess < 0,
        },
      },
    });
}
const blobs = new Map();
function tree(set, prefix) {
  return Object.entries(set).map(([path, obj], i) => {
    const sha = prefix + i;
    blobs.set(sha, obj);
    return { path, sha, type: "blob" };
  });
}
const responses = {
  commits: [{ sha: "main", commit: { committer: { date: clock }, message: "합성" } }],
  "branches/board-data": { commit: { sha: "board" } },
  "git/trees/main": { tree: tree(raw, "r") },
  "git/trees/board": { tree: tree(board, "b") },
  "actions/workflows/board.yml/runs": { total_count: 0 },
};
const browser = await launchBrowser(),
  site = await serveDemo(),
  origin = new URL(site.url).origin;
const out = root + "/build/lab";
try {
  await mkdir(out, { recursive: true });
  for (const width of [390, 1366]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      timezoneId: "Asia/Seoul",
      locale: "ko-KR",
      serviceWorkers: "block",
    });
    await context.addInitScript((o) => {
      if (location.origin === o)
        localStorage.setItem(
          "sa:settings",
          JSON.stringify({ owner: "demo", repo: "demo", token: "synthetic" }),
        );
    }, origin);
    await context.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin === origin) return route.continue();
      if (u.origin !== "https://api.github.com") return route.abort();
      const path = u.pathname.replace(/^\/repos\/demo\/demo\//, "");
      const headers = {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "Authorization, Accept, Content-Type",
      };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const obj =
        responses[path] ?? blobs.get(path.split("git/blobs/")[1]) ?? raw[path.split("contents/")[1]];
      if (typeof obj === "string") return route.fulfill({ body: obj, headers });
      return route.fulfill({ status: obj ? 200 : 404, json: obj ?? {}, headers });
    });
    const p = await context.newPage();
    p.setDefaultTimeout(6000);
    await p.clock.setFixedTime(new Date(clock));
    const capture = async (name) => {
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(300);
      await p.screenshot({ path: out + "/" + name + width + ".png", animations: "disabled" });
      console.log(
        width,
        name,
        p.url().split("#")[1],
        (await p.locator("body").innerText()).replaceAll("\n", " ").slice(0, 175),
      );
    };
    await p.goto(origin + "/log.html#/assets");
    await p.locator(".period-dock .slider").waitFor();
    await capture("assets");
    assert.equal(await p.locator(".account [data-total] [data-krw]").getAttribute("data-krw"), "59036000");
    await p.locator("#tabbar [data-tab=today]").click();
    await p.locator(".today-order-action").first().waitFor();
    await capture("today");
    await p.locator(".today-order-action").first().click();
    await p.locator("#run-search").waitFor();
    assert.equal(await p.locator("#run-search").inputValue(), "SYN-A");
    await p.locator('#view a[href*="20261023"]').first().click();
    await p.getByText("판단 근거", { exact: true }).first().waitFor();
    await capture("detail");
    await p.locator("#tabbar [data-tab=sise]").click();
    await p.locator(".stage").waitFor();
    await p.getByText("한빛반도체", { exact: true }).first().click();
    await capture("market");
    await context.close();
  }
} finally {
  await browser.close();
  await site.close();
}
