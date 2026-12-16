import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { heatTime, addHeatmap } from "../test/fixtures/heatmap.mjs";
import { palettes } from "../test/fixtures/palettes.mjs";

async function market(state, width, height, run, adjust = () => {}) {
  const browser = await launchBrowser(), server = await serveDemo(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 761,
      hasTouch: width < 761, reducedMotion: "reduce" });
    const io = await mockProduction(context, origin, { expanded: true, f3History: true, fixedTime: heatTime,
      configureBoard: board => adjust(addHeatmap(board, state)) });
    const p = await context.newPage(), errors = [];
    p.on("pageerror", e => errors.push(e.message));
    await p.clock.setFixedTime(new Date(heatTime));
    await p.goto(origin + "/log.html#/market");
    if (width < 761) await p.getByRole("tab", { name: "히트맵" }).click();
    const h = p.locator(".heat");
    await h.waitFor();
    await run(p, h);
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
    assert.ok(io.seen.every(r => ["GET", "OPTIONS"].includes(r.method)));
  } finally {
    await browser.close();
    await server.close();
  }
}
async function distribution(h, expected) {
  const numbers = h.locator(".heat-counts:visible b");
  await numbers.first().waitFor();
  assert.deepEqual(await numbers.evaluateAll(a => a.map(e => Number(e.textContent))), expected);
  const widths = await h.locator(".heat-rail:visible i").evaluateAll(a => a.map(e => e.getBoundingClientRect().width));
  const sum = a => a.reduce((s, n) => s + n, 0);
  assert.equal(widths.length, 3);
  assert.ok(widths.every((w, i) => Math.abs(w / sum(widths) - expected[i] / sum(expected)) < .001));
}
async function focused(p, element) {
  await element.waitFor();
  await p.waitForFunction(el => {
    const box = el.getBoundingClientRect();
    return document.activeElement === el &&
      el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  }, await element.elementHandle(), { timeout: 5000 });
}

test("시장 히트맵: 섹터 → 종목 → 차트 → 선택 위치 및 기존 종목별 지도", { timeout: 60000 }, () =>
  market("ok", 390, 844, async (p, h) => {
    await distribution(h, [18, 3, 19]);
    const semi = h.locator('.heat-map button[aria-label^="반도체"]');
    await semi.focus();
    await p.keyboard.press("Enter");
    await focused(p, h.locator(".heat-detail button"));
    await distribution(h, [2, 0, 9]);
    const stock = h.locator(".heat-list:visible button").first();
    await stock.focus();
    await p.keyboard.press("Enter");
    await focused(p, p.locator(".heat-return"));
    await p.locator(".chart-host canvas").first().waitFor();
    assert.match(await p.locator(".stage .selected-quote").innerText(), /노바반도체/);
    await p.locator(".heat-return").click();
    await focused(p, stock);
    await p.keyboard.press("Escape");
    await focused(p, semi);
    await h.locator(".heat-list button").filter({ hasText: "유틸리티" }).click();
    await distribution(h, [1, 0, 0]);
    await h.getByRole("button", { name: "코스피 주요 종목" }).click();
    await distribution(h, [11, 2, 19]);
    assert.equal(await h.locator(".heat-detail").count(), 0);
    await h.getByRole("button", { name: "종목별" }).click();
    const closeBreadth = h.getByRole("region", { name: "정규장 종가 등락 분포" });
    await distribution(closeBreadth, [11, 2, 19]);
    assert.equal(await closeBreadth.locator(".heat-guide").count(), 0);
    const svg = h.locator("svg").first();
    await svg.locator("g rect").first().click();
    assert.match(await p.locator(".stage .selected-quote").innerText(), /\.KS/);
    await p.locator(".heat-return").click();
    await focused(p, svg);
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("Enter");
    await focused(p, p.locator(".heat-return"));
  }));

test("작은 화면·가로·데스크톱과 모든 테마: 버튼 크기 및 확대 후 레이아웃", { timeout: 60000 }, () =>
  market("ok", 740, 320, async (p, h) => {
    const semi = h.locator('.heat-map button[aria-label^="반도체"]');
    await semi.evaluate(el => el.scrollIntoView({ block: "center" }));
    await semi.click();
    await focused(p, h.locator(".heat-detail button"));
    await p.keyboard.press("Escape");
    await focused(p, semi);
    const smaller = h.locator('.heat-map button[aria-label^="필수소비재"]');
    await smaller.click();
    await focused(p, h.locator(".heat-detail button"));
    await p.setViewportSize({ width: 320, height: 568 });
    await p.keyboard.press("Escape");
    await focused(p, h.locator(".heat-list button").filter({ hasText: "필수소비재" }));
    for (const [width, height] of [[320, 568], [1200, 800]]) {
      await p.setViewportSize({ width, height });
      await h.locator(".heat-map button").first().waitFor();
      for (const theme of palettes) {
        await p.evaluate(t => window.saTheme.set(t), theme);
        assert.equal(await h.evaluate(el => [...el.querySelectorAll("button, summary")].every(button => {
          const box = button.getBoundingClientRect();
          return box.width >= 44 && box.height >= 44 && box.left >= -1 && box.right <= innerWidth + 1;
        })), true, theme + " " + width);
      }
      assert.equal(await h.locator(".heat-list button").count(), 9);
      const clipped = await h.evaluate(async root => {
        const labels = [...root.querySelectorAll(".heat-tile-text > *")];
        for (const label of labels) label.style.fontSize = parseFloat(getComputedStyle(label).fontSize) * 2 + "px";
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const failures = labels.filter(label => {
          if (getComputedStyle(label).visibility === "hidden") return false;
          const rect = label.getBoundingClientRect(), tile = label.closest("button").getBoundingClientRect();
          return rect.left < tile.left - 1 || rect.top < tile.top - 1 ||
            rect.right > tile.right + 1 || rect.bottom > tile.bottom + 1;
        }).map(el => el.textContent);
        for (const label of labels) label.style.removeProperty("font-size");
        return failures;
      });
      assert.deepEqual(clipped, []);
    }
  }));

