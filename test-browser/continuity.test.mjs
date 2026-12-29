// 화면 사이의 이어짐: 문서를 새로 열지 않는 시장 탭, 탭별 자리 기억, 종목 시트, 돌아가기, 도크 물러남, 차트 읽기.
import test from "node:test";
import assert from "node:assert/strict";
import { serveDemo, launchBrowser } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

async function stage(options, run, more = {}) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", ...more });
    const mock = await mockProduction(ctx, origin, { expanded: true, fullRoutes: true, f3Records: true, f3Orders: true, long: true, ...options });
    const page = await ctx.newPage(), errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    await run({ page, origin, mock, ctx });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}
const y = p => p.evaluate(() => Math.round(scrollY));
// 확정한 끝날을 기록 앞쪽으로 옮긴다
const earlier = p => p.locator('.slider input[data-end="to"]').evaluate(el => {
  el.value = Math.floor(el.max / 2);
  el.dispatchEvent(new Event("input", {bubbles:true}));
  el.dispatchEvent(new Event("change", {bubbles:true}));
});
const tab = (p, id) => p.locator(`#tabbar a[data-tab=${id}]`).click();

test("시장 탭은 같은 문서에서 열리고 종목·차트·스크롤이 남으며, 숨은 동안 수집을 시작하지 않는다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin, mock }) => {
  await p.goto(origin + "/log.html#/assets");
  await p.locator(".period-dock .slider").waitFor();
  await p.evaluate(() => { window.sameDocument = true; });
  await tab(p, "sise");
  await p.locator("#root .w-row", { hasText: "Synthetic B" }).click();
  await p.locator("#root .chart-host canvas").first().waitFor();
  assert.equal(await p.locator("#view").isVisible(), false);
  await p.evaluate(() => scrollTo(0, 260)); await p.waitForTimeout(80);
  const at = await y(p);
  await tab(p, "assets");
  await p.locator("#root").waitFor({ state: "hidden" });
  assert.ok(await p.locator(".asset-header .total").isVisible());
  const posts = mock.seen.filter(x => x.method === "POST").length;
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await p.waitForTimeout(200);
  assert.equal(mock.seen.filter(x => x.method === "POST").length, posts, "보지 않는 시장이 수집 작업을 실행하면 안 된다");
  await tab(p, "sise");
  await p.locator("#root .chart-host canvas").first().waitFor({ timeout: 3000 }); // 펼친 차트가 남아 있다
  assert.equal(await p.locator("#root .selected-identity h2").innerText(), "Synthetic B");
  await p.waitForTimeout(80);
  assert.ok(Math.abs(await y(p) - at) <= 2, "보던 자리");
  assert.equal(await p.evaluate(() => window.sameDocument), true);
  // 토큰을 지우면 띄워 둔 시장도 함께 사라진다
  await p.goto(origin + "/log.html#/settings"); await p.locator("#forget").click();
  await p.waitForFunction(() => !window.sameDocument);
  await p.locator("#setup-form").waitFor();
  assert.equal(await p.locator("#root *").count(), 0);
  await p.evaluate(() => { location.hash = "#/market"; }); await p.waitForTimeout(150);
  assert.equal(await p.locator("#root *").count(), 0, "연결 없이 이전 시세를 보여 주면 안 된다");
  await p.evaluate(() => sessionStorage.removeItem("synthetic-initialized")); // 합성 연결을 다시 넣는다
  // 예전 주소는 그대로 열린다
  await p.goto(origin + "/index.html#market"); await p.locator(".stage").waitFor();
  await p.goto(origin + "/log.html#/market"); await p.locator("#root .stage").waitFor();
}));

test("탭마다 보던 자리를 기억하고, 같은 탭을 다시 누르면 맨 위로 간다", { timeout: 60000 }, () => stage({ dense: true }, async ({ page: p, origin, mock }) => {
  await p.goto(origin + "/log.html#/assets");
  await p.locator(".hold").first().waitFor();
  await p.locator(".asset-comparison > summary").click();
  await p.evaluate(() => scrollTo(0, 500)); await p.waitForTimeout(80);
  const at = await y(p); assert.ok(at > 300);
  await tab(p, "today"); await p.locator(".today-page").waitFor();
  assert.equal(await y(p), 0, "처음 여는 탭은 위에서부터");
  await p.locator("[data-today-events] .hint").waitFor(); await p.waitForTimeout(300);
  await tab(p, "assets"); await p.locator(".asset-comparison").waitFor(); await p.waitForTimeout(80);
  assert.ok(Math.abs(await y(p) - at) <= 2, `${at} → ${await y(p)}`);
  assert.equal(await p.locator(".asset-comparison").evaluate(d => d.open), true, "펼친 비교가 남아야 한다");
  const events = () => mock.seen.filter(x => (x.path.includes("events.json") || x.path === "branches/market-calendar") && x.method === "GET").length, n = events();
  await tab(p, "today"); await p.waitForTimeout(150);
  assert.equal(events(), n, "이미 그린 오늘 화면을 다시 불러오지 않는다");
  await tab(p, "assets"); await tab(p, "assets");
  await p.waitForFunction(() => scrollY === 0);
}));

