import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { addHeatmap } from "../test/fixtures/heatmap.mjs";
import { holidayWires, marketWires } from "../test/fixtures/market-heatmap.mjs";
import { palettes } from "../test/fixtures/palettes.mjs";

// 2026-12-17 10:00 KST: 국내 장중, 미국 장 마감 뒤. 국내 자료는 전날 종가라 오래됐다.
const NOW = "2026-12-17T01:00:00Z";

async function market(run, { family = false, width = 390, wires = marketWires(), reducedMotion = "reduce", now = NOW } = {}) {
  const browser = await launchBrowser(), server = await serveDemo(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 761,
      hasTouch: width < 761, reducedMotion });
    const io = await mockProduction(context, origin, { expanded: true, f3History: true, fixedTime: now,
      share: family, connected: !family, marketHeatmap: wires, configureBoard: board => addHeatmap(board, "ok") });
    const p = await context.newPage(), errors = [];
    p.on("pageerror", e => errors.push(e.message));
    p.setDefaultTimeout(10_000);
    await p.clock.setFixedTime(new Date(now));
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
    assert.match(await h.locator(".heat-scope-cap").innerText(), /참고 시총 확인 19\/20종목/);
    // 세부 산업 선택 → 종목 단계
    await h.locator(".nested-industries button").filter({ hasText: "Semiconductors" }).click();
    assert.match(await h.locator(".heat-scope-cap").innerText(), /참고 시총 확인 9\/10종목/);
    assert.match(await h.locator('.nested-stock[data-symbol="SIM01"]').getAttribute("title"), /시총 미확인\(지수 최소 시총 면적\)/);
    const row = h.locator('.heat-index-list button[data-chart="SIM01"]');
    assert.match(await row.innerText(), /시총 미확인/);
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
    assert.match(basis, /참고 시총 확인 49\/50종목/);
    assert.match(basis, /등락률 집계 대상 참고 시총 확인 49\/50종목/);
  }, { wires: (() => {
    const wires = marketWires();
    wires.US.securities["US:SIM01"].cap = null;
    return wires;
  })() }));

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


test("면적과 색 설명: 지도를 바꾸지 않고 동일 면적 대체를 명시하며 키보드와 동작 줄이기를 지원한다", { timeout: 90_000 }, () =>
  market(async (p, h, io) => {
    const map = h.locator(".heat-nested");
    const readGeometry = () => h.locator(".nested-stock").evaluateAll(els =>
      els.map(e => [e.dataset.symbol, e.getAttribute("style")]));
    await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
    assert.equal(await map.getAttribute("data-area"), "cap");
    const positions = await readGeometry(), reads = io.seen.length;
    const counts = await h.locator(".heat-breadth .heat-counts b").allTextContents();
    const button = h.getByRole("button", { name: "히트맵 정보" });
    const panel = h.getByRole("region", { name: "히트맵 데이터 기준과 출처" });
    await button.focus();
    await p.keyboard.press("Enter");
    assert.equal(await button.getAttribute("aria-expanded"), "true");
    const area = panel.locator('[data-meaning="area"]'), color = panel.locator('[data-meaning="color"]');
    assert.match(await area.innerText(), /면적 · 시가총액 비례\s+합성 시가총액/);
    assert.match(await color.innerText(), /색 · 종목 등락률\s+하락 · 보합 · 상승/);
    assert.match(await area.evaluate(e => getComputedStyle(e).animationName), /heat-meaning-in/);
    assert.deepEqual(await readGeometry(), positions);
    assert.deepEqual(await h.locator(".heat-breadth .heat-counts b").allTextContents(), counts);
    assert.equal(io.seen.length, reads);

    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await area.evaluate(e => getComputedStyle(e).animationName), "none");
    for (const palette of palettes) {
      await p.evaluate(theme => window.saTheme.set(theme), palette);
      assert.equal(await p.locator("html").getAttribute("data-palette"), palette);
      for (const key of [area, color]) {
        assert.ok(await key.evaluate(e => e.scrollWidth <= e.clientWidth + 1), palette);
      }
    }

    // A partial index uses the existing floor; a missing quote must not
    // count towards breadth or look like zero return.
    await choose(h, "나스닥 100");
    assert.equal(await map.getAttribute("data-area"), "cap");
    assert.match(await area.innerText(), /면적 · 시가총액 비례.*합성 시가총액.*시총을 모르는 종목은 지수 내 가장 작은 시총과 같은 크기/s);
    assert.match(await color.innerText(), /종목 등락률/);
    assert.match(await area.innerText(), /참고 시총 확인 19\/20종목/);
    assert.match(await panel.innerText(), /등락률 집계 대상 참고 시총 확인 19\/19종목/);
    assert.equal(await h.locator(".nested-stock.is-missing").count(), 1);
    assert.equal((await h.locator(".heat-breadth .heat-counts b").allTextContents()).map(Number).reduce((a,b)=>a+b,0), 19);
    await choose(h, "코스닥 150");
    assert.match(await area.innerText(), /면적 · 동일 면적\s+시총 비중 없이 종목별 면적을 같게 표시합니다/);
    assert.match(await area.innerText(), /참고 시총 확인 0\/30종목/);
    assert.match(await panel.innerText(), /섹터·지수 등락률: 동일가중 평균/);
    assert.equal(await h.locator(".nested-stock").count(), 30);
    await button.focus();
    await p.keyboard.press("Escape");
    assert.equal(await button.getAttribute("aria-expanded"), "false");
    assert.equal(await panel.count(), 0);
    await focused(p, button);
    await button.tap();
    assert.equal(await button.getAttribute("aria-expanded"), "true");
  }, { width: 320, reducedMotion: "no-preference", wires: (() => {
    const wires = marketWires({
      kr: { collectedAt: "2026-12-17T00:55:00Z", tradeDate: "2026-12-17", session: "open" },
      us: { missing: ["NC0"] },
    });
    for (const id of wires.KR.indexes.kosdaq150.members) wires.KR.securities[id].cap = null;
    return wires;
  })() }));


test("공식 달력에서 확인된 두 시장 휴장일에는 이전 종가·지도 유지, 장중 미수신과 자동 요청 없음",
  { timeout: 90_000 }, async () => {
    for (const date of ["2026-12-25", "2027-01-01"]) {
      for (const [index, hour] of [["코스피 200", "01:00"], ["S&P 500", "16:00"]]) {
        await market(async (p, h, io) => {
          await choose(h, index);
          await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
          assert.match(await h.locator(".heat-caption").innerText(), /종가 기준 · 휴장$/);
          assert.equal(await h.locator(".heat-caption.heat-warning").count(), 0);
          assert.ok(await h.locator(".nested-stock").count() > 0);
          assert.deepEqual(io.dispatched, []);
        }, { now: date + "T" + hour + ":00Z", wires: holidayWires(date) });
      }
    }
  });

test("이전 형식은 마지막 데이터를 남기고 장 상태를 단정하거나 자동 요청하지 않는다",
  { timeout: 60_000 }, () => {
    const wires = marketWires();
    for (const wire of Object.values(wires)) delete wire.regular_calendar;
    return market(async (p, h, io) => {
      await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
      assert.match(await h.locator(".heat-caption").innerText(), /종가 기준 · 현재 장 상태 미확인$/);
      assert.equal(await h.locator(".heat-caption.heat-warning").count(), 0);
      assert.ok(await h.locator(".nested-stock").count() > 0);
      assert.deepEqual(io.dispatched, []);
      const manual = p.getByRole("button", { name: "새로 불러오기", exact: true });
      assert.equal(await manual.isEnabled(), true);
    }, { wires });
  });
