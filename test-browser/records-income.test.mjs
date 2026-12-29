// 분석 글·묶은 성적·움직인 종목·멈춘 감시·배당과 세금 칸을 실제 HTML과 합성 API로 본다.
import test from "node:test";
import assert from "node:assert/strict";
import { withSite, pageErrors } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const ID = "20261225-1159-SYN-A";
const analysis = `<!-- {"symbol":"SYN-A","market":"KR","account":"main","at":"2026-12-25T11:59:37+09:00","decision":"hold","price":120} -->
# 합성 정기 검토

## 결론
- 지금은 더 사지 않는다.

| | 확률 | 가정 | 지수 | 종목 | 계좌(지금) |
|---|---|---|---|---|---|
| 강세 | 25% | 이익 +20%, 20배 | 36,500 | 121 | +37% |

## 자료
- https://www.example.com/a/very/long/path/that/would/otherwise/overflow/the/narrow/phone/screen/article.html
`;
const h = excess => ({ now: { start: "2026-12-01", date: "2026-12-02", days: 1, ret: excess, bench: 0, excess, hit: excess > 0 } });
const extraRaw = {
  [`analyses/${ID}.md`]: analysis,
  "reports/alerts_state.json": { quotes: {}, fired: {}, checked_at: "2026-11-16T05:12+09:00" },
  "reports/etf_watch.json": { checked_at: "2026-11-17T04:39+09:00" },
  "reports/scorecard.json": [["buy", .1], ["split_buy", -.2], ["hold", .03], ["hold", -.01]].map(([decision, x], i) =>
    ({ run: `2026120${i + 1}-1200-SYN-A`, symbol: "SYN-A", basis: "collection_next_full_open", at: `2026-12-0${i + 1}`, decision, h: h(x) })),
  "reports/overseas_tax.json": { schema: 1, asof: "2026-12-29T12:00:00+09:00", years: [{ year: +day(0).slice(0, 4), annual_deduction_krw: 2500000, combined_tax_rate: .22,
    brokers: [{ id: "a", name: "합성증권", as_of: "2026-12-10", realized_gain_krw: -3000000 }],
    estimated: [{ date: "2026-12-18", settle_date: "2026-12-22", symbol: "SYN-A", qty: 700, gain_krw: 7500000 }] }] },
};
function configureBoard(board) {
  const w = board["networth--history.json"], row = board["market--snapshot.json"].watch[0];
  Object.assign(row, { date: day(0), chg_pct: 9.5, spark: Array.from({ length: 40 }, (_, i) => i % 2 ? 103 : 100) });
  w.trades = { main: { from: "2024-01-01", through: day(-20) }, pension: { from: "2024-01-01", through: day(-20) } };
  w.income = { main: [[day(-200), "배당", 52000], [day(-110), "배당", 81000], [day(-21), "이자", 24000]], pension: [[day(-60), "배당", 272000]] };
  w.div = { "SYN-A": [[day(-300), 90000]], "SYN-B": [[day(-340), 150000]] };
}

for (const width of [320, 390]) test(`새 기록·성적 묶음·배당·세금 ${width}px`, { timeout: 90000 }, async () => {
  await withSite(async (browser, o) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    try {
      await mockProduction(context, o, { fullRoutes: true, extraRaw, configureBoard });
      const p = await context.newPage(), errors = pageErrors(p);
      const shot = async name => {
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: 가로 넘침`);
        if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
      };
      await p.goto(o + "/log.html#/today");
      await p.locator(".today-sentence").waitFor();
      assert.match(await p.locator(".today-sentence").innerText(), /9\.5% 올랐어요/);
      assert.match(await p.locator(".today-stopped").innerText(), /가격·날짜 알림이 11\/16, 공시 감시가 11\/17 뒤로/);
      await shot("today");

      await p.goto(o + "/log.html#/log");
      const link = p.locator(`#run-results a[href="#/run/${ID}"]`);
      await link.click();
      await p.getByRole("heading", { name: "합성 정기 검토" }).waitFor();
      assert.match(await p.locator(".hero").innerText(), /관망/);
      assert.equal(await p.getByText("이번 판단에는 주문이 없습니다.").count(), 0, "주문을 적지 않는 글에 주문 없음이라고 하지 않는다");
      await shot("analysis");

      await p.goto(o + "/log.html#/log/score");
      const buttons = p.locator(".seg-fill button");
      assert.deepEqual(await buttons.allInnerTexts(), ["1주", "1개월", "3개월", "6개월", "오늘까지"]);
      assert.ok(await buttons.evaluateAll(all => all.every(b => { const r = document.createRange(); r.selectNodeContents(b); return r.getClientRects().length === 1; })), "기간 이름이 한 줄이다");
      const buy = p.locator('[data-score-group="SYN-A|buy"]');
      assert.match(await buy.locator("summary").innerText(), /매수 2건[\s\S]*−5\.0%p[\s\S]*가장 나쁜 결과 −20\.0%p/);
      await buy.locator("summary").click();
      assert.equal(await buy.locator(".bars li").count(), 2);
      await shot("score");

      await p.goto(o + "/log.html#/assets");
      const income = p.locator('[data-extra="income"]'), tax = p.locator('[data-extra="tax"]');
      await income.locator("> summary").click();
      await income.locator(".inc").waitFor();
      assert.equal(await income.locator(".inc-plot > span").count(), 17);
      await tax.locator("> summary").click();
      await tax.locator(".tax-h").first().waitFor();
      assert.match(await tax.innerText(), /\+4,500,000원[\s\S]*440,000원/);
      await shot("assets");
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
});