test("종목 시트는 화면을 떠나지 않고 열리고, 닫기·뒤로·Esc 모두 같은 자리와 초점으로 돌아온다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/today");
  const order = p.locator('.today-actions a[data-peek="SYN-A"]').first();
  await order.waitFor();
  for (const close of [() => p.locator(".sheet-x").click(), () => p.goBack(), () => p.keyboard.press("Escape")]) {
    const at = await y(p), len = await p.evaluate(() => history.length);
    await order.evaluate(el => el.click()); // 자동 스크롤 없이 누른다
    const sheet = p.locator(".sheet"); await sheet.waitFor();
    assert.match(await sheet.innerText(), /SYN-A/);
    assert.match(await sheet.locator('[data-part="체결 대기 주문"]').innerText(), /매수[\s\S]*110원/);
    assert.match(await sheet.locator('[data-part="관심가"]').innerText(), /130원/);
    await sheet.locator(".rr").first().waitFor();
    await close(); await sheet.waitFor({ state: "detached" });
    await p.waitForTimeout(80);
    assert.match(p.url(), /#\/today$/); assert.equal(await y(p), at);
    assert.ok(await order.evaluate(el => el === document.activeElement), "누른 줄로 초점이 돌아온다");
    assert.ok(await p.evaluate(() => history.length) <= len + 1);
  }
  // 시트에서 판단을 열고 뒤로 가면 시트가 아니라 보던 오늘 화면이 나온다
  await order.click(); await p.locator(".sheet .rr").first().click();
  await p.locator(".run .hero h1").waitFor();
  assert.match(await p.locator(".back").innerText(), /오늘/);
  await p.locator(".back").click(); await p.locator(".today-page").waitFor();
  assert.equal(await p.locator(".sheet").count(), 0);
  // 시트에서 차트로: 그 종목이 선택된 시장이 열린다
  await p.locator('.today-actions a[data-peek="SYN-B"]').first().click(); await p.locator(".sheet [data-go=chart]").click();
  await p.locator("#root .chart-host canvas").first().waitFor();
  assert.equal(await p.locator("#root .selected-identity h2").innerText(), "Synthetic B");
  await p.goBack(); await p.locator(".today-page").waitFor();
}));

test("체결 대기 주문은 관련 판단 검색으로 바로 가고, 오늘 탭으로 돌아오면 보던 자리다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/today");
  await p.locator(".today-order-action").first().waitFor(); await p.locator("[data-today-events] .hint").waitFor(); await p.waitForTimeout(300);
  await p.evaluate(() => scrollTo(0, 120)); await p.waitForTimeout(80);
  await p.locator(".today-order-action").first().evaluate(el => el.click());
  await p.waitForURL(/#\/log\/search\/SYN-A$/); await p.locator(".rr").first().waitFor();
  assert.equal(await p.locator(".sheet").count(), 0);
  await tab(p, "today"); await p.locator(".today-page").waitFor(); await p.waitForTimeout(80);
  assert.equal(await y(p), 120);
  await tab(p, "log"); await p.waitForURL(/#\/log$/); await p.waitForTimeout(80);
  assert.equal(await p.locator("#run-search").inputValue(), "");
}));

test("가족 보기: 공유 토큰이 있으면 자산이 열리고, 시트·배경 읽기·같은 문서 시장은 켜지지 않는다", { timeout: 60000 }, () => stage({ share: true }, async ({ page: p, origin, mock }) => {
  await p.goto(origin + "/log.html?view=family#/assets");
  await p.locator(".asset-header .total").waitFor(); await p.locator(".hold").first().waitFor(); await p.waitForTimeout(2000);
  assert.match(await p.locator(".asset-header .total").innerText(), /120원/);
  assert.equal(await p.locator("[data-peek], .hold-open").count(), 0);
  assert.equal(mock.seen.some(x => /git\/trees\/(?:main-head|HEAD)|runs\/|open_orders/.test(x.path)), false, "판단·주문을 읽으면 안 된다");
  assert.match(await p.locator("#tabbar a[data-tab=sise]").getAttribute("href"), /index\.html\?view=family#market/);
  assert.equal(await p.locator("#root *").count(), 0);
  await p.evaluate(() => { location.hash = "#/market"; }); await p.waitForURL(/#\/assets$/);
  assert.ok(await p.locator(".asset-header .total").isVisible());
  // 설정 주소로 직접 들어가도 개인 토큰 입력 대신 가족용 연결 화면만 나온다.
  await p.evaluate(() => { location.hash = "#/settings"; }); await p.locator("#share-form").waitFor();
  assert.equal(await p.locator("#setup-form").count(), 0, "가족 보기에 개인 토큰 입력이 있으면 안 된다");
}));

test("과거 날짜에서 연 시트는 그날 보유를 날짜와 함께 보여 주고, 시세·주문·관심가는 현재라고 밝힌다", { timeout: 60000 }, () => stage({ gift: true, long: false }, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  const open = p.locator(".hold-open", { hasText: "Synthetic A" }); await open.waitFor();
  const owned = () => p.locator('[data-part="보유"]').innerText();
  await open.evaluate(el => el.click()); await p.locator(".sheet .rr").first().waitFor();
  assert.match(await owned(), /^보유[\s\S]*1주/); await p.locator(".sheet-x").click(); await p.locator(".sheet").waitFor({ state: "detached" });
  // 합성 이력: 전날은 2주, 증여 뒤 1주
  await p.evaluate(() => { const i = document.querySelector('[data-date="to"]'); i.value = "2026-12-01"; i.dispatchEvent(new Event("change", { bubbles: true })); });
  await p.locator(".hold", { hasText: "Synthetic A" }).filter({ hasText: "2주" }).waitFor();
  await open.evaluate(el => el.click()); await p.locator(".sheet").waitFor();
  assert.match(await owned(), /^2026-12-01 보유[\s\S]*2주/);
  const body = await p.locator(".sheet").innerText();
  assert.match(body, /현재 체결 대기 주문/); assert.match(body, /현재 관심가/);
  assert.match(await p.locator(".sheet-title").innerText(), /현재/);
}));

test("주문을 아직 읽지 않은 시트는 확인 중이라고 밝히고, 읽으면 채우고, 실패하면 실패를 알린다", { timeout: 60000 }, async () => {
  for (const broken of [false, true]) await stage({}, async ({ page: p, origin, ctx }) => {
    let release; const gate = new Promise(ok => { release = ok; });
    await ctx.route(/\/git\/trees\/(?:main-head|HEAD)\b/, async r => { await gate; return broken ? r.abort() : r.fallback(); });
    await p.goto(origin + "/log.html#/assets");
    await p.locator(".hold-open", { hasText: "Synthetic A" }).evaluate(el => el.click());
    const orders = p.locator('[data-part="체결 대기 주문"]');
    assert.match(await orders.innerText(), /확인하는 중/);
    release();
    if (broken) { await p.getByText("대기 주문을 확인하지 못했습니다.", { exact: false }).waitFor(); return; }
    await orders.locator("li").waitFor(); assert.match(await orders.innerText(), /매수[\s\S]*110원/);
    await p.locator(".sheet .rr").first().waitFor();
  });
});

test("판단 미리 읽기는 화면이 꺼져 있으면 시작하지 않고, 켜지면 한 번만 읽는다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin, mock }) => {
  await p.addInitScript(() => { window.shown = "hidden"; Object.defineProperty(document, "visibilityState", { get: () => window.shown }); });
  await p.goto(origin + "/log.html#/assets"); await p.locator(".hold").first().waitFor(); await p.waitForTimeout(2500);
  const trees = () => mock.seen.filter(x => x.path === "git/trees/HEAD" && x.method === "GET").length;
  assert.equal(trees(), 0);
  await p.evaluate(() => { window.shown = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
  await p.waitForTimeout(2500);
  assert.equal(trees(), 1);
  await tab(p, "log"); await p.locator(".rr").first().waitFor();
  assert.equal(trees(), 1, "이미 읽은 기록을 다시 읽지 않는다");
}));

test("기록을 기다리는 중 토큰이 거부되면 연결 화면으로 안내한다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin, ctx }) => {
  await ctx.route(/\/git\/trees\/(?:main-head|HEAD)\b/, async r => { if (r.request().method() === "OPTIONS") return r.fallback(); await new Promise(ok => setTimeout(ok, 600)); return r.fulfill({ status: 401, json: {}, headers: { "access-control-allow-origin": "*" } }); });
  await p.goto(origin + "/log.html#/assets"); await p.locator(".hold").first().waitFor();
  await tab(p, "log"); await p.locator("#setup-form").waitFor();
  assert.equal(await p.locator(".total").count(), 0);
}));

