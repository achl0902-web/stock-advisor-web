// 같은 판단을 여러 탭에서 읽어도 각 방문의 출발점과 키보드 흐름을 지킨다.
import test from "node:test";
import assert from "node:assert/strict";
import { serveDemo, launchBrowser } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

async function stage(width, exercise) {
  const server = await serveDemo(), origin = new URL(server.url).origin, browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width, height: 700 }, isMobile: width < 800, hasTouch: width < 800, reducedMotion: "reduce" });
    await mockProduction(context, origin, { expanded: true, fullRoutes: true, f3Records: true, f3Orders: true, long: true });
    const p = await context.newPage(), errors = [];
    p.on("pageerror", err => errors.push(err.message));
    await p.goto(origin + "/log.html#/assets");
    const row = p.locator(".hold-open", { hasText: "Synthetic A" });
    await row.evaluate(el => el.scrollIntoView({ block: "center" }));
    await exercise(p, row);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}

const tab = (p, id) => p.locator(`#tabbar [data-tab="${id}"]`).click();
const openRun = async (p, row) => {
  await row.click();
  await p.locator(".sheet .rr").first().click();
  await p.locator(".run .hero h1").waitFor();
};
const expectOwner = async (p, id, label) => {
  await p.locator(".run .hero h1").waitFor();
  assert.equal(await p.locator("#tabbar [aria-current=page]").getAttribute("data-tab"), id);
  assert.equal((await p.locator(".back").innerText()).trim(), label);
};

for (const width of [390, 1280]) {
  test(`같은 판단에 다시 들어가도 다른 탭과 앞뒤 방문을 가로채지 않는다 (${width})`, { timeout: 60000 }, () => stage(width, async (p, row) => {
    await openRun(p, row);
    await expectOwner(p, "assets", "자산");
    const run = new URL(p.url()).hash;
    await tab(p, "log");
    const link = p.locator(`#run-results .rr[href="${run}"]`);
    await link.click();
    await expectOwner(p, "log", "기록");
    await tab(p, "assets");
    await row.waitFor({ timeout: 5000 });
    assert.equal(new URL(p.url()).hash, "#/assets");
    assert.ok(await row.evaluate(el => el === document.activeElement));
    await p.goBack(); await expectOwner(p, "log", "기록");
    await p.goBack(); await link.waitFor();
    assert.ok(await link.evaluate(el => el === document.activeElement));
    await p.goBack(); await expectOwner(p, "assets", "자산");
    await p.goForward(); await link.waitFor();
    await p.goForward(); await expectOwner(p, "log", "기록");
  }));

  test(`시트에서 판단으로 갔다가 복귀하면 보던 보유 행부터 키보드 탐색이 이어진다 (${width})`, { timeout: 60000 }, () => stage(width, async (p, row) => {
    // 넓은 원장에서는 첫 보유 행이 처음부터 보인다. 일부러 머리글을 넘겨 복귀 위치를 시험한다.
    await row.evaluate(el => scrollBy(0, el.getBoundingClientRect().top - 145));
    const y = await p.evaluate(() => scrollY);
    assert.ok(y > 0, "맨 위가 아닌 위치에서 시작한다");
    await openRun(p, row);
    await p.locator(".back").click();
    await row.waitFor();
    assert.ok(await row.evaluate(el => el === document.activeElement));
    assert.equal(await p.locator(".sheet").count(), 0);
    assert.ok(Math.abs(await p.evaluate(() => scrollY) - y) <= 2);
    await p.keyboard.press("Tab");
    assert.notEqual(await p.evaluate(() => scrollY), 0);
    assert.ok(await p.locator(".hold-open").nth(1).evaluate(el => el === document.activeElement));
  }));
}
