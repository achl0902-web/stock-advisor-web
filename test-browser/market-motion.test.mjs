import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { marketWires } from "../test/fixtures/market-heatmap.mjs";

const NOW = "2026-12-17T01:00:00Z";

async function market(body) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width:390, height:844 }, isMobile:true,
      hasTouch:true, reducedMotion:"no-preference" });
    const io = await mockProduction(context, origin, { expanded:true, fullRoutes:true, f3Orders:true, f3History:true,
      fixedTime:NOW, connected:true, marketHeatmap:marketWires({
        kr: { tradeDate:"2026-12-17", session:"open", collectedAt:"2026-12-17T00:59:00Z" },
      }), onPublish: snap => { snap.watch[0].last = 171; } });
    const errors = [], page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(10_000);
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(origin + "/log.html#/market");
    await page.locator(".selected-price").waitFor();
    await body(page, io);
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
  } finally { await browser.close(); await server.close(); }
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

test("시장 갱신 캡슐은 새 게시의 실제 시세 반영만 완료로 처리한다", {timeout:50_000}, () =>
  market(async (page, io) => {
    const price = page.locator(".selected-price b");
    await page.locator(".w-row").filter({hasText:"Synthetic A"}).click();
    const button = page.getByRole("button", {name:"새로 불러오기", exact:true});
    const capsule = page.locator(".refresh-capsule");
    const width = () => capsule.evaluate(el => el.getBoundingClientRect().width);
    const initialWidth = await width();
    await button.click();
    await page.locator('.refresh-capsule[data-refresh-mode="pending"]').waitFor();
    assert.match(await capsule.innerText(), /갱신 중/);
    assert.ok(Math.abs(await width()-initialWidth) <= 1, "iPhone: pending must not push the header to another line");
    assert.doesNotMatch(await capsule.innerText(), /완료/);
    await page.waitForFunction(() => document.querySelector(".selected-price b")?.innerText.includes("171"));
    await page.waitForFunction(() => document.querySelector(".refresh-publication")?.innerText.includes("시세판·평가손익 갱신 완료"));
    assert.match(await price.innerText(), /171/);
    assert.ok(Math.abs(await width()-initialWidth) <= 1, "published marker must not change button width");
    assert.equal(io.dispatched.length, 1);
  }));

test("시장 갱신이 막히면 상태 캡슐이 이전 값을 그대로 보이며 동작 줄이기는 정적이다", {timeout:50_000}, () =>
  market(async (page, io) => {
    await page.emulateMedia({reducedMotion:"reduce"});
    const price = page.locator(".selected-price b"), beforePrice = await price.innerText();
    io.failNext({path:"actions/workflows/publish.yml/dispatches", status:403});
    await page.getByRole("button", {name:"새로 불러오기", exact:true}).click();
    const warning = page.locator('.refresh-capsule[data-refresh-mode="warning"]');
    await warning.waitFor();
    assert.equal(await warning.getAttribute("title"), "갱신 미확인");
    assert.match(await warning.innerText(), /새로 불러오기/);
    assert.match(await page.locator(".refresh-publication").innerText(), /기존 데이터를 유지합니다/);
    assert.equal(await price.innerText(), beforePrice);
    assert.equal(await warning.evaluate(el => el.getAnimations({subtree:true}).length), 0);
    assert.equal(io.dispatched.length, 0);
  }));