test("보유 종목은 키보드로도 열리고, 넓은 화면에서는 뒤 화면을 쓰면서 종목을 바꿔 본다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  const open = p.locator(".hold-open"); await open.first().waitFor();
  await open.first().focus(); await p.keyboard.press("Enter");
  await p.locator(".sheet.is-side").waitFor();
  const first = await p.locator(".sheet-title h2").innerText();
  await open.nth(1).click();
  assert.notEqual(await p.locator(".sheet-title h2").innerText(), first);
  assert.equal(await p.locator(".sheet").count(), 1);
  // 옆에 연 채 날짜를 바꾸면 보유 칸도 같은 날짜로 따라온다
  const day = await p.evaluate(() => { const i = document.querySelector('.slider input[data-end="to"]'); i.value = 5; i.dispatchEvent(new Event("input", { bubbles: true })); return document.querySelector('[data-date="to"]').value; });
  await p.locator('[data-part="보유"] h3', { hasText: `${day} 보유` }).waitFor();
  await p.keyboard.press("Escape"); await p.locator(".sheet").waitFor({ state: "detached" });
}, { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false }));

test("목록·성적에서 연 판단은 들어온 곳과 자리로 돌아가고, 링크로 들어온 검색어는 기록 탭에 남지 않는다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/log");
  await p.locator(".rr").nth(12).waitFor();
  await p.evaluate(() => scrollTo(0, 520)); await p.waitForTimeout(80);
  const at = await y(p);
  await p.locator(".rr").nth(10).evaluate(el => el.click()); await p.locator(".run").waitFor(); // 자동 스크롤 없이 누른다
  assert.equal(await y(p), 0);
  await p.locator(".back").click(); await p.locator("#run-results").waitFor();
  await p.waitForTimeout(80); assert.ok(Math.abs(await y(p) - at) <= 2, `${at} → ${await y(p)}`);
  await p.locator(".log-intro a", { hasText: "성적" }).click(); await p.locator(".score-group > summary").first().click(); await p.locator(".bars a").first().click(); await p.locator(".run").waitFor();
  assert.match(await p.locator(".back").innerText(), /성적/);
  await p.locator(".back").click(); await p.locator(".score-group[open] .bars").waitFor();
  await p.evaluate(() => { location.hash = "#/log/search/SYN-B"; }); await p.locator("#run-search").waitFor();
  assert.equal(await p.locator("#run-search").inputValue(), "SYN-B");
  await tab(p, "log"); await p.waitForURL(/#\/log$/); await p.waitForTimeout(80);
  assert.equal(await p.locator("#run-search").inputValue(), "");
}));

test("차트가 화면 밖이면 슬라이더만 물러나고, 같은 노드로 돌아오며 프리셋은 계속 눌린다", { timeout: 60000 }, () => stage({ dense: true }, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  await p.locator(".hold").nth(5).waitFor();
  await p.evaluate(() => { window.thumb = document.querySelector('.slider input[data-end="to"]'); });
  const tall = (await p.locator(".period-dock").boundingBox()).height;
  for (const to of [400, 700, 900]) { await p.evaluate(v => scrollTo(0, v), to); await p.waitForTimeout(60); }
  await p.locator(".period-dock.is-tucked").waitFor();
  const short = (await p.locator(".period-dock").boundingBox()).height;
  assert.ok(tall - short >= 40, `${tall} → ${short}`);
  const before = await p.locator(".asset-period-label").innerText();
  await p.locator('[data-dock-period="7"]').click();
  assert.notEqual(await p.locator(".asset-period-label").innerText(), before);
  await p.evaluate(() => scrollBy(0, -40));
  await p.locator(".period-dock:not(.is-tucked)").waitFor();
  assert.ok(await p.evaluate(() => window.thumb === document.querySelector('.slider input[data-end="to"]')));
}));

