import assert from "node:assert/strict";
import { launchBrowser } from "../test-browser/helpers/browser.mjs";
import { end, worth, measure, decisions, linked, score, series } from "./model.js";

for (const keys of [["main"], ["bio"], ["pension"], ["main", "bio"], ["main", "bio", "pension"]]) {
  for (let a = 0; a < end; a++)
    for (let b = a + 1; b <= end; b++) {
      const sum = measure(keys, a, b);
      const delta = keys.reduce((v, k) => v + worth.v[k][b] - worth.v[k][a], 0);
      const flow = keys.reduce((v, k) => v + worth.f[k].slice(a + 1, b + 1).reduce((x, y) => x + y), 0);
      assert.equal(sum.pnl, delta - flow);
    }
}
assert.equal(measure(["main", "bio"], 26, 27).pnl, 324000);
assert.equal(series[0][18].qty, 360);
for (const field of ["v", "f"]) {
  const damaged = structuredClone(worth);
  damaged[field].bio[4] = null;
  assert.equal(measure(["main", "bio"], 0, end, damaged), null);
}
assert.equal(linked(decisions[0]).length, 1);
assert.equal(linked(decisions[3]).length, 0);
assert.equal(linked(decisions[2], [{ symbol: 1, ref: "D3", qty: 20, i: 20 }]).length, 0);
assert.equal(score(decisions[4], end).excess, null);

const url = process.env.LAB_URL || "http://127.0.0.1:3000/";
const browser = await launchBrowser();
try {
  for (const width of [320, 375, 390, 430, 768, 1024, 1366]) {
    const p = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: true,
      locale: "ko-KR",
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => {
      if (new URL(r.url()).origin !== new URL(url).origin) errors.push(r.url());
    });
    await p.goto(url);
    await p.waitForSelector("h1");
    const body = () => p.locator("main").innerText();
    const cmd = (k) => p.locator('button[data-do="' + k + '"]:visible').first();
    const mode = (i) => p.locator("nav button").nth(i).click();
    const check = async () => {
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      assert.deepEqual(
        await p.evaluate(() =>
          Array.from(document.querySelectorAll("button,select,input"))
            .filter((n) => {
              const b = n.getBoundingClientRect();
              return b.height > 0 && (b.height < 43.95 || b.width < 43.95);
            })
            .map((n) => n.outerHTML.slice(0, 100)),
        ),
        [],
      );
    };
    for (const theme of ["graphite", "midnight", "stone", "porcelain", "editorial"]) {
      await p.selectOption("#theme", theme);
      assert.equal(await p.locator("html").getAttribute("data-palette"), theme);
      for (const i of [0, 1, 2]) {
        await mode(i);
        await check();
      }
    }
    await mode(0);
    await cmd("day 16").tap();
    await cmd("pin").click();
    const range = p.locator("#day");
    await range.focus();
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("ArrowRight");
    assert.equal(await range.inputValue(), "18");
    assert.equal(await p.evaluate(() => document.activeElement.id), "day");
    assert.match(await body(), /360주/);
    await cmd("attribution").click();
    assert.match(await body(), /2026-10-23 → 2026-10-27/);
    await cmd("key bio").click();
    await cmd("jump 27").click();
    assert.match(await body(), /\+324,000원/);
    await check();
    await cmd("span 0").click();
    await cmd("handle 1").click();
    await p.locator("#range").press("ArrowLeft");
    assert.equal(await p.locator("#range").inputValue(), "43");
    await mode(0);
    const chart = p.locator(".plot");
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    const y = box.y + box.height / 2;
    await p.mouse.move(box.x + 10, y);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width / 2, y, { steps: 6 });
    await p.mouse.up();
    assert.equal(await range.inputValue(), "22");
    if (width <= 660) await cmd("list").tap();
    await cmd("stock 3").tap();
    assert.match(await body(), /시세 미확인/);
    assert.doesNotMatch(await body(), /NaN/);
    if (width <= 660) await cmd("list").click();
    await cmd("stock 0").click();
    await cmd("day 16").click();
    await cmd("review D1").click();
    assert.doesNotMatch(await body(), /결과 대조|84,000원|기록된 판단/);
    await cmd("answer 관망").tap();
    assert.match(await body(), /\+84,000원/);
    await cmd("horizon 1").click();
    assert.match(await body(), /연결된 체결 없음/);
    await p.selectOption("#case", "2");
    assert.match(await body(), /실행 차단/);
    await p.selectOption("#case", "3");
    await cmd("answer 매도").click();
    assert.match(await body(), /판단 ID 없음/);
    await cmd("outcome 39").click();
    assert.match(await body(), /2026-11-18 → 2026-11-25/);
    await p.locator("#guide").click();
    await p.locator("dialog img").evaluate((img) => img.decode());
    await p.keyboard.press("Escape");
    assert.equal(await p.locator("dialog").isVisible(), false);
    await p.goto(new URL("?view=family", url).href);
    await p.getByText("가족 보기에서는 실험실을 사용할 수 없습니다.").waitFor();
    assert.equal(await p.evaluate(() => localStorage.getItem("sa:view")), "family");
    assert.equal(await p.locator("h1").count(), 0);
    assert.deepEqual(errors, []);
    console.log(browser.browserType().name(), width, "OK");
    await p.close();
  }
} finally {
  await browser.close();
}
