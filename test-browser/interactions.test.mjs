// 자산·오늘의 이어지는 조작: 마지막으로 본 뒤, 붙는 총액, 구간 재기, 시트 연결·넘김, 비중 막대, 당겨서 갱신, 접근 레일, 접힘, 모양 전환.
import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

async function stage(run, { reduced = "no-preference", options = {}, seen, script = false, path = "/log.html#/assets" } = {}) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: reduced });
    const mock = await mockProduction(ctx, origin, { expanded: true, long: true, fullRoutes: true, f3Orders: true, ...options });
    const p = await ctx.newPage(), errors = [];
    p.on("pageerror", e => errors.push(String(e)));
    if (script) await p.addInitScript(() => { const native = CSS.supports.bind(CSS); CSS.supports = (...a) => /animation-timeline/.test(a[0]) ? false : native(...a); });
    if (seen) await p.addInitScript(v => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("sa:seen", JSON.stringify(v)); } }, seen);
    await p.goto(origin + path);
    await run(p, { mock, ctx, origin });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}
// WebKit에는 CDP가 없어 실제 TouchEvent를 만들어 보낸다. 브라우저 스크롤 판정은 실물 기기에서 확인한다.
const drag = (p, selector, points) => p.evaluate(async ([selector, points]) => {
  const target = document.querySelector(selector);
  const send = (type, [x, y] = []) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    e.touches = x == null ? [] : [{ clientX: x, clientY: y, identifier: 1 }];
    target.dispatchEvent(e);
    return e.defaultPrevented;
  };
  send("touchstart", points[0]);
  let held = false;
  for (const at of points.slice(1)) { held = send("touchmove", at) || held; await new Promise(r => setTimeout(r, 16)); }
  window.finishDrag = () => send("touchend");
  return held;
}, [selector, points]);
const line = (from, to, n = 8) => Array.from({ length: n + 1 }, (_, i) => from.map((v, k) => v + (to[k] - v) * i / n));

for (const reduced of ["no-preference", "reduce"]) test(`마지막으로 본 평가액과의 차이는 실제 지금 값에서만 보이고 기준은 떠날 때 저장한다 (${reduced})`, { timeout: 60000 }, () => stage(async p => {
  const note = p.locator("[data-since]");
  await note.waitFor();
  assert.match(await note.innerText(), /마지막으로 본 뒤 \+30원/);
  assert.match(await note.innerText(), /입출금 포함/);
  await p.locator("[data-compare-key=pension]").evaluate(el => el.click());
  assert.equal(await note.count(), 0, "본 적 없는 계좌 조합과는 비교하지 않는다");
  await p.locator("[data-compare-key=pension]").evaluate(el => el.click());
  await note.waitFor();
  await p.locator("[data-unit=USD]").evaluate(el => el.click());
  await p.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem("sa:seen")));
  assert.equal(saved["bio+main"].v, 180);
  assert.equal(saved["bio+main+pension"].v, 390);
  await p.reload();
  await p.locator("[data-actual-total]").waitFor();
  assert.equal(await note.count(), 0, "같은 값이면 아무 말도 하지 않는다");
}, { reduced, seen: { "bio+main": { v: 150, at: Date.parse("2026-12-01T03:00:00Z") } } }));