test("차트를 읽는 동안 맨 위 숫자가 그날 값이 되고, 떼면 지금 값으로 돌아온다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  const chart = p.locator(".line"); await chart.waitFor(); await chart.scrollIntoViewIfNeeded();
  const read = () => p.evaluate(() => ({ total: document.querySelector("[data-actual-total]").textContent, basis: document.querySelector("[data-actual-basis]").textContent, perf: document.querySelector(".asset-workspace .perf").innerText, top: document.querySelector(".line").getBoundingClientRect().top }));
  const rest = await read(), box = await chart.boundingBox();
  await chart.dispatchEvent("pointerdown", { pointerType: "touch", clientX: box.x + 8, clientY: box.y + 80, buttons: 1, bubbles: true });
  const on = await read(), day = await p.locator(".ln-selected > span").first().getAttribute("aria-label"), value = await p.locator(".ln-selected b").innerText();
  assert.ok(on.basis.startsWith(day.replace("선택 날짜 ", "")), `${on.basis} / ${day}`);
  assert.equal(on.total, value, "원 단위 합성 값은 아래 읽기 칸과 같다");
  assert.equal(on.top, rest.top, "숫자가 바뀌어도 차트가 움직이지 않는다");
  await chart.dispatchEvent("pointerup", { pointerType: "touch", bubbles: true });
  assert.deepEqual(await read(), rest);
}));

test("증여 가정과 달러에서도 읽는 값은 그날을 종료일로 고른 값과 같다", { timeout: 60000 }, () => stage({ gift: true }, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets"); await p.locator(".line").waitFor(); await p.waitForTimeout(300);
  const press = sel => p.locator(sel).first().evaluate(el => el.click());
  const read = () => p.evaluate(() => { const v = document.querySelector(".asset-workspace").classList.contains("is-virtual"); return { v, total: document.querySelector(v ? "[data-virtual-total]" : "[data-actual-total]").textContent, perf: [...document.querySelectorAll(".asset-workspace .perf b")].map(x => x.textContent), to: document.querySelector(".asset-period-label .fig").textContent.split(" – ")[1] }; });
  for (const unit of ["KRW", "USD"]) for (const mode of ["actual", "without"]) {
    await press(`[data-unit=${unit}]`); await press(`[data-gift-mode=${mode}]`);
    for (const f of [.35, .7]) {
      await press('[data-dock-period="all"]');
      const line = p.locator(".line"), r = await line.boundingBox();
      await line.dispatchEvent("pointerdown", { pointerType: "touch", clientX: r.x + r.width * f, clientY: r.y + 60, buttons: 1 });
      const on = await read(); await line.dispatchEvent("pointerup", { pointerType: "touch" });
      await p.evaluate(d => { const i = document.querySelector('[data-date="to"]'); i.value = d; i.dispatchEvent(new Event("change", { bubbles: true })); }, on.to);
      assert.equal(on.v, mode === "without"); assert.deepEqual(await read(), on, `${unit} ${mode} ${on.to}`);
    }
  }
}));

test("움직임을 켠 채 기간을 빠르게 바꿔도 마지막 그림은 움직임 없이 그린 것과 같다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets"); await p.locator(".line").waitFor();
  const svg = () => p.locator("[data-trend-chart] svg").first().evaluate(s => [...s.querySelectorAll("path")].map(x => [x.getAttribute("class"), x.getAttribute("d"), x.style.opacity]).sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1])));
  await p.locator('[data-dock-period="7"]').click(); const still = await svg();
  await p.locator('[data-dock-period="all"]').click();
  await p.emulateMedia({ reducedMotion: "no-preference" });
  for (const k of ["7", "all", "7"]) { await p.locator(`[data-dock-period="${k}"]`).click(); await p.waitForTimeout(70); }
  await p.waitForFunction(() => !document.querySelector(".line.is-moving"));
  assert.deepEqual(await svg(), still);
  assert.equal(await p.locator(".ln-ghost").count(), 0);
}));

test("같은 목록의 다음 종목을 읽을 때 시트 위치·이력을 지키고, 마지막으로 읽은 종목으로 복귀한다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  const first = p.locator('.hold[data-peek="SYN-A"] .hold-open');
  const last = p.locator('.hold[data-peek="SYN-C"] .hold-open');
  await first.evaluate(el => el.scrollIntoView({ block: "center" }));
  await first.click();
  const next = p.getByRole("button", { name: "다음 종목" });
  const previous = p.getByRole("button", { name: "이전 종목" });
  await p.locator(".sheet .rr").first().waitFor();
  const top = () => p.locator(".sheet-panel").evaluate(el => el.getBoundingClientRect().top);
  const at = await top(), len = await p.evaluate(() => history.length);
  assert.equal(await previous.isDisabled(), true);
  await next.click();
  assert.equal(await p.locator(".sheet-title h2").innerText(), "Synthetic C");
  assert.equal(await next.isDisabled(), true);
  assert.equal(await p.locator(".sheet .rr").count(), 0, "다른 종목의 판단을 남기지 않는다");
  assert.ok(Math.abs(await top() - at) < 2);
  await p.keyboard.press("ArrowLeft");
  assert.equal(await p.locator(".sheet-title h2").innerText(), "Synthetic A");
  assert.ok(Math.abs(await top() - at) < 2);
  await p.keyboard.press("ArrowRight");
  assert.equal(await p.evaluate(() => history.length), len);
  assert.equal(await p.locator(".sheet").count(), 1);
  assert.equal(await p.locator(".sheet [data-go=log]").getAttribute("href"), "#/log/search/SYN-C");
  await p.goBack();
  await p.locator(".sheet").waitFor({ state: "detached" });
  assert.ok(await last.evaluate(el => el === document.activeElement));
  assert.equal(await p.locator(".is-inspected").count(), 0);
  await tab(p, "today");
  await p.locator('.today-actions [data-peek="SYN-B"]').first().click();
  assert.equal(await next.isVisible(), false, "다른 종류의 조건으로 건너가지 않는다");
}));

