import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

test("기록 범위 조작부와 설명이 겹치지 않고 날짜와 첫 기록을 읽을 수 있다", {timeout: 120000}, async () => {
  const server = await serveDemo();
  let browser, ctx;
  try {
    browser = await launchBrowser();
    ctx = await browser.newContext({ viewport: {width:390,height:844} });
    const origin = new URL(server.url).origin;
    await mockProduction(ctx, origin, {fullRoutes: true});
    const page = await ctx.newPage();
    await page.goto(origin + "/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    await page.locator('#tabbar a[data-tab="log"]').click();
    await page.locator(".log-scope").waitFor();
    await page.locator("#run-results .day h2").first().waitFor();
    for (const width of [320,390,430,1024]) {
      await page.setViewportSize({width,height:844});
      const g = await page.evaluate(() => {
        const rect = el => el.getBoundingClientRect().toJSON();
        const day = document.querySelector("#run-results .day");
        return {
          buttons: [...document.querySelectorAll(".log-scope button")].map(rect),
          detail: rect(document.querySelector(".log-scope-detail")),
          heading: rect(day.querySelector("h2")), row: rect(day.querySelector(".rr")),
        };
      });
      const [a, b] = g.buttons;
      for (const r of [a, b, g.detail, g.heading, g.row]) {
        assert.ok(r.left >= -1 && r.right <= width + 1 && r.height > 0 && r.width > 0, JSON.stringify(g));
      }
      assert.ok(a.height >= 44 && b.height >= 44);
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      assert.ok(g.detail.top >= Math.max(a.bottom, b.bottom));
      assert.ok(g.heading.bottom <= g.row.top && g.detail.bottom <= g.heading.top);
    }
    await page.locator('[data-scope="asset"]').click();
    assert.equal(await page.locator('[data-scope="asset"]').getAttribute("aria-pressed"),"true");
    await page.locator('[data-scope="all"]').click();
    assert.equal(await page.locator('[data-scope="all"]').getAttribute("aria-pressed"),"true");
  } finally { await ctx?.close(); await browser?.close(); await server.close(); }
});