for (const mode of ["scroll-timeline", "script", "reduce"]) test(`총액 숫자 하나가 스크롤만큼 이어져 상단 띠에 앉고 되돌리면 그대로 풀린다 (${mode})`, { timeout: 45000 }, () => stage(async p => {
  const bar = p.locator("[data-asset-mini]"), total = p.locator("[data-actual-total]");
  await total.waitFor();
  // CSS가 스크롤을 직접 따라가지 못하는 브라우저와 같은 조건
  if (mode === "script") await p.addStyleTag({ content: "[data-total], .asset-mini, .asset-mini::before, .asset-mini > * { animation: none !important; }" });
  const at = y => p.evaluate(async y => {
    scrollTo(0, y);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    const read = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return { h: r.height, y: r.top + r.height / 2, on: +s.opacity * (s.visibility === "visible") }; };
    return { big: read(document.querySelector("[data-total]")), small: read(document.querySelector("[data-asset-mini] b")) };
  }, y);
  const path = [];
  for (let y = 0; y <= 260; y += 4) path.push(await at(y));
  assert.ok(path[0].big.on === 1 && path[0].small.on === 0);
  assert.ok(path.at(-1).small.on === 1);
  for (const x of path) if (x.big.y > 48) assert.ok(x.big.on + x.small.on > .95, "숫자가 사라지는 구간이 없다 " + JSON.stringify(x));
  if (mode !== "reduce") {
    for (let i = 1; i < path.length; i++) {
      assert.ok(path[i].big.h <= path[i - 1].big.h + .5, "계속 작아진다");
      assert.ok(path[i - 1].big.h - path[i].big.h < 4, "한 번에 튀지 않는다 " + JSON.stringify([path[i - 1], path[i]]));
    }
    const swap = path.findIndex(x => x.small.on > .5);
    assert.ok(Math.abs(path[swap - 1].big.y - path[swap].small.y) < 6 && Math.abs(path[swap - 1].big.h - path[swap].small.h) < 8, JSON.stringify([path[swap - 1], path[swap]]));
    const back = await at(100), there = path[25];
    assert.ok(Math.abs(back.big.h - there.big.h) < 1, "되돌리면 같은 자리로 풀린다");
  } else assert.ok(path.every(x => Math.abs(x.big.h - path[0].big.h) < 1), "동작 줄이기에서는 크기가 바뀌지 않는다");
  await at(400);
  assert.equal(await bar.locator("b").innerText(), await total.innerText());
  assert.match(await bar.locator("b").innerText(), /원$/);
  assert.ok(await bar.evaluate(el => [...el.querySelectorAll("b, b *")].every(x => +getComputedStyle(x).opacity === 1)), "줄어든 총액에서도 단위까지 보인다");
  assert.deepEqual(await bar.evaluate(el => [el.tabIndex, el.getAttribute("aria-hidden")]), [-1, "true"]);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await bar.click();
  await p.waitForFunction(() => scrollY < 2 && getComputedStyle(document.querySelector("[data-asset-mini]")).visibility === "hidden");
}, { reduced: mode === "reduce" ? "reduce" : "no-preference", script: mode === "script" }));

test("차트를 길게 눌러 끌거나 Shift+방향키로 두 기록의 평가액 차이를 잰다", { timeout: 45000 }, () => stage(async p => {
  const chart = p.locator(".asset-lens").first(), span = chart.locator(".ln-span"), tip = chart.locator(".ln-tip");
  await chart.waitFor();
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox(), at = f => ({ pointerType: "touch", isPrimary: true, buttons: 1, clientX: box.x + 8 + (box.width - 16) * f, clientY: box.y + 90 });
  await chart.dispatchEvent("pointerdown", at(0));
  await chart.dispatchEvent("pointermove", at(.5));
  await p.waitForTimeout(450);
  assert.equal(await span.isVisible(), false, "바로 끌면 원래처럼 날짜만 읽는다");
  await chart.dispatchEvent("pointerup", at(.5));
  await chart.dispatchEvent("pointerdown", at(0));
  await span.waitFor({ state: "visible" });
  await chart.dispatchEvent("pointermove", at(1));
  assert.match(await tip.innerText(), /^\+30원 \+20\.0%/);
  assert.match(await tip.innerText(), /평가액 차이\(입출금 포함\)/);
  assert.ok(await p.evaluate(() => { const t = document.querySelector(".asset-lens .ln-tip").getBoundingClientRect(); return [...document.querySelectorAll(".perf b, .asset-period-label")].every(x => x.getBoundingClientRect().bottom <= t.top) && t.left >= 0; }), "잰 값이 손익·수익률·기간을 덮지 않는다");
  await chart.dispatchEvent("pointerup", at(1));
  assert.equal(await tip.isVisible(), true, "손을 떼도 결과를 읽을 수 있다");
  assert.equal(await p.locator("[data-actual-total]").innerText(), "180원");
  await chart.dispatchEvent("pointerdown", at(.2));
  assert.equal(await span.isVisible(), false);
  await chart.dispatchEvent("pointerup", at(.2));
  await chart.focus();
  await chart.press("Home");
  for (let i = 0; i < 20; i++) await chart.press("Shift+ArrowRight");
  assert.match(await p.locator(".ln-selected [data-span]").first().innerText(), /구간 \+30원 \+20\.0%/);
  await chart.press("ArrowLeft");
  assert.equal(await p.locator("[data-span]:not(.ln-tip)").count(), 0);
}));

