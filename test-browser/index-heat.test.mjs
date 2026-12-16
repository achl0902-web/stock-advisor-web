import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { addIndexPreview, indexBoardFiles, indexDemoTime } from "../test/fixtures/index-preview.mjs";
import { palettes } from "../test/fixtures/palettes.mjs";

const fixture = JSON.parse(readFileSync(new URL("../test/fixtures/index-heat-wire.json", import.meta.url)));
async function market(width, work, { family = false, wire = true, adjust = () => {} } = {}) {
  const server = await serveDemo(), origin = new URL(server.url).origin, browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 761,
      hasTouch: width < 761, reducedMotion: "reduce" });
    if (wire) await context.addInitScript(() => localStorage.setItem("sa:index-heatmap:v1",
      JSON.stringify({ owner: "synthetic", repo: "synthetic", enabled: true })));
    const io = await mockProduction(context, origin, { expanded: true, f3History: true,
      fixedTime: indexDemoTime, share: family, connected: !family, configureBoard(board) {
        const snap = addIndexPreview(board, wire ? fixture : null);
        adjust(snap);
        indexBoardFiles(board);
      } });
    if (family) await context.route("https://api.github.com/repos/achl0902-web/stock-advisor", route => {
      const headers={"access-control-allow-origin":origin,"access-control-allow-headers":"authorization,accept","access-control-allow-methods":"GET,OPTIONS"};
      if (route.request().method() === "OPTIONS") return route.fulfill({status:204,headers});
      assert.equal(route.request().method(),"GET");
      assert.equal(route.request().headers().authorization,"Bearer SHARE_CANARY_TOKEN");
      return route.fulfill({status:404,json:{message:"No production feed in this fixture"},headers});
    });
    const p = await context.newPage(), errors = [];
    p.on("pageerror", error => errors.push(error.message));
    p.setDefaultTimeout(10000);
    await p.clock.setFixedTime(new Date(indexDemoTime));
    await p.goto(origin + (family ? "/index.html?view=family#market" : "/log.html#/market"));
    if (width < 761) await p.getByRole("tab", { name: "히트맵" }).click();
    const h = p.locator(".heat");
    await h.waitFor();
    if (wire && !family) await h.getByRole("group", { name: "지수 선택" }).waitFor();
    await p.waitForLoadState("networkidle");
    await work(p, h, io);
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
    assert.ok(io.seen.every(r => ["GET", "OPTIONS"].includes(r.method)));
  } finally { await browser.close(); await server.close(); }
}

const choose = (h, name) => h.getByRole("button", { name, exact: true }).click();
async function focus(p, target) {
  await target.waitFor();
  await p.waitForFunction(el => el === document.activeElement, await target.elementHandle());
}
async function counts(h, expected) {
  const values = h.locator(".heat-breadth:not(.heat-scope-breadth) .heat-counts b");
  await values.first().waitFor();
  assert.deepEqual(await values.evaluateAll(a => a.map(e => +e.textContent.replaceAll(",", ""))), expected);
  const widths = await h.locator(".heat-breadth:not(.heat-scope-breadth) .heat-rail i")
    .evaluateAll(xs => xs.map(el => el.getBoundingClientRect().width));
  const total = expected.reduce((a, b) => a + b), outer = widths.reduce((a, b) => a + b);
  assert.equal(widths.length, 3);
  assert.ok(widths.every((width, i) => Math.abs(width / outer - expected[i] / total) < .001));
}

