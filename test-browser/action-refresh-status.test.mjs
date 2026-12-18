import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { marketWires } from "../test/fixtures/market-heatmap.mjs";

const NOW = "2026-12-17T01:00:00Z";

async function setup(fn) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width:390, height:844 }, isMobile:true, hasTouch:true, reducedMotion:"reduce" });
    const wires = marketWires({ kr: { tradeDate:"2026-12-17", session:"open", collectedAt:"2026-12-17T00:59:00Z" } });
    const io = await mockProduction(context, origin, { expanded:true, fullRoutes:true, f3History:true, f3Orders:true,
      fixedTime:NOW, connected:true, marketHeatmap:wires,
      onPublish: snap => { snap.watch[0].last = 171; snap.macro[0].last = 1321; } });
    const errors = [], page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(15_000);
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(origin + "/log.html#/market");
    await page.locator(".selected-price b").waitFor();
    await fn({ page, io });
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
  } finally { await browser.close(); await server.close(); }
}

test("시장 불러오기: Runner에 refresh 한 번을 요청하고 새로 게시된 시세판·평가손익을 반영한다", { timeout:60_000 }, () =>
  setup(async ({ page, io }) => {
    await page.locator(".w-row").filter({ hasText:/Synthetic A/ }).click();
    const price = page.locator(".selected-price b"), before = await price.innerText();
    await page.getByRole("button", { name:"새로 불러오기", exact:true }).click();
    await page.waitForFunction(old => document.querySelector(".selected-price b")?.innerText !== old, before, { polling:250 });
    assert.match(await price.innerText(), /171/);
    assert.deepEqual(io.dispatched, [{ ref:"main", inputs:{ target:"refresh" } }]);
    const posts = io.seen.filter(x => x.method === "POST");
    assert.equal(posts.length, 1);
    // 같은 문서의 자산 화면도 같은 수집분을 쓴다.
    await page.locator("#tabbar a[data-tab=assets]").click();
    await page.locator(".asset-header [data-actual-total] [data-krw]").waitFor();
    assert.equal(await page.locator(".asset-header [data-actual-total] [data-krw]").getAttribute("data-krw"), "231");
    // 히트맵 게시를 아직 기다리는 동안 자산의 불러오기는 같은 작업에 합류하고 다시 요청하지 않는다.
    await page.locator("#refresh").click();
    await page.waitForTimeout(500);
    assert.equal(io.dispatched.length, 1);
  }));