for (const reduced of ["no-preference", "reduce"]) test(`시트는 누른 종목명에서 이어지고 옆으로 밀면 이웃 종목으로 넘어간다 (${reduced})`, { timeout: 60000 }, () => stage(async p => {
  const first = p.locator(".hold-open").first();
  await first.evaluate(el => el.scrollIntoView({ block: "center" }));
  assert.equal(await p.evaluate(() => { document.querySelector(".hold-open").click(); return !!document.querySelector(".sheet-lift"); }), reduced !== "reduce");
  await p.locator(".sheet-lift").waitFor({ state: "detached" });
  const title = p.locator(".sheet-title h2");
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".sheet-title h2")).opacity === "1");
  const name = await title.innerText();
  await p.waitForTimeout(450);
  assert.equal(await drag(p, ".sheet-body", line([300, 700], [180, 704])), true);
  await p.evaluate(() => finishDrag());
  await p.waitForFunction(n => document.querySelector(".sheet-title h2").textContent !== n, name);
  assert.match(await p.locator(".sheet-steps span").innerText(), /^2 \//);
  await drag(p, ".sheet-body", line([120, 700], [260, 700]));
  await p.evaluate(() => finishDrag());
  await p.waitForFunction(n => document.querySelector(".sheet-title h2").textContent === n, name);
  await drag(p, ".sheet-body", line([120, 700], [260, 700]));
  await p.evaluate(() => finishDrag());
  assert.equal(await title.innerText(), name, "첫 종목에서는 더 넘어가지 않는다");
  assert.equal(await p.locator(".sheet-body").evaluate(el => el.style.transform), "");
  await drag(p, ".sheet-body", line([200, 700], [216, 640]));
  await p.evaluate(() => finishDrag());
  assert.equal(await title.innerText(), name, "세로로 읽는 동작은 종목을 바꾸지 않는다");
}, { reduced }));

for (const reduced of ["no-preference", "reduce"]) test(`비중 막대는 도넛과 같은 비율이고 도넛·정렬·목록을 그대로 둔다 (${reduced})`, { timeout: 45000 }, () => stage(async p => {
  const toggle = p.locator("[data-weight-toggle]"), bars = p.locator("[data-weight-bar]");
  await toggle.waitFor();
  assert.ok((await toggle.boundingBox()).height >= 44);
  assert.equal(await bars.first().isVisible(), false);
  const text = await p.locator(".holds").innerText();
  await toggle.click();
  await p.waitForFunction(() => document.querySelector("[data-weights]").classList.contains("is-spread") && !document.querySelector("[data-weight-bar]").getAnimations().length);
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  const seen = await p.evaluate(() => {
    const share = i => +document.querySelector(`[data-arc-index="${i}"]`).dataset.arcShare;
    const all = [...document.querySelectorAll("[data-weight-bar]")].map(b => [b.getBoundingClientRect().width, share(b.dataset.weightBar)]);
    const top = all.reduce((a, b) => b[1] > a[1] ? b : a);
    return all.every(([w, s]) => Math.abs(w / top[0] - s / top[1]) < .02) && all.length;
  });
  assert.ok(seen >= 2);
  assert.equal(await p.locator(".holds").innerText(), text);
  assert.equal(await p.locator(".donut").isVisible(), true);
  await toggle.click();
  await p.waitForFunction(() => !document.querySelector("[data-weights]").classList.contains("is-spread"));
}, { reduced }));