test("네 지수 각각: 지수 전환·유효 분모와 섹터→차트→복귀, 거래소 전체 수는 없음", { timeout: 90000 }, () =>
  market(390, async (p, h, io) => {
    const selector = h.getByRole("group", { name: "지수 선택", exact: true });
    assert.deepEqual(await selector.locator("button").allTextContents(), ["코스피 200", "코스닥 150", "S&P 500", "나스닥 100"]);
    const points = [
      ["나스닥 100", "기술", "SIM01", [1, 0, 1], "정규장 마감 검증", "2026-12-15 16:00 ET"],
      ["S&P 500", "기술", "SIM01", [0, 1, 1], "정규장 마감 검증", "2026-12-15 16:00 ET"],
      ["코스피 200", "반도체", "9SYN01.KS", [1, 0, 1], "정규장 장중 관측", "2026-12-16 11:59 KST"],
      ["코스닥 150", "바이오", "9KQ001.KQ", [0, 1, 1], "정규장 장중 관측", "2026-12-16 11:59 KST"],
    ];
    for (const [index, sector, sym, signs, session, observation] of points) {
      const before = io.seen.length;
      await choose(h, index);
      await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
      await counts(h, signs);
      const guide = h.getByRole("button",{name:"히트맵 정보"});
      if (await guide.getAttribute("aria-expanded") === "false") await guide.click();
      assert.match(await h.locator(".heat-index-basis").innerText(), new RegExp(session + ".*" + observation, "s"));
      assert.match(await h.locator(".heat-index-basis").innerText(), /구성 효력일 2026-12-01/);
      assert.equal(await h.getByRole("group", { name: "히트맵 보기" }).count(), 0);
      assert.equal(await h.locator(".heat-nested .nested-stock").count(), 2);
      const tile = h.locator(".heat-map .nested-sector").filter({ hasText: sector }).first();
      assert.match(await tile.getAttribute("aria-label"), new RegExp("^" + sector + " "));
      await tile.focus();
      await p.keyboard.press("Enter");
      await focus(p, h.locator(".heat-detail button"));
      const reads = io.seen.slice(before).filter(r => r.method === "GET");
      assert.equal(reads.length, index === "나스닥 100" ? 1 : 0);
      assert.ok(reads.every(r => io.feedBlobs.includes(r.path.slice("git/blobs/".length))),
        "only the newly opened region's existing board blob is loaded");
      const row = h.locator(".heat-index-list button").first();
      await row.focus();
      await p.keyboard.press("Enter");
      await focus(p, p.locator(".heat-return"));
      await p.locator(".chart-host canvas").first().waitFor();
      assert.ok((await p.locator(".stage .selected-quote").innerText()).includes(sym));
      await p.locator(".heat-return").click();
      await focus(p, row);
      await p.keyboard.press("Escape");
      await focus(p, tile);
      assert.equal(await selector.getByRole("button", { name: index, exact: true }).getAttribute("aria-pressed"), "true");
    }
    assert.equal(await h.getByText("거래소별 등락 분포", { exact: true }).count(), 0);
  }));

test("차트에서 회전해 원래 타일이 작아진 경우 같은 종목 목록으로 복귀한다", { timeout: 60000 }, () =>
  market(320, async (p, h, io) => {
    await choose(h, "코스피 200");
    await p.setViewportSize({ width: 1280, height: 780 });
    const tile = h.locator('.nested-stock button[data-chart="9SYN01.KS"]');
    await tile.waitFor();
    const before = io.seen.length;
    await h.locator('.nested-stock[data-symbol="9SYN02"] button').click();
    assert.match(await h.getByRole("status").innerText(), /연결된 차트가 없습니다/);
    assert.equal(io.seen.length, before, "no request for an unregistered chart");
    await tile.focus(); await p.keyboard.press("Enter");
    const back = p.locator(".heat-return");
    await focus(p, back);
    await p.setViewportSize({ width: 320, height: 568 });
    await tile.waitFor({ state: "detached" });
    await back.focus(); await p.keyboard.press("Enter");
    await focus(p, h.locator('.heat-index-list button[data-chart="9SYN01.KS"]'));
  }, { adjust(snap) {
    const [first, second] = snap.index_heatmap.indexes.kospi200.rows;
    first.weight = 10; second.weight = 90;
  } }));

