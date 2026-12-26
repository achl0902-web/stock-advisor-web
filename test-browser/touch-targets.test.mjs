// 누르는 자리의 크기와 넘침을 실제 화면에서 잰다. CSS 글자 모양을 정규식으로 보던 검사를 대신한다.
import test from "node:test";
import assert from "node:assert/strict";
import { TOUCH_MIN, launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

const screens = [
  { path: "/log.html#/assets", ready: ".period-dock .slider",
    open: async p => { await p.locator("[data-dock-more]").click(); await p.locator(".range-fine > summary").click(); },
    targets: [".compare-pick", ".range-fine > summary", ".range-step-pair button", ".icon-btn", ".sync-open"] },
  { path: "/log.html#/log", ready: "#run-results .rr", targets: ["#run-search", ".chip"] },
  { path: "/log.html#/market", ready: ".stage",
    open: async p => { const b = p.locator(".chart-open"); if (await b.count()) await b.click(); await p.locator(".chart-mobile-nav button").first().waitFor(); },
    targets: [".quick-pick", ".chart-mobile-nav button", ".fnc-btn-fullscreen"] },
];

test("320·390px 자산·기록·시장: 누르는 자리는 가로·세로 44px 이상이고 화면이 옆으로 넘치지 않는다", { timeout: 60_000 }, async () => {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    for (const width of [320, 390]) for (const { path, ready, open, targets } of screens) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      try {
        await mockProduction(context, origin, { expanded: true, fullRoutes: true, f3Records: true, f3History: true });
        const page = await context.newPage();
        page.setDefaultTimeout(12_000);
        await page.goto(origin + path);
        await page.locator(ready).first().waitFor();
        await open?.(page);
        for (const selector of targets) {
          const sizes = await page.locator(selector).evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); }).filter(Boolean));
          assert.ok(sizes.length, `${path} ${selector}: 보이는 단추가 없다`);
          assert.ok(Math.min(...sizes) >= TOUCH_MIN, `${width}px ${path} ${selector}: ${Math.min(...sizes)}px`);
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${width}px ${path}: 가로 넘침`);
        if (path.endsWith("/assets")) {
          const thumb = page.locator(".period-dock input[data-end=from]");
          assert.deepEqual(await thumb.evaluate(el => { const s = getComputedStyle(el); return [s.touchAction, s.appearance]; }), ["none", "none"], "손잡이를 끌 때 화면이 따라 움직이거나 기본 손잡이가 보이면 안 된다");
        }
      } finally { await context.close(); }
    }
  } finally { await browser.close(); await server.close(); }
});
