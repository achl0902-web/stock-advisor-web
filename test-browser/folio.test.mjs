// 같은 화면의 목차·행과 뒤로 복귀까지 실제 브라우저로 검증한다.
import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

for (const width of [390,1280]) test(`갈피 이동·종목 차트와 복귀 위치 (${width})`, { timeout:60000 }, async () => {
  const server = await serveDemo(), origin = new URL(server.url).origin, browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport:{width,height:780}, reducedMotion:"reduce", hasTouch:width<800, isMobile:width<800 });
    await mockProduction(ctx, origin, { expanded:true, fullRoutes:true, f3Records:true, f3Orders:true, long:true });
    const p = await ctx.newPage(), errors = [];
    p.on("pageerror", e => errors.push(e.message));
    await p.goto(origin + "/log.html#/assets");
    const index = p.getByRole("navigation",{name:"이 화면의 목차"});
    const holdings = index.getByRole("button",{name:"실제 보유"});
    await holdings.press("Enter");
    const row = p.locator(".hold-open").first();
    await p.waitForFunction(() => {
      const top = document.querySelector(".hold-open")?.getBoundingClientRect().top;
      return top > 44 && top < 560;
    }, null, {timeout:2500});
    const y = await row.evaluate(el => el.getBoundingClientRect().top);
    assert.ok(y > 44 && y < 560);
    assert.ok(await holdings.evaluate(el => el.getAttribute("aria-current") === "location"));
    assert.ok(await index.locator("button").evaluateAll(items => items.every(b => b.offsetHeight >= 44 && b.offsetWidth >= 44)));
    await row.press("Enter");
    await p.locator(".sheet [data-go=chart]").click();
    await p.locator("#root .chart-host canvas").first().waitFor();
    assert.equal(await index.count(),0);
    await p.goBack(); await row.waitFor();
    await p.waitForFunction(y => Math.abs(document.querySelector(".hold-open")?.getBoundingClientRect().top - y) <= 2,
      y, {timeout:2500});
    assert.ok(await row.evaluate(el => el === document.activeElement));
    assert.ok(Math.abs(await row.evaluate(el => el.getBoundingClientRect().top) - y) <= 2);
    await p.locator("[data-tab=today]").click();
    await index.getByRole("button",{name:"일정"}).click();
    await p.waitForFunction(() => document.querySelector(".today-events")?.getBoundingClientRect().top < innerHeight - 62,
      null, {timeout:2500});
    assert.ok(await p.locator(".today-events").evaluate(el => {
      const r=el.getBoundingClientRect();
      return r.top >= 44 && r.top < innerHeight - 62;
    }));
    assert.deepEqual(errors, []);
  } finally {await browser.close();await server.close();}
});