test("당겨서 새로 불러오기는 충분히 당겼을 때 한 번만 요청하고 바뀐 종목 줄만 표시한다", { timeout: 60000 }, () => stage(async (p, { mock }) => {
  await p.locator("[data-actual-total]").waitFor();
  await p.waitForLoadState("networkidle");
  const sync = p.locator("#sync"), before = await sync.innerText();
  await drag(p, ".asset-header", line([200, 150], [202, 190]));
  assert.match(await sync.innerText(), /당겨서 새로 불러오기/);
  await p.evaluate(() => finishDrag());
  assert.equal(await sync.innerText(), before);
  assert.equal(mock.dispatched.length, 0, "조금 당기면 요청하지 않는다");
  await p.evaluate(() => { // 짧은 표시를 놓치지 않게 생기는 순간을 적는다
    window.marked = [];
    new MutationObserver(() => window.marked.push(...[...document.querySelectorAll(".hold.is-changed")].map(x => x.dataset.peek)))
      .observe(document.querySelector("#view"), { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  });
  await drag(p, ".asset-header", line([200, 150], [202, 260]));
  assert.match(await sync.innerText(), /놓으면 새로 불러오기/);
  await p.evaluate(() => finishDrag());
  await p.waitForFunction(() => document.querySelector(".stage-line").dataset.stage === "waiting");
  assert.equal(await p.locator("[data-elapsed]").getAttribute("aria-hidden"), "true", "매초 바뀌는 시간은 낭독하지 않는다");
  await p.waitForFunction(() => window.marked?.length, null, { timeout: 15000 });
  assert.deepEqual(await p.evaluate(() => [...new Set(window.marked)]), ["SYN-A"]);
  await p.waitForFunction(() => /1종목 바뀜/.test(document.querySelector("#sync").textContent));
  assert.equal(mock.dispatched.length, 1);
  await p.locator("[data-compare-key=pension]").evaluate(el => el.click());
  assert.equal(await p.locator(".hold.is-changed").count(), 0, "계좌 변경은 시세 변화로 표시하지 않는다");
}, { options: { onPublish: s => { s.watch.find(x => x.code === "SYN-A").last = 171; } } }));

test("새 시세로 바뀐 종목에만 이전 값이 남았다 사라지고 금액 자리와 글자는 그대로다", { timeout: 60000 }, () => stage(async p => {
  const row = p.locator('.hold[data-peek="SYN-A"]');
  await row.waitFor();
  await p.waitForLoadState("networkidle");
  const amount = row.locator(".hold-top [data-krw]"), was = p.locator(".hold-was"), before = await amount.textContent();
  await drag(p, ".asset-header", line([200, 150], [202, 260]));
  await p.evaluate(() => finishDrag());
  await p.waitForFunction(() => /1종목 바뀜/.test(document.querySelector("#sync").textContent), null, { timeout: 15000 });
  assert.equal(await was.count(), 0, "목록이 화면 밖이면 보일 때까지 기다린다");
  const place = () => row.evaluate(el => { const r = el.querySelector(".hold-top [data-krw]").getBoundingClientRect(), w = el.querySelector(".hold-was")?.getBoundingClientRect(), n = document.createRange(); n.selectNodeContents(el.querySelector(".hold-open")); const m = n.getBoundingClientRect(), hit = (a, b) => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5; return { x: r.right, dy: r.top - el.getBoundingClientRect().top, height: el.offsetHeight, clash: !!w && (hit(w, r) || hit(w, m) || w.left < 0) }; });
  await row.evaluate(el => el.scrollIntoView({ block: "center" }));
  await was.waitFor();
  assert.match(await was.innerText(), new RegExp(before.replace(/[$.]/g, "\\$&")));
  assert.equal(await was.getAttribute("aria-hidden"), "true");
  await p.waitForTimeout(500);
  const during = await place();
  assert.equal(during.clash, false, "이전 값이 지금 금액이나 이름을 덮지 않는다");
  assert.notEqual(await amount.textContent(), before);
  await was.waitFor({ state: "detached", timeout: 5000 });
  assert.deepEqual(await place(), during, "사라질 때 줄이 움직이지 않는다");
  await p.locator("[data-dock-period='7']").click();
  await p.locator("[data-compare-key=pension]").evaluate(el => el.click());
  await p.waitForTimeout(300);
  assert.equal(await was.count(), 0, "기간·계좌 변경에는 나오지 않는다");
  // 이름이 길어 왼쪽에 자리가 없으면 금액 위에 서고, 그래도 이름과 금액을 덮지 않는다
  await row.evaluate(async el => {
    const m = await import("/assets/asset-glance.js");
    el.querySelector(".hold-open").textContent = "합성 기술이전바이오액티브 증권상장지수";
    m.markChanged(document.querySelector("#view"), new Map([["holding:SYN-A:value", "1,234만원"]]), Date.now() + 1e9);
    el.scrollIntoView({ block: "center" });
  });
  await was.waitFor();
  await p.waitForTimeout(400);
  assert.equal(await was.innerText(), "이전 1,234만원");
  assert.equal((await place()).clash, false);
}, { options: { onPublish: s => { s.watch.find(x => x.code === "SYN-A").last = 171; } } }));

// 두 계좌가 모두 늦든 한 계좌만 늦든 같은 날 기록으로 맞춘 목록이 보이고, 지연 표시는 늦은 종목에만 붙는다.
for (const [codes, reduced] of [[["SYN-A", "SYN-C"], "no-preference"], [["SYN-A"], "no-preference"], [["SYN-A", "SYN-C"], "reduce"]]) test(`새 종가가 확인된 종목만 날짜 밑줄이 이어졌다 사라진다 (${codes.join("·")}, ${reduced})`, { timeout: 60000 }, () => stage(async p => {
  const row = p.locator('.hold[data-peek="SYN-A"]'), late = p.locator(".is-late"), peeks = l => l.evaluateAll(all => all.map(x => x.closest(".hold").dataset.peek).sort());
  await p.locator(".price-status.error").waitFor();
  await p.waitForLoadState("networkidle");
  assert.deepEqual(await peeks(late), codes);
  assert.match(await late.first().innerText(), /^지연 종가 /);
  assert.equal(await late.first().evaluate(el => { const w = document.createElement("i"); w.style.color = "var(--warn)"; el.append(w); const warn = getComputedStyle(w).color; w.remove(); const c = getComputedStyle(el); return c.textDecorationStyle === "dotted" && c.color === warn; }), true);
  assert.match(await p.locator("[data-actual-basis]").innerText(), /이력 대체/, "현재 값과 섞지 않고 같은 날 이력임을 밝힌다");
  assert.notEqual(await p.locator("[data-actual-total]").innerText(), "–");
  await drag(p, ".asset-header", line([200, 150], [202, 260]));
  await p.evaluate(() => finishDrag());
  await p.locator(".price-status.error").waitFor({ state: "detached", timeout: 20000 });
  await row.waitFor();
  assert.equal(await late.count(), 0);
  const settled = p.locator(".is-settled"), height = await row.evaluate(el => el.offsetHeight);
  assert.equal(await settled.count(), 0, "보일 때까지 기다린다");
  await row.evaluate(el => el.scrollIntoView({ block: "center" }));
  if (reduced === "reduce") { await p.waitForTimeout(400); assert.equal(await settled.count(), 0); return; }
  await settled.first().waitFor();
  assert.deepEqual(await peeks(settled), codes, "늦었던 종목에만 나온다");
  assert.match(await settled.first().innerText(), /종가 /);
  assert.deepEqual(await settled.evaluateAll(all => all.filter(x => { const a = x.getBoundingClientRect(), b = x.closest(".hold").getBoundingClientRect(); return a.height > 24 || a.width < 40 || a.right > b.right + .5 || a.bottom > b.bottom + .5; }).length), 0, "날짜가 한 줄로 자기 줄 안에 선다");
  assert.equal(await row.evaluate(el => el.offsetHeight), height, "표시가 줄 높이를 바꾸지 않는다");
  await p.waitForFunction(() => !document.querySelector(".is-settled"), null, { timeout: 5000 });
  assert.equal(await row.evaluate(el => el.offsetHeight), height);
}, { reduced, options: {
  configureBoard: b => { const s = b["market--snapshot.json"]; s.stale_quotes = s.watch.filter(x => codes.includes(x.code)).map(x => ({ sym: x.yf || x.code, date: x.date, expected: "2026-12-04" })); },
  onPublish: s => { s.stale_quotes = []; },
} }));

test("접근 레일의 점은 관심가까지 남은 비율과 같고, 펼침은 열린 만큼 되돌아 닫힌다", { timeout: 60000 }, () => stage(async p => {
  const box = p.locator(".return-bridge"), summary = box.locator("summary");
  await summary.waitFor();
  await summary.evaluate(el => el.scrollIntoView({ block: "center" }));
  const shut = await box.evaluate(el => el.offsetHeight);
  await summary.click();
  assert.equal(await box.evaluate(el => el.open), true, "내용은 바로 열린다");
  await p.waitForFunction(() => !document.querySelector(".return-bridge").getAnimations().length);
  assert.ok(await box.evaluate(el => el.offsetHeight) > shut);
  await summary.press("Enter");
  await p.waitForFunction(() => !document.querySelector(".return-bridge").open);
  assert.equal(await box.evaluate(el => el.offsetHeight), shut);
  await summary.click(); await summary.click(); await summary.click();
  await p.waitForFunction(() => !document.querySelector(".return-bridge").getAnimations().length);
  assert.equal(await box.evaluate(el => el.open && !el.hasAttribute("data-folding")), true, "빠르게 눌러도 마지막 선택으로 끝난다");
  await p.locator("#tabbar a[data-tab=today]").click();
  const rail = p.locator(".today-ref .near-rail").first();
  await rail.waitFor();
  const { near, text } = await rail.evaluate(el => ({ near: +el.style.getPropertyValue("--near"), text: el.closest("a").querySelector(".today-result").textContent }));
  assert.ok(Math.abs((1 - near) * 20 - parseFloat(text)) < .06, text);
}));

for (const reduced of ["no-preference", "reduce"]) test(`화면 모양은 바로 저장되고 전환 표식을 남기지 않는다 (${reduced})`, { timeout: 45000 }, () => stage(async p => {
  await p.locator("[data-actual-total]").waitFor();
  await p.locator(".theme-btn").first().click();
  await p.locator('.theme-menu [data-palette="silver"]').first().click();
  await p.waitForFunction(() => document.documentElement.dataset.palette === "silver" && !document.documentElement.hasAttribute("data-look-change"));
  assert.equal(await p.evaluate(() => localStorage.getItem("sa:theme")), "silver");
}, { reduced }));

test("글자를 240%로 키운 320px 화면에서도 보유 목록이 넘치거나 겹치지 않는다", { timeout: 40000 }, () => stage(async p => {
  await p.setViewportSize({ width: 320, height: 844 });
  await p.locator(".holds .hold").first().waitFor();
  const read = () => p.evaluate(() => {
    const box = s => document.querySelector(s).getBoundingClientRect();
    const a = box("[data-hold-sort]"), b = box("[data-weight-toggle]");
    return { over: document.documentElement.scrollWidth - innerWidth, overlap: Math.min(a.right, b.right) - Math.max(a.left, b.left) > .5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > .5 };
  });
  assert.deepEqual(await read(), { over: 0, overlap: false });
  await p.evaluate(() => { for (const [e, size] of [...document.querySelectorAll("body *")].filter(e => e instanceof HTMLElement).map(e => [e, parseFloat(getComputedStyle(e).fontSize)])) if (size) e.style.fontSize = `${size * 2.4}px`; });
  assert.deepEqual(await read(), { over: 0, overlap: false });
  await p.addStyleTag({ content: "body * { letter-spacing: .09em !important }" }); // 기기마다 다른 넓은 한글 글꼴
  assert.deepEqual(await read(), { over: 0, overlap: false });
}, { reduced: "reduce", options: { large: true, long: false } }));

test("머리글은 네 탭에서 같은 자리·같은 문구이고 시장에서도 당겨서 한 번만 새로 부른다", { timeout: 60000 }, () => stage(async (p, { mock }) => {
  await p.locator("[data-actual-total]").waitFor();
  await p.waitForLoadState("networkidle");
  const look = () => p.evaluate(() => [...document.querySelectorAll("header.top :is(#sync, #sync-open, .theme-btn, #refresh, #settings-link)")].map(el => { const r = el.getBoundingClientRect(); return [el.id || "theme", r.x, r.y, r.width, r.height].map(v => typeof v === "number" ? Math.round(v) : v).join(); }).concat(document.querySelector("#sync").innerText));
  const seen = {};
  for (const tab of ["assets", "today", "sise", "log"]) {
    await p.locator(`#tabbar [data-tab=${tab}]`).click();
    await p.locator({ assets: ".asset-header", today: ".today-page", sise: ".selected-price", log: ".log-intro" }[tab]).first().waitFor();
    await p.waitForTimeout(400);
    seen[tab] = await look();
    assert.equal(await p.locator("header:visible #refresh").count(), 1);
  }
  for (const tab of ["today", "sise", "log"]) assert.deepEqual(seen[tab], seen.assets, tab);
  await p.locator("#tabbar [data-tab=sise]").click();
  await p.locator(".w-row").first().waitFor();
  await p.evaluate(() => scrollTo(0, 0));
  const open = p.locator("#sync-open");
  await open.click();
  await p.locator("#sync-detail li").first().waitFor();
  assert.match(await p.locator("#sync-detail").textContent(), /시세 수집[\s\S]*자산 이력/);
  await open.click();
  assert.equal(await p.locator("#sync-detail").evaluate(el => el.hidden), true, "접힘 상태는 움직임을 기다리지 않는다");
  await p.locator("#sync-detail").waitFor({ state: "hidden" });
  await drag(p, ".quick-symbols", line([200, 150], [202, 260]));
  assert.match(await p.locator("#sync").innerText(), /놓으면 새로 불러오기/);
  await p.evaluate(() => finishDrag());
  await p.locator('header.top[data-stage="waiting"]').waitFor();
  assert.equal(mock.dispatched.length, 1);
}));

test("시트가 내려가는 동안 누른 다음 종목이 바로 열리고 뒤로 가기는 한 번에 닫는다", { timeout: 60000 }, () => stage(async p => {
  const rows = p.locator(".hold-open");
  await rows.first().click();
  const first = await p.locator(".sheet-title h2").textContent();
  await p.waitForFunction(() => !document.querySelector(".sheet-panel").getAnimations().length);
  // 닫힘이 끝나기 전의 순간을 붙잡아, 뒤 화면이 이미 눌리는 상태인지 본다
  const free = await p.evaluate(async () => {
    document.querySelector(".sheet-x").click();
    await new Promise(r => setTimeout(r, 60));
    const next = document.querySelectorAll(".hold-open")[1];
    next.scrollIntoView({ block: "center" });
    const box = next.getBoundingClientRect(), hit = document.elementFromPoint(box.left + 12, box.top + box.height / 2);
    const closing = !!document.querySelector("dialog.sheet"), reach = next.closest(".hold").contains(hit);
    next.click();
    return { closing, reach, modal: document.querySelectorAll("dialog.sheet:modal").length, count: document.querySelectorAll("dialog.sheet").length };
  });
  assert.deepEqual(free, { closing: true, reach: true, modal: 1, count: 1 });
  assert.notEqual(await p.locator(".sheet-title h2").textContent(), first);
  await p.goBack();
  await p.waitForFunction(() => !document.querySelector("dialog.sheet"));
  assert.equal(await p.evaluate(() => document.activeElement === document.querySelectorAll(".hold-open")[1]), true, "초점은 마지막으로 연 줄로 돌아온다");
}));

test("시장 차트를 접으면 누른 관심종목 줄로 돌아오고 히트맵은 탭 바로 아래에 놓인다", { timeout: 60000 }, () => stage(async p => {
  await p.locator("#tabbar a[data-tab=sise]").click();
  await p.locator(".chart-open").click();
  assert.equal(await p.evaluate(() => document.activeElement.className), "chart-close");
  await p.locator(".chart-close").click();
  assert.equal(await p.evaluate(() => document.activeElement.className), "chart-open");
  const row = p.locator(".w-row").nth(1);
  await p.evaluate(() => scrollTo(0, 240));
  const top = () => row.evaluate(el => el.getBoundingClientRect().top), before = await top();
  await row.evaluate(el => el.click());
  await p.locator(".chart-close").waitFor();
  assert.ok(await top() > before + 200, "차트가 줄 위에 펼쳐진다");
  await p.locator(".chart-close").evaluate(el => el.click());
  assert.ok(Math.abs(await top() - before) < 2, "접으면 줄이 누를 때의 높이로 돌아온다");
  assert.equal(await row.evaluate(el => el === document.activeElement && el.getAttribute("aria-current") === "true"), true);
  await p.locator(".seg-wide button").nth(2).click();
  const [seg, heat, context] = await Promise.all([".seg-wide", ".heat", ".market-context"].map(s => p.locator(s).evaluate(el => el.getBoundingClientRect().top)));
  assert.ok(seg < heat && heat < context, JSON.stringify({ seg, heat, context }));
}, { reduced: "reduce" }));

test("기록을 열면 초점이 제목으로 가고, 동작 줄이기는 시장 탭의 표시선에도 적용된다", { timeout: 60000 }, () => stage(async p => {
  await p.locator("#tabbar a[data-tab=sise]").click();
  await p.locator(".selected-price").waitFor();
  const quiet = await p.locator("#tabbar a[data-tab=sise]").evaluate(el => ["::before", "::after"].map(s => getComputedStyle(el, s).animationName).concat(getComputedStyle(el.parentElement, "::before").transitionDuration));
  assert.deepEqual(quiet.slice(0, 2), ["none", "none"]);
  await p.locator("#tabbar a[data-tab=log]").click();
  const link = p.locator(".log-sentence-sub a");
  const reach = await link.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.bottom + 12) === el; });
  assert.equal(reach, true, "문장 속 링크도 44px 높이에서 눌린다");
  await p.locator("#view .rr").first().click();
  await p.locator(".run .hero h1").waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.matches(".run .hero h1")), true);
}, { reduced: "reduce" }));
