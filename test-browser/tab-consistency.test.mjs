// 네 탭이 같은 카드 자리·제목·펼침 표시를 쓰는지, 넓은 화면에서 머리글과 본문 왼쪽 끝이 탭을 옮겨도 그대로인지 잰다.
import test from "node:test";
import assert from "node:assert/strict";
import { serveDemo, launchBrowser } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

async function stage(width, run) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin, touch = width < 800;
  try {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: touch, hasTouch: touch, reducedMotion: "reduce" });
    await mockProduction(ctx, origin, { gift: true, expanded: true, long: true, fullRoutes: true, f3Records: true, f3Orders: true });
    const page = await ctx.newPage(), errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    const go = async (route, ready) => { await page.goto(`${origin}/log.html#/${route}`); await page.locator(ready).first().waitFor(); };
    await run(page, go);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}
const box = (p, sel) => p.locator(sel).first().evaluate(el => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
const type = (p, sel) => p.locator(sel).first().evaluate(el => { const c = getComputedStyle(el); return [c.fontSize, c.fontWeight, c.lineHeight, c.letterSpacing].join(" "); });
const chevron = (p, sel) => p.locator(sel).first().evaluate(el => { const c = getComputedStyle(el, "::before"); return [c.content, c.width, c.height, c.borderRightWidth, c.transform, getComputedStyle(el).listStyleType].join(" "); });

for (const width of [320, 390]) test(`${width}px: 네 탭의 카드 자리·첫 줄·구획 제목·펼침 표시가 같다`, { timeout: 60000 }, () => stage(width, async (p, go) => {
  const fits = async name => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " 가로 넘침");
  await go("today", ".today-page .today-wealth");
  const card = await box(p, ".today-page .today-wealth"), part = await type(p, ".today-page .panel-h h2"), lead = await type(p, ".today-sentence");
  const fold = await chevron(p, ".day-feature > summary"); await fits("오늘");
  await go("assets", ".asset-section-title");
  assert.equal(await type(p, ".asset-section-title"), part, "자산 구획 제목");
  for (const sel of [".asset-comparison > summary", ".return-bridge > summary"]) assert.equal(await chevron(p, sel), fold, sel);
  await fits("자산");
  await go("market", "#root .w-group");
  for (const sel of ["#root .stage", "#root .w-group"]) assert.deepEqual(await box(p, sel), card, sel);
  assert.equal(await type(p, "#root .market-context > .panel-h"), part, "시장 구획 제목"); await fits("시장");
  await go("log", "#run-results .panel.rows");
  assert.deepEqual(await box(p, "#run-results .panel.rows"), card, "기록 카드");
  assert.equal(await type(p, ".log-intro h1"), lead, "기록 첫 줄"); await fits("기록");
  await go("market/levels", ".level");
  assert.deepEqual(await box(p, ".level"), card, "관심가 카드"); assert.equal(await type(p, ".level h2"), part, "관심가 제목"); await fits("관심가");
}));

test("넓은 화면: 기록으로 옮겨도 머리글 단추와 본문 왼쪽 끝이 움직이지 않는다", { timeout: 60000 }, () => stage(1280, async (p, go) => {
  await go("today", ".today-sentence");
  const left = (await box(p, ".today-sentence"))[0], tools = await box(p, "#settings-link");
  for (const [route, lead] of [["log", ".log-intro h1"], ["log/score", ".log-intro h1"]]) {
    await go(route, lead);
    assert.equal((await box(p, lead))[0], left, route); assert.deepEqual(await box(p, "#settings-link"), tools, route);
    const [from, to] = await box(p, ".log-intro"); assert.ok(to - from <= 724, route + " 읽기 폭");
  }
}));