test("부분 표본·이전 거래일·집계 보류와 구버전 폴백을 구분한다", { timeout: 60000 }, async () => {
  for (const state of ["partial", "stale", "unavailable", "legacy"]) {
    await market(state, 390, 844, async (p, h) => {
      if (state === "partial") {
        await distribution(h, [14, 3, 18]);
        assert.match(await h.locator("summary").innerText(), /35\/40종목/);
        await h.locator("summary").click();
        assert.match(await h.locator("details").innerText(), /시세 누락/);
      } else if (state === "stale") {
        await distribution(h, [18, 3, 19]);
        assert.match(await h.locator("summary").innerText(), /2026-11-30 종가/);
        assert.match(await h.locator(".heat-warning").innerText(), /2026-12-01 종가 미확인/);
      } else {
        if (state === "legacy") {
          await h.locator("svg").first().waitFor();
          assert.match(await h.locator(".heat-guide").first().innerText(), /가격일 미확인/);
          await h.getByRole("button", { name: "섹터별" }).click();
        }
        await h.locator(".heat-empty").waitFor();
        assert.equal(await h.locator(".heat-breadth").count(), 0);
      }
      await h.getByRole("button", { name: "종목별" }).click();
      const stockBreadth = h.getByRole("region", { name: "정규장 종가 등락 분포" });
      assert.equal(await h.locator(".heat-list button").count(), 40);
      if (state === "partial") {
        await distribution(stockBreadth, [14, 3, 18]);
        assert.match(await stockBreadth.locator("summary").innerText(), /35\/40종목.*5개 제외/s);
      } else if (state === "stale") {
        await distribution(stockBreadth, [18, 3, 19]);
        assert.match(await stockBreadth.locator("summary").innerText(), /2026-11-30 종가/);
        assert.match(await stockBreadth.getByRole("status").innerText(), /2026-12-01 종가 미확인/);
      } else {
        assert.equal(await stockBreadth.locator(".heat-rail").count(), 0);
        assert.match(await stockBreadth.getByRole("status").innerText(), /집계를 보류/);
      }
    });
  }
});

test("종목별 장중 타일과 별도 종가 분포의 날짜·등락 부호를 섞지 않는다", { timeout: 60000 }, () =>
  market("ok", 320, 568, async (p, h) => {
    await h.getByRole("button", { name: "종목별" }).click();
    await h.getByRole("button", { name: "코스피 주요 종목" }).click();
    assert.match(await h.locator(".heat-guide").first().innerText(), /2026-12-02.*장중 포함 가능/);
    const sample = h.getByRole("region", { name: "정규장 종가 등락 분포" });
    await distribution(sample, [11, 2, 19]);
    assert.equal(await sample.locator(".heat-guide").innerText(), "지도 12/02 시세와 다른 기준");
    assert.match(await sample.locator("summary").innerText(), /2026-12-01 종가.*32\/32종목/s);
    await sample.locator("summary").focus();
    await p.keyboard.press("Enter");
    assert.match(await sample.locator("details").innerText(), /장중 시세.*정규장 종가만/);
    for (const theme of palettes) {
      await p.evaluate(t => window.saTheme.set(t), theme);
      assert.equal(await sample.evaluate(el => {
        const box = el.getBoundingClientRect();
        const info = el.querySelector("summary").getBoundingClientRect();
        return el.scrollWidth <= box.width + 1 && box.left >= -1 && box.right <= innerWidth + 1
          && info.height >= 44;
      }), true, theme);
    }
  }, snap => {
    // The same stocks appear in both modes, but the tiles are intraday while
    // the verified sample ended on the previous date.
    const meta = snap.heat_meta.kr;
    Object.assign(meta, { date: "2026-12-01", prev_date: "2026-11-30", expected_date: "2026-12-01" });
    for (const row of meta.rows) Object.assign(row, { date: meta.date, prev_date: meta.prev_date });
    for (const row of snap.heat_kr) row.chg = -1;
  }));