test("넓은 화면에서 선택 표시와 차트 대상은 마지막으로 넘긴 종목과 같다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  await p.locator(".hold-open").first().click();
  await p.getByRole("button", { name: "다음 종목" }).click();
  assert.equal(await p.locator(".is-inspected").getAttribute("data-peek"), "SYN-C");
  await p.locator(".sheet [data-go=chart]").click();
  await p.locator("#root .chart-host canvas").first().waitFor();
  await p.locator("#root .selected-identity h2", { hasText: "Synthetic C" }).waitFor();
  assert.equal(await p.locator("#root .selected-identity h2").innerText(), "Synthetic C");
  assert.equal(await p.locator(".is-inspected").count(), 0);
}, { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false }));

test("세로에서 가로로 돌린 뒤에도 시트의 내용과 다음 종목이 보인다", { timeout: 60000 }, () => stage({ dense: true }, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  await p.locator(".hold-open").first().click();
  await p.locator(".sheet .rr").first().waitFor();
  await p.setViewportSize({ width: 844, height: 390 });
  const bodyVisible = () => p.waitForFunction(() => innerHeight - document.querySelector(".sheet-scroll").getBoundingClientRect().top >= 110);
  await bodyVisible();
  await p.getByRole("button", { name: "다음 종목" }).click();
  await bodyVisible();
  assert.equal(await p.locator(".sheet-title h2").innerText(), "Synthetic long holding 0");
}, { viewport: { width: 390, height: 844 } }));

test("화면이 좁아져 옆 칸이 사라지면 마지막으로 선택한 행으로 돌아간다", { timeout: 60000 }, () => stage({}, async ({ page: p, origin }) => {
  await p.goto(origin + "/log.html#/assets");
  await p.locator(".hold-open").first().click();
  await p.getByRole("button", { name: "다음 종목" }).click();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".sheet").waitFor({ state: "detached" });
  assert.ok(await p.locator(".hold-open").last().evaluate(el => el === document.activeElement));
  await p.locator(".hold-open").first().click();
  assert.equal(await p.locator(".sheet.is-side").count(), 0);
}, { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false }));

test("새로 불러오기: 같은 문서의 자산·오늘이 시장의 새 가격을 한 번만 반영한다", {timeout:60000}, () =>
  stage({onPublish: snapshot => {
    snapshot.watch[0].last=171;
    snapshot.macro[0].last=1321;
  }}, async ({page:p,origin,mock}) => {
    await p.goto(origin+"/log.html#/assets");
    const amount=()=>p.locator(".asset-header [data-actual-total] [data-krw]").getAttribute("data-krw");
    assert.equal(await amount(),"180");
    await tab(p,"today"); await p.locator(".today-actions").first().waitFor();
    await tab(p,"sise");
    const refresh=p.getByRole("button",{name:"새로 불러오기",exact:true});
    await refresh.click();
    await p.getByRole("button",{name:"갱신 중",exact:true}).waitFor();
    await refresh.waitFor();
    assert.equal(mock.seen.filter(r=>r.method==="POST").length,1);
    const requests=mock.seen.length;
    await tab(p,"assets");
    assert.equal(await amount(),"231");
    const result=await p.evaluate(async()=>{
      const {model}=(await import("/assets/store.js")).state;
      return [model.fx,model.quotes["SYN-A"].price,model.runs.length,model.openOrders.length];
    });
    assert.deepEqual(result,[1321,171,20,4]);
    assert.ok(!mock.seen.slice(requests).some(r=>r.path==="commits"||r.path.startsWith("git/trees/")));
    await tab(p,"today");
    await p.locator('.today-actions .today-quote b',{hasText:"171원"}).first().waitFor();
  }));

