import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

test("해도: 좁고 낮은 화면에서도 마지막 테마에 키보드로 닿고, 계좌·시장 이동 후에도 선택이 남는다", { timeout: 45000 }, async () => {
  const server = await serveDemo(), origin = new URL(server.url).origin, browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: "reduce" });
    await mockProduction(ctx, origin, { fullRoutes: true, expanded: true, long: true, f3Orders: true });
    const p = await ctx.newPage();
    await p.goto(origin + "/log.html#/assets");
    const total = p.locator(".asset-header .total");
    const value = await total.innerText();
    const picker = p.locator(".theme-btn:visible"), chosen = p.locator('.theme-menu:visible [data-palette="chartroom"]');
    const reachable = () => chosen.evaluate(b => {
      const { left, right, top, bottom, height } = b.getBoundingClientRect();
      return document.activeElement === b && left >= 0 && right <= innerWidth && top >= 0 &&
        bottom <= innerHeight && height >= 44 && b.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2));
    });
    assert.equal(await p.locator("html").getAttribute("data-palette"), "graphite");
    await picker.press("Enter");
    await p.keyboard.press("ArrowUp");
    await chosen.waitFor();
    assert.ok(await reachable());
    await p.keyboard.press("Enter");
    assert.equal(await p.locator("html").getAttribute("data-palette"), "chartroom");
    assert.equal(await total.innerText(), value);
    assert.ok(await picker.evaluate(b => b === document.activeElement));
    await p.locator('[data-tab="sise"]').click();
    await p.locator("#root .w-row").first().waitFor();
    await p.setViewportSize({ width: 740, height: 320 });
    await picker.press("Enter");
    assert.equal(await chosen.getAttribute("aria-checked"), "true");
    assert.ok(await reachable());
    await p.keyboard.press("Escape");
    assert.ok(await picker.evaluate(b => b === document.activeElement));
    await p.reload();
    assert.equal(await p.locator("html").getAttribute("data-palette"), "chartroom");
  } finally { await browser.close(); await server.close(); }
});
