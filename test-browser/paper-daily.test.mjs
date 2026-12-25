// 종이 화면을 매일 볼 때 거슬리던 것들: 도크 틈, 네 탭의 왼쪽 끝, 남은 둥근 모서리, 되풀이한 수집 시각, 툭 접히는 칸.
import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

async function stage(run, { reduced = "no-preference", width = 393 } = {}) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const ctx = await browser.newContext({ viewport: { width, height: 852 }, isMobile: true, hasTouch: true, reducedMotion: reduced });
    await mockProduction(ctx, origin, { expanded: true, long: true, fullRoutes: true, f3Orders: true });
    await ctx.addInitScript(() => localStorage.setItem("sa:theme", "editorial"));
    const p = await ctx.newPage(), errors = [];
    p.on("pageerror", e => errors.push(String(e)));
    await p.goto(origin + "/log.html#/assets");
    await p.locator("[data-actual-total]").waitFor();
    await run(p);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}

for (const width of [320, 393]) test(`기간 도크와 아래 탭 사이로 본문이 잘려 비치지 않는다 (${width}px)`, { timeout: 45000 }, () => stage(async p => {
  const gap = await p.evaluate(() => {
    const dock = document.querySelector(".period-dock"), r = dock.getBoundingClientRect(), tab = document.querySelector("#tabbar").getBoundingClientRect();
    const spread = getComputedStyle(dock).boxShadow.split(/,(?![^(]*\))/).map(s => s.match(/(-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px/)?.slice(1).map(Number)).filter(Boolean).find(([, , blur, grow]) => !blur && grow > 1);
    return { hole: tab.top - r.bottom, cover: spread ? spread[1] + spread[3] : 0, side: r.left - (spread?.[3] ?? 0) };
  });
  assert.ok(gap.cover >= gap.hole - .5 && gap.side <= .5, JSON.stringify(gap));
}, { width }));

test("네 탭의 글과 카드가 머리글과 같은 왼쪽 끝에서 시작하고 종이에는 둥근 상자가 남지 않는다", { timeout: 60000 }, () => stage(async p => {
  for (const [tab, ready, edges] of [["assets", ".asset-header", ".asset-scope, [data-actual-total], .hold, .ln-inspect"], ["today", ".today-page", ".today-sentence, .today-page .panel:not(.today-actions), .today-action-details"], ["sise", ".selected-price", "#root .stage, #root .w-group"], ["log", ".rr", ".log-intro h1, #run-results h2, #run-results .panel.rows"]]) {
    await p.locator(`#tabbar [data-tab=${tab}]`).click();
    await p.locator(ready).first().waitFor();
    const out = await p.evaluate(edges => {
      const edge = document.querySelector("#sync").getBoundingClientRect().left;
      const seen = [...document.querySelectorAll(edges)].filter(e => e.getClientRects().length);
      const round = [...document.querySelectorAll("#view *, #root *, .period-dock *")].filter(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 40 && r.height > 24 && c.opacity !== "0" && parseFloat(c.borderTopLeftRadius) > 1 && !e.closest(".chart-host") && (c.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(c.borderTopWidth) || c.boxShadow !== "none"); });
      return { count: seen.length, off: seen.map(e => [e.className, Math.round((e.getBoundingClientRect().left - edge) * 10) / 10]).filter(([, d]) => Math.abs(d) > .6), round: round.map(e => e.className) };
    }, edges);
    assert.ok(out.count, tab);
    assert.deepEqual([out.off, out.round], [[], []], tab);
  }
}));

test("설정·수집 상세·계좌 비교는 높이로 이어지고 동작 줄이기에서는 바로 바뀐다", { timeout: 60000 }, async () => {
  for (const reduced of ["no-preference", "reduce"]) await stage(async p => {
    for (const [button, box] of [["[data-dock-more]", "[data-dock-settings]"], ["#sync-open", "#sync-detail"], ["[data-asset-compare] summary", "[data-asset-compare]"]]) {
      const steps = await p.evaluate(async ([button, box]) => {
        const el = document.querySelector(box), h = () => el.getClientRects().length ? el.getBoundingClientRect().height : 0;
        // 느린 기기는 240ms 사이에 한두 장만 그릴 수 있다. 그려진 장수가 아니라 움직임 자체를 네 시점에 세워 높이를 잰다.
        const run = async () => {
          const a = h(); document.querySelector(button).click();
          const moves = el.getAnimations().filter(m => m.effect.getKeyframes().some(k => "height" in k)), all = [];
          for (const m of moves) m.pause();
          for (const t of moves.length ? [.1, .3, .5, .7] : []) { for (const m of moves) m.currentTime = m.effect.getTiming().duration * t; all.push(h()); }
          for (const m of moves) m.finish();
          await Promise.all(moves.map(m => m.finished)); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
          const b = h();
          return { a, b, between: new Set(all.filter(x => Math.min(a, b) + 1 < x && x < Math.max(a, b) - 1).map(Math.round)).size };
        };
        const open = await run(), shut = await run();
        return { open, shut, inert: el.inert === true };
      }, [button, box]);
      assert.ok(steps.open.b > steps.open.a && Math.abs(steps.shut.b - steps.open.a) < 1 && !steps.inert, JSON.stringify([box, steps]));
      for (const way of ["open", "shut"]) assert.equal(steps[way].between >= 2, reduced === "no-preference", JSON.stringify([box, way, steps[way]]));
    }
  }, { reduced });
});