// Freeze idle scheduling and pause the first read of each operation before
// network I/O. This reproduces both settlement orders without timer guesses.
for (const mode of ["idle-first", "foreground-first", "foreground-already-running", "obsolete-idle-error"]) {
  test(`다시 읽기가 연결을 소유한다: ${mode}`, { timeout: 60000 }, () => stage({
    gift: true,
    onPublish: mode === "idle-first" ? snapshot => { snapshot.watch[0].last = 171; } : undefined,
  }, async ({ page:p, origin, mock, ctx }) => {
    await ctx.addInitScript(() => {
      const idle = [];
      window.requestIdleCallback = cb => idle.push(cb);
      window.cancelIdleCallback = () => {};
      window.startIdleRead = () => { for (const cb of idle.splice(0)) cb({didTimeout:false,timeRemaining:()=>50}); };
    });
    await p.goto(origin + "/log.html#/assets");
    await p.locator(".period-dock .slider").waitFor();
    await p.locator("[data-dock-more]").click();
    await p.locator("[data-compare-key=pension]").click();
    await p.locator("[data-unit=USD]").click();
    await p.locator(".gift-settings > summary").click();
    await p.locator("[data-gift-mode=without]").click();
    assert.equal(await p.locator("[data-gift-mode=without]").getAttribute("aria-pressed"),"true");
    const from = p.locator(".slider input[data-end=from]");
    await from.focus();
    await p.keyboard.press("ArrowRight");
    const date = await from.getAttribute("aria-valuetext");
    const gates = await p.evaluate(async () => {
      const {state} = await import("/assets/store.js");
      const fetchHere = window.fetch.bind(window), reads = [];
      const control = window.foregroundReadTest = {state, reads, first:state.model, startedRefresh:false, publishedBoard:false};
      window.saShell.ownerRefresh.subscribe(status => {
        if (status.board?.state === "pending") control.startedRefresh = true;
        if (status.board?.state === "done") control.publishedBoard = true;
      });
      window.fetch = async (url,opts) => {
        if (new URL(url,location.href).pathname === "/repos/achl0902-web/stock-advisor/commits") {
          const fail = await new Promise(resolve=>reads.push(resolve));
          if (fail) return new Response("{}",{status:401});
        }
        return fetchHere(url,opts);
      };
      return {light:control.first.light, started:reads.length};
    });
    assert.deepEqual(gates,{light:true,started:0});
    if (mode !== "foreground-already-running") {
      await p.evaluate(()=>window.startIdleRead());
      await p.waitForFunction(()=>window.foregroundReadTest.reads.length===1);
    }
    await p.locator("#refresh").click();
    const count = mode === "foreground-already-running" ? 1 : 2;
    await p.waitForFunction(n=>window.foregroundReadTest.reads.length===n,count);
    await p.evaluate(()=>{const c=window.foregroundReadTest;c.owner=c.state.repo;});
    assert.equal(await p.locator("#sync i.busy").count(),1);
    const take = (index,error=false) => p.evaluate(([i,e])=>window.foregroundReadTest.reads[i](e),[index,error]);
    const expectForeground = async () => {
      await p.waitForFunction(()=>!document.querySelector("#sync i.busy") &&
        document.querySelector("[data-gift-mode=actual]")?.getAttribute("aria-pressed")==="true");
      assert.equal(await p.evaluate(()=>{
        const c=window.foregroundReadTest;
        return c.state.repo===c.owner && !c.state.model.light && c.state.model!==c.first;
      }),true);
    };
    if (mode === "foreground-already-running") {
      await p.evaluate(()=>window.startIdleRead());
      assert.equal(await p.evaluate(()=>window.foregroundReadTest.reads.length),1);
      await take(0);
      await expectForeground();
    } else if (mode === "foreground-first") {
      await take(1);
      await expectForeground();
      await take(0);
    } else {
      const broken = mode === "obsolete-idle-error";
      const began = broken ? null : p.waitForRequest(r=>r.url().includes("/commits?per_page=1"));
      await take(0,broken);
      await began;
      if (mode === "idle-first") {
        // Let market data actually reach the current model while the foreground
        // repository read remains held by its independent fetch gate.
        await p.waitForFunction(() => window.foregroundReadTest.publishedBoard && !window.saShell.ownerRefresh.busy);
        assert.equal(await p.evaluate(() => window.foregroundReadTest.state.model.quotes["SYN-A"].price),171);
      }
      await p.waitForLoadState("networkidle");
      assert.equal(await p.evaluate(()=>{
        const c=window.foregroundReadTest;
        return c.state.repo===c.owner && c.state.model===c.first;
      }),true);
      assert.equal(await p.locator("#sync i.busy").count(),1,"전경 읽기가 끝나기 전 시장 게시 완료가 헤더를 지우면 안 된다");
      await take(1);
      await expectForeground();
    }
    await p.waitForLoadState("networkidle");
    await expectForeground();
    if (mode === "idle-first") {
      assert.equal(await p.evaluate(() => window.foregroundReadTest.state.model.quotes["SYN-A"].price),171);
    }
    assert.equal(await p.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
    assert.equal(await p.locator("[data-unit=USD]").getAttribute("aria-pressed"),"true");
    assert.equal(await from.getAttribute("aria-valuetext"),date);
    // The foreground repository read and the publication run are separate.
    // A load-state milestone can precede the Runner's POST or its completion.
    await p.waitForFunction(()=>window.foregroundReadTest.startedRefresh && !window.saShell.ownerRefresh.busy);
    assert.equal(mock.seen.filter(x=>x.method==="POST").length,1,"헤더의 불러오기는 기록을 다시 읽고 Runner 수집을 한 번 요청한다");
    assert.deepEqual(mock.dispatched,[{ref:"main",inputs:{target:"refresh"}}]);
    assert.deepEqual(mock.unexpected,[]);
  }));
}


test("자산 평가액은 바뀐 숫자만 차례로 굴리고 실제 텍스트와 단위는 처음부터 확정돼 있다", {timeout: 30000}, () => stage({}, async ({page: p, origin}) => {
  await p.goto(origin + "/log.html#/assets");
  const total = p.locator("[data-actual-total] [data-krw]");
  await total.waitFor();
  const change = () => p.evaluate(() => {
    document.querySelector("[data-compare-key=pension]").click();
    const el = document.querySelector("[data-actual-total] [data-krw]");
    const reels = el.querySelector(".asset-reels");
    return {
      text: el.textContent, krw: el.dataset.krw, height: el.closest(".total").offsetHeight,
      hidden: reels?.getAttribute("aria-hidden"),
      cells: [...reels.children].map(c => [c.dataset.reel, c.getAnimations()[0]?.effect.getTiming().delay ?? null]),
      other: document.querySelectorAll(".asset-period-label .asset-reels, .price-date .asset-reels, .hold-top small .asset-reels, .hold-sub > span:first-child .asset-reels, .breakdown-details .asset-reels").length,
    };
  });
  const up = await change();
  assert.equal(up.text, "390원");
  assert.equal(up.krw, "390");
  assert.equal(up.hidden, "true");
  assert.equal(up.other, 0);
  assert.deepEqual(up.cells, [["1\n2\n3", 0], ["8\n9", 45], ["0", null], ["원", null]]);
  const down = await change();
  assert.equal(down.text, "180원");
  assert.equal(down.krw, "180");
  await total.locator(".asset-reels").waitFor({ state: "detached" });
  assert.equal(await total.innerText(), down.text);
  assert.equal(await total.evaluate(el => el.closest(".total").offsetHeight), up.height);
  await p.evaluate(() => {
    for (const u of ["USD", "KRW", "USD"]) document.querySelector("[data-unit=" + u + "]").click();
  });
  await total.locator(".asset-reels").waitFor({ state: "detached" });
  assert.equal(await total.innerText(), "$0");
  assert.equal(await total.getAttribute("data-krw"), "180");
  const duringDrag = await p.evaluate(async () => {
    const slider = document.querySelector('.slider input[data-end="to"]');
    slider.value = 0;
    slider.dispatchEvent(new Event("input", {bubbles:true}));
    await new Promise(requestAnimationFrame);
    return document.querySelectorAll(".asset-reels").length;
  });
  assert.equal(duringDrag, 0);
}, {reducedMotion: "no-preference"}));

test("동작 줄이기에서는 계좌·통화 전환과 보유 목록에 롤러를 만들지 않는다", {timeout: 30000}, () => stage({}, async ({page: p, origin}) => {
  await p.goto(origin + "/log.html#/assets");
  await p.locator("[data-actual-total] [data-krw]").waitFor();
  assert.deepEqual(await p.evaluate(() => {
    const read = () => [document.querySelector("[data-actual-total]").textContent, document.querySelectorAll(".asset-reels").length];
    const first = read();
    document.querySelector("[data-compare-key=pension]").click();
    const added = read();
    document.querySelector("[data-unit=USD]").click();
    return [first, added, read()];
  }), [["180원", 0], ["390원", 0], ["$0", 0]]);
  await p.locator(".hold-top").first().scrollIntoViewIfNeeded();
  assert.equal(await p.locator(".asset-reels").count(), 0);
}));

test("처음 열 때는 멈춰 있고 바뀐 보유 금액만 보일 때 한 번 움직이며 차트 읽기와 다른 탭은 즉시 표시한다", {timeout: 30000}, () => stage({}, async ({page: p, origin}) => {
  await p.addInitScript(() => {
    window.rolls = [];
    new MutationObserver(changes => {
      for (const change of changes) for (const node of change.addedNodes) {
        if (node.classList?.contains("asset-reels")) {
          window.rolls.push(node.closest("[data-asset-figure]")?.dataset.assetFigure ?? node.closest(".hold")?.dataset.peek ?? "total");
        }
      }
    }).observe(document, {childList: true, subtree: true});
  });
  await p.goto(origin + "/log.html#/assets");
  const line = p.locator(".line");
  await line.waitFor();
  assert.deepEqual(await p.evaluate(() => window.rolls.filter(k => ["total","profit","return"].includes(k))), []);
  const box = await line.boundingBox();
  await line.dispatchEvent("pointerdown", {pointerType: "touch", clientX: box.x + 8, clientY: box.y + 80, buttons: 1});
  assert.equal(await p.locator("[data-actual-total]").innerText(), await p.locator(".ln-selected b").innerText());
  await line.dispatchEvent("pointerup", {pointerType: "touch"});
  assert.equal(await p.locator("[data-actual-total]").innerText(), "180원");
  // 계좌를 바꿔 달라진 보유 행은 화면 밖에 있다가 처음 보일 때 움직인다.
  await p.locator("[data-compare-key=pension]").evaluate(el => el.click());
  await earlier(p); // 끝날을 옮기면 보유 금액이 그날 값으로 바뀐다
  const row = p.locator('.hold[data-peek="SYN-A"]');
  await row.evaluate(el => el.scrollIntoView({block:"center"}));
  await p.waitForFunction(() => window.rolls.includes("SYN-A"));
  await p.waitForFunction(() => !document.querySelector('.hold[data-peek="SYN-A"] .asset-reels'));
  await p.evaluate(() => scrollTo(0, 0));
  await row.evaluate(el => el.scrollIntoView({block:"center"}));
  await tab(p, "today");
  await p.locator(".today-page").waitFor();
  assert.deepEqual(await p.evaluate(() => [window.rolls.filter(x => x === "SYN-A").length, window.rolls.filter(x => x === "total").length, document.querySelectorAll(".asset-reels").length]), [1, 2, 0]);
}, {reducedMotion: "no-preference"}));


test("모바일 자산 탭: 손익·수익률, 차트 평가액·원금과 성과 상세가 기존 숫자로 읽힌다", {timeout:45000}, () => stage({}, async ({page:p,origin}) => {
  await p.addInitScript(() => {
    window.motionEvidence = {};
    new MutationObserver(changes => {
      for (const {addedNodes} of changes) for (const strip of addedNodes) {
        if (!strip.classList?.contains("asset-reels")) continue;
        const el = strip.parentElement, k = el?.dataset.assetFigure;
        if (!k || (k === "holding-return" && el.closest(".hold")?.dataset.peek !== "SYN-A")) continue;
        const stable = el.firstElementChild, styles = getComputedStyle(stable), rendered = strip.getBoundingClientRect();
        window.motionEvidence[k] = {
          text: stable.textContent, hidden: strip.getAttribute("aria-hidden"), layout: rendered.width > 2 && rendered.height > 2,
          matchingSize: styles.fontSize === getComputedStyle(el.closest(".fig")).fontSize,
          fixed: [...strip.children].filter(c => !/\d/.test(c.dataset.reel)).every(c => c.getAnimations().length === 0),
        };
      }
    }).observe(document,{subtree:true,childList:true});
  });
  await p.goto(origin + "/log.html#/assets");
  await p.locator("[data-actual-total]").waitFor();
  await p.locator("[data-compare-key=pension]").evaluate(el=>el.click()); // 값이 실제로 바뀐 때만 굴린다
  // 화면 밖에 있던 성과 상세는 나중에 내려가 봐도 뒤늦게 움직이지 않고, 보이는 동안 바뀌면 굴린다
  await p.waitForFunction(()=>!!window.motionEvidence.profit);
  await p.locator('[data-asset-figure="opening"]').evaluate(el=>el.scrollIntoView({block:"center"}));
  await p.waitForTimeout(300);
  assert.deepEqual(await p.evaluate(()=>["opening","closing","principal"].filter(k=>window.motionEvidence[k])),[]);
  // 묶음마다 화면에 올려 둔 채 계좌를 뺐다 다시 넣어, 지금 보이는 값으로 움직인 증거를 얻는다.
  // WebKit은 위쪽 보유 목록이 길어지면 상세가 화면 밖으로 밀리므로, 전부 들어오는 높이에서 잰다.
  const normal = p.viewportSize();
  await p.setViewportSize({ ...normal, height: 4000 });
  const change = async group => {
    for (let i=0;i<2;i++) {
      await p.evaluate(()=>{window.motionEvidence={};});
      await p.locator("[data-compare-key=pension]").evaluate(el=>el.click());
      await p.waitForFunction(group=>group.every(k=>window.motionEvidence[k]),group);
    }
  };
  for (const group of [["profit","return"], ["chart-value","chart-principal"], ["opening","closing","principal"], ["holding-return"]]) {
    if (group[0] === "holding-return") { await p.setViewportSize(normal); await earlier(p); } else await change(group);
    for (const k of group) {
      const f = p.locator('[data-asset-figure="'+k+'"]').first();
      await f.evaluate(el=>el.scrollIntoView({block:"center"}));
      await p.waitForFunction(k=>!!window.motionEvidence[k],k);
      const evidence = await p.evaluate(k=>window.motionEvidence[k],k);
      assert.equal(evidence.text, await f.textContent(), k);
      assert.ok(evidence.layout && evidence.matchingSize && evidence.fixed && evidence.hidden === "true", JSON.stringify([k,evidence]));
    }
  }
  const chart = p.locator(".ln-selected");
  assert.match(await chart.locator("small").innerText(), /투자원금/);
  const line = p.locator(".line").first();
  await line.evaluate(el=>el.scrollIntoView({block:"center"}));
  await line.focus(); await line.press("Home");
  assert.equal(await chart.locator(".asset-reels").count(),0,"선택한 날짜의 값은 즉시 표시");
  await line.press("End");
  assert.equal(await chart.locator(".asset-reels").count(),0);
  const motionText = await p.locator(".perf b").allTextContents();
  // WebKit can acknowledge emulation before it delivers the real change event.
  assert.equal(await p.evaluate(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    media.addEventListener("change", event => { window.assetReduceApplied = event.matches; }, {once:true});
    return media.matches;
  }),false);
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.waitForFunction(() => window.assetReduceApplied === true && matchMedia("(prefers-reduced-motion: reduce)").matches);
  assert.equal(await p.locator(".asset-reels").count(),0,"진행 중인 롤링은 설정 반영 시 제거");
  await p.locator("[data-compare-key=pension]").evaluate(el=>{el.click();el.click();});
  assert.deepEqual(await p.locator(".perf b").allTextContents(), motionText,"감소 설정에서도 같은 표시 금액과 부호");
  assert.equal(await p.locator(".asset-reels").count(),0);
},{reducedMotion:"no-preference"}));

