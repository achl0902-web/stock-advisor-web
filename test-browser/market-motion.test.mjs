import assert from "node:assert/strict";
import test from "node:test";
import { withSite, pageErrors } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { marketWires } from "../test/fixtures/market-heatmap.mjs";

const NOW = "2026-12-17T01:00:00Z";

async function market(body) {
  await withSite(async (browser, origin) => {
    const context = await browser.newContext({ viewport: { width:390, height:844 }, isMobile:true,
      hasTouch:true, reducedMotion:"no-preference" });
    const io = await mockProduction(context, origin, { expanded:true, fullRoutes:true, f3Orders:true, f3History:true,
      fixedTime:NOW, connected:true, marketHeatmap:marketWires({
        kr: { tradeDate:"2026-12-17", session:"open", collectedAt:"2026-12-17T00:59:00Z" },
      }), onPublish: snap => { snap.watch[0].last = 171; } });
    const page = await context.newPage(), errors = pageErrors(page);
    page.setDefaultTimeout(10_000);
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(origin + "/log.html#/market");
    await page.locator(".selected-price").waitFor();
    await body(page, io);
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
  });
}

test("캔들과 종가선은 같은 모바일 차트에서 시세·조회일을 보존하고 동작 줄이기를 따른다", {timeout:50_000}, () =>
  market(async (page, io) => {
    const host = page.locator(".chart-host"), quote = page.locator(".selected-quote");
    await page.locator(".w-row").filter({hasText:"Synthetic A"}).click();
    await host.locator("canvas").first().waitFor();
    await page.waitForFunction(() => document.querySelector(".chart-host .fnc-legend")?.innerText.includes("Synthetic A"));
    const beforeQuote = await quote.innerText();
    await page.locator(".fnc-btn-tools").click();
    const candles = page.locator('.fnc-tools-seg [data-type="candles"]');
    const line = page.locator('.fnc-tools-seg [data-type="line"]');
    assert.equal(await candles.getAttribute("aria-checked"), "true");
    await host.evaluate(el => {
      window.closeMorphTrace = [];
      new MutationObserver(() => { if (el.dataset.closeMorph) window.closeMorphTrace.push(el.dataset.closeMorph); })
        .observe(el, { attributes:true, attributeFilter:["data-close-morph"] });
    });
    const requests = () => io.seen.filter(row => /^git\/blobs\//.test(row.path)).length;
    const reads = requests();
    await line.click();
    assert.equal(await line.getAttribute("aria-checked"), "true");
    await page.waitForFunction(() => window.closeMorphTrace.includes("line"));
    await page.locator(".chart-host[data-close-morph]").waitFor({state:"detached"});
    assert.equal(await quote.innerText(), beforeQuote);
    assert.equal(requests(), reads, "same cached bars both ways");
    await page.emulateMedia({ reducedMotion:"reduce" });
    await candles.click();
    assert.equal(await candles.getAttribute("aria-checked"), "true");
    assert.equal(await host.getAttribute("data-close-morph"), null);
    assert.deepEqual(await page.evaluate(() => [...new Set(window.closeMorphTrace)]), ["line"]);
    assert.equal(await quote.innerText(), beforeQuote);
  }));

