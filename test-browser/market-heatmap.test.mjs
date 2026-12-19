import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { addHeatmap } from "../test/fixtures/heatmap.mjs";
import { marketWires } from "../test/fixtures/market-heatmap.mjs";

// 2026-12-17 10:00 KST: 국내 장중, 미국 장 마감 뒤. 국내 자료는 전날 종가라 오래됐다.
const NOW = "2026-12-17T01:00:00Z";

async function market(run, { family = false, width = 390, wires = marketWires(), reducedMotion = "reduce" } = {}) {
  const browser = await launchBrowser(), server = await serveDemo(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 761,
      hasTouch: width < 761, reducedMotion });
    const io = await mockProduction(context, origin, { expanded: true, f3History: true, fixedTime: NOW,
      share: family, connected: !family, marketHeatmap: wires, configureBoard: board => addHeatmap(board, "ok") });
    const p = await context.newPage(), errors = [];
    p.on("pageerror", e => errors.push(e.message));
    p.setDefaultTimeout(10_000);
    await p.clock.setFixedTime(new Date(NOW));
    await p.goto(origin + (family ? "/index.html?view=family#market" : "/log.html#/market"));
    if (width < 761) await p.getByRole("tab", { name: "히트맵" }).click();
    const h = p.locator(".heat");
    await h.waitFor();
    await run(p, h, io);
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
  } finally {
    await browser.close();
    await server.close();
  }
}

const choose = (h, name) => h.getByRole("group", { name: "지수 선택" }).getByRole("button", { name, exact: true }).click();
async function focused(p, target) {
  await target.waitFor();
  await p.waitForFunction(el => el === document.activeElement, await target.elementHandle());
}

test("네 지수 모두 수집 자료로 히트맵·등락 수·수집 시각을 보이고 오래된 장중 자료는 갱신을 요청한다", { timeout: 90_000 }, () =>
  market(async (p, h, io) => {
    const wires = marketWires();
    const expected = {
      "코스피 200": ["KR", "kospi200", "12.16 정규장 자료 · 오늘 장중 자료 미수신"],
      "코스닥 150": ["KR", "kosdaq150", "12.16 정규장 자료 · 오늘 장중 자료 미수신"],
      "S&P 500": ["US", "sp500", "12.16 종가 기준 · 장 마감"],
      "나스닥 100": ["US", "nasdaq100", "12.16 종가 기준 · 장 마감"],
    };
    for (const [name, [region, id, note]] of Object.entries(expected)) {
      await choose(h, name);
      const ix = wires[region].indexes[id];
      await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
      assert.equal(await h.locator(".heat-nested .nested-stock").count(), ix.total);
      const counts = await h.locator(".heat-breadth:not(.heat-scope-breadth) .heat-counts b").allTextContents();
      assert.deepEqual(counts.map(Number), [ix.counts.down, ix.counts.flat, ix.counts.up]);
      assert.match(await h.locator(".market-heat-summary").innerText(), new RegExp(`수집 ${ix.quoted}/${ix.total}종목`));
      assert.equal(await h.locator(".heat-caption").innerText(), note);
      assert.equal(await h.getByRole("heading", { name: "시장 히트맵", exact: true }).count(), 1);
    }
    // 국내 장중인데 자료가 전날 종가 → 개인 보기에서 Runner 갱신(시세판·국내·미국)을 한 번 요청한다.
    await p.waitForFunction(() => true);
    assert.deepEqual(io.dispatched, [{ ref: "main", inputs: { target: "refresh" } }]);
  }));

test("섹터 확대·종목 차트 연결과 복귀, 정보 버튼", { timeout: 90_000 }, () =>
  market(async (p, h) => {
    await choose(h, "S&P 500");
    const sector = h.locator(".heat-map .nested-sector").filter({ hasText: "정보기술" }).first();
    await sector.focus();
    await p.keyboard.press("Enter");
    await focused(p, h.locator(".heat-detail button"));
    assert.match(await h.locator(".heat-detail h3").innerText(), /^정보기술/);
    // 세부 산업 선택 → 종목 단계
    await h.locator(".nested-industries button").filter({ hasText: "Semiconductors" }).click();
    const row = h.locator('.heat-index-list button[data-chart="SIM01"]');
    await row.focus();
    await p.keyboard.press("Enter");
    await focused(p, p.locator(".heat-return"));
    await p.locator(".chart-host canvas").first().waitFor();
    assert.ok((await p.locator(".stage .selected-quote").innerText()).includes("SIM01"));
    await p.locator(".heat-return").click();
    await focused(p, row);
    await p.keyboard.press("Escape");
    await p.keyboard.press("Escape");
    await focused(p, sector);
    const info = h.getByRole("button", { name: "히트맵 정보" });
    await info.click();
    const basis = await h.locator(".heat-index-basis").innerText();
    assert.match(basis, /합성 공급자/);
    assert.match(basis, /시가총액 비례/);
    assert.match(basis, /구성 50종목/);
  }));

