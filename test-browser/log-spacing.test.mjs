import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

test("기록 범위 버튼은 같은 행·높이, 날짜는 아래 구분선 하나", {timeout: 120000}, async () => {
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
        const [a,b] = [...document.querySelectorAll(".log-scope button")].map(e=>e.getBoundingClientRect());
        const d = document.querySelector(".log-scope-detail").getBoundingClientRect();
        const day = document.querySelector("#run-results .day");
        const h = day.querySelector("h2"), row = day.querySelector(".rr");
        return {aY:a.y,bY:b.y,aH:a.height,bH:b.height,aR:a.right,bL:b.left,detailTop:d.top,buttonBottom:b.bottom,dayTop:getComputedStyle(day).borderTopWidth,headingTop:getComputedStyle(h).borderTopWidth,headingBottom:getComputedStyle(h).borderBottomWidth,rowTop:getComputedStyle(row).borderTopWidth};
      });
      assert.ok(Math.abs(g.aY-g.bY)<1 && Math.abs(g.aH-g.bH)<1 && g.aH>=44, JSON.stringify(g));
      assert.ok(g.aR<=g.bL && g.detailTop>=g.buttonBottom, JSON.stringify(g));
      assert.equal(g.dayTop,"0px");
      assert.equal(g.headingTop,"0px");
      assert.equal(g.headingBottom,"1px");
      assert.equal(g.rowTop,"0px");
    }
    await page.locator('[data-scope="asset"]').click();
    assert.equal(await page.locator('[data-scope="asset"]').getAttribute("aria-pressed"),"true");
    await page.locator('[data-scope="all"]').click();
    assert.equal(await page.locator('[data-scope="all"]').getAttribute("aria-pressed"),"true");
  } finally { await ctx?.close(); await browser?.close(); await server.close(); }
});
