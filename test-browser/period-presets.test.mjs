// 기간 프리셋 선택 문법 팔레트 검증. 합성 데이터만 쓴다.
import { palettes } from "../test/fixtures/palettes.mjs";
import { assertSelection } from "./helpers/selection.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { TOUCH_MIN, withSite, launchBrowser } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

test("기간 프리셋 선택은 모든 팔레트에서 색 외에도 구분된다", { timeout: 180000 }, async () => {
  await withSite(async (browser, origin) => {
    for (const palette of palettes) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      try {
        await context.addInitScript((id) => localStorage.setItem("sa:theme", id), palette);
        await mockProduction(context, origin, { expanded: true, fullRoutes: true });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e.message)));
        await page.goto(`${origin}/log.html#/assets`);
        await page.locator(".period-dock").waitFor();
        assert.equal(await page.locator("html").getAttribute("data-palette"), palette);
        const preset = page.locator('.period-dock-presets button', { hasText: "전체" });
        await preset.click();
        await page.locator('.period-dock-presets button[aria-pressed="true"]').waitFor();
        assert.equal(await preset.getAttribute("aria-pressed"), "true");
        await assertSelection(page.locator(".period-dock-presets"), "button");
        assert.ok((await preset.boundingBox()).height >= TOUCH_MIN, "preset touch height " + palette);
        // 키보드 포커스: Tab 뒤 포커스한 프리셋에 포커스 링이 보인다
        await page.keyboard.press("Tab");
        await preset.focus();
        const outline = await page.evaluate(() => {
          const b = document.querySelector('.period-dock-presets button[aria-pressed="true"]');
          const s = getComputedStyle(b);
          return { style: s.outlineStyle, width: s.outlineWidth };
        });
        assert.notEqual(outline.style, "none");
        assert.notEqual(outline.width, "0px");
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
  });
});

test("선택 검사 대조군은 텍스트 밑줄과 체크를 허용하고 색만 바뀌면 실패한다", async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`
      <style>button[aria-pressed=true] { color: red }</style>
      <div><button aria-pressed="true">A</button><button aria-pressed="false">B</button></div>
    `);
    const check = () => assertSelection(page.locator("div"), "button");
    await assert.rejects(check, /색 외에도/);
    const style = await page.addStyleTag({ content: "button[aria-pressed=true] { text-decoration: underline 3px }" });
    await check();
    await style.evaluate(el => el.remove());
    await page.addStyleTag({ content: 'button[aria-pressed=true]::after { content: "✓" }' });
    await check();
  } finally { await browser.close(); }
});