test("가족 보기도 같은 네 지수 히트맵을 읽기만 한다", { timeout: 90_000 }, () =>
  market(async (p, h, io) => {
    for (const name of ["코스피 200", "나스닥 100"]) {
      await choose(h, name);
      await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
      assert.ok(await h.locator(".heat-nested .nested-stock").count() > 0);
    }
    assert.deepEqual(io.dispatched, []);
    assert.ok(io.seen.every(r => ["GET", "OPTIONS"].includes(r.method)));
    assert.ok(io.seen.some(r => r.path === "contents/heatmap-us.json"));
  }, { family: true }));

test("장중 최신 자료는 시각만, 오래된 장중 자료는 경고로 구분한다", { timeout: 60_000 }, () =>
  market(async (p, h, io) => {
    await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
    assert.equal(await h.locator(".heat-caption").innerText(), "장중 · 09:55 KST 수집");
    assert.equal(await h.locator(".heat-caption.heat-warning").count(), 0);
    assert.deepEqual(io.dispatched, []);
  }, { wires: marketWires({ kr: { collectedAt: "2026-12-17T00:55:00Z", tradeDate: "2026-12-17", session: "open" } }) }));

test("시세 없는 종목은 사선 타일로 남고 수집 수에서 빠진다", { timeout: 60_000 }, () =>
  market(async (p, h) => {
    await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
    assert.equal(await h.locator(".nested-stock.is-missing").count(), 1);
    assert.match(await h.locator(".market-heat-summary").innerText(), /수집 39\/40종목/);
  }, { wires: marketWires({ kr: { missing: ["900005"] } }) }));

test("히트맵 섹터 포털·시장 폭 리본은 초점과 실제 수치를 보존하고 동작 줄이기를 따른다", { timeout: 90_000 }, () =>
  market(async (p, h) => {
    await p.evaluate(() => {
      const animate = Element.prototype.animate;
      window.heatMotionEvidence = [];
      Element.prototype.animate = function (frames, options) {
        if (this.matches(".heat-nested, .nested-box")) {
          window.heatMotionEvidence.push({ target: this.className, from: frames[0].transform, origin: frames[0].transformOrigin });
        }
        return animate.call(this, frames, options);
      };
      document.addEventListener("transitionrun", event => {
        if (event.target.matches(".heat-rail i") && event.propertyName === "width") {
          window.heatMotionEvidence.push({ target: "ribbon" });
        }
      });
    });
    await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
    await choose(h, "S&P 500");
    const ix = marketWires().US.indexes.sp500;
    assert.deepEqual(await h.locator(".heat-breadth .heat-counts b").allTextContents(),
      [ix.counts.down, ix.counts.flat, ix.counts.up].map(String));
    await p.waitForFunction(() => window.heatMotionEvidence.some(e => e.target === "ribbon"));
    const sector = h.locator(".heat-map .nested-sector").filter({ hasText: "정보기술" }).first();
    await sector.focus();
    await p.keyboard.press("Enter");
    await focused(p, h.locator(".heat-detail button"));
    await p.waitForFunction(() => window.heatMotionEvidence.some(e =>
      e.target.includes("heat-nested") && /^translate/.test(e.from) && e.origin === "0 0"
    ));
    await p.keyboard.press("Escape");
    await focused(p, sector);
    await p.waitForFunction(() => window.heatMotionEvidence.some(e => e.target === "nested-box"));
    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await h.locator(".heat-rail i").first().evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    await p.evaluate(() => { window.heatMotionEvidence.length = 0; });
    await p.keyboard.press("Enter");
    await focused(p, h.locator(".heat-detail button"));
    await p.keyboard.press("Escape");
    await focused(p, sector);
    assert.deepEqual(await p.evaluate(() => window.heatMotionEvidence), []);
  }, { reducedMotion: "no-preference" }));