test("503개 구성증권을 지수 범위 그대로 탐색하고 이력을 선조회하지 않는다", { timeout: 90000 }, () =>
  market(320, async (p, h, io) => {
    const before = io.seen.length;
    async function renderAfter(label, locator) {
      await h.getByRole("button", { name: label, exact: true }).evaluate(el => {
        el.addEventListener("click", () => { globalThis.indexPaintStart = performance.now(); },
          { capture: true, once: true });
      });
      await choose(h, label);
      await locator.waitFor();
      return p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() =>
        resolve(performance.now() - globalThis.indexPaintStart)))));
    }
    const sectorMs = await renderAfter("S&P 500", h.locator(".heat-map button").first());
    const small = h.locator(".nested-box[data-group='초소형 섹터']");
    assert.equal(await small.locator(".nested-stock").count(), 1, "preserve tiny areas without inflating them to buttons");
    assert.equal(await small.locator("button").count(), 0);
    const tiny = h.locator(".heat-list button").filter({ hasText: "초소형 섹터" });
    await tiny.focus(); await p.keyboard.press("Enter");
    await focus(p, h.locator(".heat-detail button"));
    assert.deepEqual(await h.locator(".heat-scope-breadth b").allTextContents(), ["0", "0", "1"]);
    await p.keyboard.press("Escape"); await focus(p, tiny);
    const ids = await h.locator(".nested-box .nested-stock").evaluateAll(a => a.map(x => x.dataset.symbol));
    assert.equal(ids.length, 502);
    assert.equal(new Set(ids).size, 502);
    assert.equal(await h.locator(".heat-mode").count(), 0);
    console.log("synthetic 503, 320px · combined click-to-render probe:", {
      nestedMs: Math.round(sectorMs), stockRects: ids.length,
    });
    assert.match(await h.locator(".market-heat-summary").innerText(), /수집 502\/503종목/);
    await h.getByRole("button",{name:"히트맵 정보"}).click();
    assert.match(await h.locator(".heat-index-basis").innerText(), /구성증권 503개.*시세 집계 502개.*시세 누락 1개/s);
    await h.getByRole("button",{name:"히트맵 정보"}).click();
    await counts(h, [0, 1, 501]);
    assert.equal(await h.locator(".heat-index-list li").count(), 24);
    const more = h.getByRole("button", { name: /더 보기/ });
    await more.click();
    assert.equal(await h.locator(".heat-index-list li").count(), 48);
    await h.getByRole("searchbox", { name: "구성증권 검색" }).fill("M0499");
    const row = h.locator(".heat-index-list li");
    assert.equal(await row.count(), 1);
    assert.match(await row.innerText(), /M0499.*차트 미확인/);
    assert.equal(await row.locator("button").isDisabled(), true);
    assert.equal(io.seen.length, before + 1, "only the staged US quote blob, no chart history");
    await h.getByRole("searchbox", { name: "구성증권 검색" }).fill("SIM01");
    await h.locator(".heat-index-list li button").click();
    await focus(p, p.locator(".heat-return"));
    await p.locator(".chart-host canvas").first().waitFor();
    assert.match(await p.locator(".stage .selected-quote").innerText(), /SIM01/);
  }, { adjust(snap) {
    const point = snap.index_heatmap.indexes.sp500;
    for (let n = 0; n < 500; n++) {
      const sym = "M" + String(n).padStart(4, "0");
      point.rows.push({ id: "US/XNYS/" + sym + "/USD", sym, market: "US", listing: "XNYS",
        name: "가상 구성 " + n, sector: n === 499 ? "초소형 섹터" : n % 3 ? "기술" : "금융",
        chg_pct: 1, weight: n === 499 ? .02 : n / 5 + 1 });
    }
    point.membership.instrument_count = 503;
    point.eligible = 502;
    point.counts.up = 501;
  } }));

test("320px 7테마에서도 무자료는 숫자 대신 보류하고, 다른 지수 선택과 근거를 유지", { timeout: 60000 }, () =>
  market(320, async (p, h) => {
    await choose(h, "코스피 200");
    await h.locator('.heat-index-canvas[data-state="unavailable"]').waitFor();
    assert.match(await h.locator(".heat-map-empty").innerText(), /코스피 200.*확인된 시세가 없어요/);
    assert.deepEqual(await h.locator(".heat-counts b").allTextContents(), ["—","—","—"]);
    await choose(h, "코스닥 150");
    await h.locator('.heat-index-canvas[data-state="ready"]').waitFor();
    await counts(h, [0, 1, 1]);
    const summary = h.getByRole("button", { name: "히트맵 정보", exact: true });
    await summary.focus(); await p.keyboard.press("Enter");
    assert.match(await h.locator(".heat-index-basis").innerText(), /다른 주식 클래스.*누락은 보합이 아닙니다/s);
    assert.match(await h.locator(".heat-index-basis").innerText(), /면적: 종목별 동일/);
    await p.keyboard.press("Escape"); await focus(p, summary);
    assert.equal(await summary.getAttribute("aria-expanded"), "false");
    for (const theme of palettes) {
      await p.evaluate(t => window.saTheme.set(t), theme);
      assert.ok(await h.locator(".heat-index-picker").evaluate(group => [...group.querySelectorAll("button")].every(el => {
        const d = el.getBoundingClientRect();
        return d.left >= -1 && d.right <= innerWidth + 1 && d.width >= 44 && d.height >= 44;
      })), theme);
    }
  }, { adjust(snap) {
    snap.index_heatmap.indexes.kospi200.membership.completeness = "proxy";
  } }));

test("옵션 미첨부 또는 가족 보기에서 새 구성증권 정보는 표시하지 않는다", { timeout: 60000 }, async () => {
  for (const opts of [{ wire: false }, { family: true }]) {
    await market(390, async (p,h) => {
      assert.equal(await h.getByRole("group", { name: "지수 선택" }).locator("button").count(), 4);
      await choose(h, "코스피 200");
      await h.locator('.heat-index-canvas[data-state="unavailable"]').waitFor();
      assert.deepEqual(await h.locator(".heat-counts b").allTextContents(), ["—","—","—"]);
      assert.equal(await h.locator(".heat-nested .nested-stock").count(),0);
      await choose(h, "S&P 500");
      await h.locator('.heat-index-canvas[data-state="pending_verification"]').waitFor();
      assert.equal(await h.getByRole("button",{name:/주요 종목|종목별|섹터별/}).count(),0);
    }, opts);
  }
});
