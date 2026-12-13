import { readFileSync, mkdirSync } from "node:fs";
import { serveDemo, launchBrowser } from "../test-browser/helpers/browser.mjs";
import { fixtureFiles } from "../test/fixtures/f-design.mjs";
import vm from "node:vm";
const { dates, stocks, accounts, keys, records, cash } = vm.runInNewContext(
  readFileSync(new URL("b1/data.js", import.meta.url), "utf8") + ";sample",
);
function scenario() {
  const { raw, board } = fixtureFiles({ expanded: true, fullRoutes: true });
  const w = board["networth--history.json"],
    snap = board["market--snapshot.json"];
  w.t = dates;
  w.fx = dates.map(() => 1300);
  w.cur = {};
  w.px = {};
  snap.watch = stocks.map(({ code, name, c, last, prev }) => {
    w.cur[code] = "KRW";
    w.px[code] = [0, c];
    const o = [c[0], ...c.slice(0, -1)];
    const bars = {
      sym: code,
      d: {
        t: dates,
        c,
        o,
        h: c.map((x, i) => Math.max(o[i], x) + 500),
        l: c.map((x, i) => Math.min(o[i], x) - 500),
        v: c.map(() => 100000),
      },
    };
    board["barsrecent--" + code + ".json"] = board["bars--" + code + ".json"] =
      bars;
    return {
      ...snap.watch[0],
      code,
      name,
      last,
      prev,
      yf: code,
      doc: code,
      chg_pct: (last / prev - 1) * 100,
      spark: c.slice(-20),
    };
  });
  keys.forEach((k, a) => {
    const group = stocks.filter((s) => s.a === a);
    const holdings = group.map((s) => ({
      symbol: s.code,
      qty: s.qty,
      currency: "KRW",
      avg_price: s.c[0],
    }));
    raw["config/accounts.json"][k] = {
      label: accounts[a],
      cash_krw: cash[a],
      cash_usd: 0,
      holdings,
    };
    w.v[k] = dates.map((_, i) =>
      group.reduce((v, s) => v + s.c[i] * s.qty, cash[a]),
    );
    w.f[k] = dates.map(() => 0);
    w.pos[k] = [
      [
        0,
        Object.fromEntries(group.map((s) => [s.code, s.qty])),
        cash[a],
        0,
        Object.fromEntries(group.map((s) => [s.code, s.c[0]])),
      ],
    ];
  });
  raw["config/open_orders.json"].orders = [
    {
      code: "000660",
      name: "SK하이닉스",
      account: accounts[0],
      market: "KR",
      side: "buy",
      limit: 210000,
      qty: 5,
    },
  ];
  raw["config/price_alerts.json"].items = [
    ["005930", "삼성전자", 84000, ">="],
    ["207940", "삼성바이오로직스", 900000, "<="],
    ["068270", "셀트리온", 178000, "<="],
  ].map(([code, name, price, op], i) => ({
    code,
    name,
    account: accounts[+!!i],
    market: "KR",
    alerts: [{ id: "alert" + i, price, op, msg: "종가 확인" }],
  }));
  for (const key in raw) if (key.startsWith("runs/")) delete raw[key];
  raw["reports/scorecard.json"] = [];
  for (const { k, j, date, decision, reason } of records) {
    const { code, name, c, a } = stocks[k],
      dir = "runs/" + date.replaceAll("-", "") + "-1200-" + code + "/";
    raw[dir + "brief.json"] = {
      meta: {
        symbol: code,
        name,
        market: "KR",
        currency: "KRW",
        collected_at: date + "T12:00:00+09:00",
      },
      quote: { price: c[j] },
    };
    raw[dir + "final_decision.json"] = {
      decision: { 매수: "buy", 매도: "sell", 관망: "hold" }[decision],
      confidence: 4,
      rationale: reason,
    };
    raw[dir + "plan.json"] = {
      session: "정규장",
      price_now: c[j],
      currency: "KRW",
    };
    raw[dir + "account.json"] = {
      id: keys[a],
      holdings: raw["config/accounts.json"][keys[a]].holdings,
    };
    raw[dir + "report.md"] = reason;
    raw[dir + "checks.json"] = [];
  }
  return { raw, board };
}
// Use the repository's local request interceptor with a richer fixture.
const source = readFileSync(
  new URL("../test-browser/helpers/mock-production.mjs", import.meta.url),
  "utf8",
);
const mock = new Function(
  "fixtureFiles",
  "dates",
  source
    .slice(source.indexOf("export async"))
    .replace("export async", "return async"),
)(scenario, dates.slice(-2));
const server = await serveDemo(),
  origin = new URL(server.url).origin,
  b = await launchBrowser();
const fixedTime = "2026-12-02T07:00:00Z";
const out = process.env.OUT || "/tmp/shots";
mkdirSync(out, { recursive: true });
try {
  for (const width of [390, 1366]) {
    const ctx = await b.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
      timezoneId: "Asia/Seoul",
    });
    await mock(ctx, origin, { fixedTime, freshQuotes: true });
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date(fixedTime));
    p.on("pageerror", (e) => console.error(e.message));
    for (const v of process.argv.slice(2)) {
      for (const [n, route] of ["assets", "today", "market", "log"].entries()) {
        await p.goto(
          origin +
            (v === "main"
              ? n === 2
                ? "/index.html#market"
                : "/log.html#/" + route
              : "/prototypes/b1/index.html?v=" + v + "#" + route),
        );
        await p.waitForTimeout(v === "main" ? 1100 : 170);
        if (v === "main" && n === 2) {
          await p
            .locator(width === 390 ? ".quick-pick" : "button")
            .filter({ hasText: "삼성전자" })
            .first()
            .click({ timeout: 4000 });
          await p.waitForTimeout(550);
        }
        console.log(
          width,
          v,
          route,
          (await p.innerText("body")).slice(0, 120).replaceAll("\n", " "),
        );
        await p.screenshot({
          path: out + "/" + width + "-" + v + "-" + n + ".png",
        });
        if (v === "main" && width === 390) {
          if (!n)
            await p
              .locator("input[type=range]")
              .first()
              .press("ArrowRight", { timeout: 2000 });
          if (!n)
            await p.locator("input[type=range]").first().press("ArrowLeft");
          if (n === 1) {
            await p.getByText("SK하이닉스", { exact: true }).first().click();
            await p.waitForSelector("#run-search");
            console.log("pending →", await p.inputValue("#run-search"));
            await p.locator("#run-search").fill("");
          }
          if (n === 3) {
            await p.locator("#run-search").fill("삼성", { timeout: 2000 });
            console.log(await p.innerText("#run-search-summary"));
          }
        }
      }
    }
    await ctx.close();
  }
} finally {
  await b.close();
  await server.close();
}