test("확정 기간 변경에서만 롤링하고 같은 값으로 돌아온 자산 탭·드래그와 동작 줄이기는 즉시 표시한다", {timeout:45000}, () => stage({
  configureBoard(board) { board["networth--history.json"].v.main[0] -= 20; },
}, async ({page:p,origin}) => {
  await p.addInitScript(() => {
    window.assetRollEvents = [];
    new MutationObserver(changes => {
      for (const {addedNodes} of changes) for (const strip of addedNodes) {
        if (!strip.classList?.contains("asset-reels")) continue;
        const el = strip.parentElement;
        const key = el?.dataset.assetFigure ?? (el?.closest("[data-actual-total]") ? "total" : null);
        if (key) window.assetRollEvents.push([key, el.textContent]);
      }
    }).observe(document, {subtree:true,childList:true});
  });
  await p.goto(origin + "/log.html#/assets");
  const profit = p.locator('[data-asset-figure="profit"]');
  await profit.waitFor();
  const take = () => p.evaluate(() => window.assetRollEvents.splice(0));
  const rolls = () => p.waitForFunction(() => window.assetRollEvents.some(([k]) => k === "profit"), null, {timeout:4000});
  const dock = p.locator(".period-dock");
  const before = await profit.textContent();
  await take();
  await dock.locator("[data-dock-period='7']").click();
  await rolls();
  const after = await profit.textContent();
  assert.notEqual(after, before, "기간이 바뀌어 실제 표시 손익이 달라진다");
  assert.ok((await take()).some(([k, v]) => k === "profit" && v === after));

  await tab(p, "sise");
  await p.locator("#view").waitFor({state:"hidden"});
  await tab(p, "assets");
  await profit.waitFor();
  await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.deepEqual(await take(), [], "같은 값으로 돌아오면 움직이지 않는다");
  assert.equal(await profit.textContent(), after);
  assert.equal(await dock.locator("[data-dock-period='7']").getAttribute("aria-pressed"), "true");

  const end = dock.locator('input[data-end="to"]');
  const duringDrag = await end.evaluate(async el => {
    el.value = +el.value - 2;
    el.dispatchEvent(new Event("input", {bubbles:true}));
    await new Promise(requestAnimationFrame);
    return document.querySelectorAll(".asset-reels").length;
  });
  assert.equal(duringDrag,0,"드래그 중에는 수치를 즉시 표시");
  const dragged = await profit.textContent();
  assert.notEqual(dragged, after);
  // Ignore delayed observations from off-screen values on tab return. Only the
  // freshly committed result should be counted below.
  await take();
  await end.dispatchEvent("change");
  await rolls();
  assert.ok((await take()).some(([k,v]) => k === "profit" && v === dragged));

  await p.emulateMedia({reducedMotion:"reduce"});
  await p.waitForFunction(() => matchMedia("(prefers-reduced-motion: reduce)").matches && !document.querySelector(".asset-reels"));
  await take(); // 설정을 켜기 전에 시작한 움직임은 세지 않는다
  await dock.locator("[data-dock-period='all']").click();
  await tab(p,"sise");
  await p.locator("#view").waitFor({state:"hidden"});
  await tab(p,"assets");
  await profit.waitFor();
  assert.equal(await profit.textContent(),before);
  assert.equal((await take()).length,0);
  assert.equal(await p.locator(".asset-reels").count(),0);
},{reducedMotion:"no-preference"}));
