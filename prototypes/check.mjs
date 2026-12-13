import assert from "node:assert/strict";
import { serveDemo, launchBrowser } from "../test-browser/helpers/browser.mjs";
const server = await serveDemo(),
  origin = new URL(server.url).origin,
  b = await launchBrowser();
try {
  const p = await b.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (new URL(r.url()).origin !== origin) errors.push(r.url());
  });
  p.setDefaultTimeout(2500);
  const click = (key) =>
    p
      .locator('[data-act="' + key + '"]:visible')
      .first()
      .click();
  const body = () => p.innerText("body");
  for (const width of [320, 375, 390, 430, 768, 1024, 1366]) {
    await p.setViewportSize({ width, height: 844 });
    for (const v of "ABC") {
      for (const route of ["assets", "today", "market", "log"]) {
        await p.goto(origin + "/prototypes/b1/index.html?v=" + v + "#" + route);
        await p.waitForSelector("main");
        const bad = await p.evaluate(() =>
          [...document.querySelectorAll("button,a,input,summary")]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.width &&
                (r.width < 43.9 ||
                  r.height < 43.9 ||
                  r.right > innerWidth + 1 ||
                  r.left < -1)
              );
            })
            .map((el) => el.outerHTML.slice(0, 75)),
        );
        assert.deepEqual(bad, [], width + v + route + " " + bad);
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
    }
    console.log(width, "layouts");
  }
  for (const v of "ABC") {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(origin + "/prototypes/b1/index.html?v=" + v + "#assets");
    assert.match(await body(), /100,420,000원/);
    assert.match(await body(), /6,343,500원.*6.74%/);
    if (v === "C") await click("analysis");
    assert.match(await body(), /-1,597,500원.*-5.11%/);
    if (v === "C") {
      await p.keyboard.press("Escape");
      await click("attr-1");
      await click("attr-0");
    }
    await click("scope");
    const boxes = p.locator("dialog input");
    await boxes.nth(0).uncheck();
    await boxes.nth(1).uncheck();
    assert.ok(await p.locator("[data-act=apply]").isDisabled());
    await boxes.nth(1).check();
    await click("apply");
    await click("span-30");
    await p.locator("#point").press("ArrowLeft");
    assert.match(await p.innerText("output"), /2026-12-01/);
    await p.locator('a[href="#today"]').click();
    await click("missing");
    assert.match(await p.innerText("dialog"), /보류/);
    await p.keyboard.press("Escape");
    await click("order");
    await p.waitForSelector("[type=search]");
    const search = p.locator("[type=search]");
    assert.equal(await search.inputValue(), "000660");
    await search.fill("삼성");
    assert.match(await body(), /결과 6건/);
    assert.ok(await search.evaluate((x) => document.activeElement === x));
    await click("more");
    await click("report-0");
    await click("stock-0");
    await click("list");
    await p.locator("dialog [data-act=select-1]").click();
    assert.match(await body(), /216,000원/);
    await click("cursor-0");
    assert.match(await p.innerText("output"), /219,000원/);
    await p.locator('a[href="#assets"]').click();
    await p.waitForSelector("#point");
    assert.match(await body(), /29,675,000원/);
    assert.equal(
      await p.locator("[data-act=span-30]").getAttribute("aria-pressed"),
      "true",
    );
    console.log(v, "journey");
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
  await server.close();
}
