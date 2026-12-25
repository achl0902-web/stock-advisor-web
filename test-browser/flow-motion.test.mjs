// 자리를 잇는 움직임 다섯 가지: 관심종목 줄에서 차트로, 시세 카드 넘김, 주문가 거리, 달력의 그날 손익, 도넛 조각.
import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { dates } from "../test/fixtures/f-design.mjs";

async function stage(tab, run, { reduced = "no-preference", width = 390, options = {} } = {}) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: reduced });
    const mock = await mockProduction(ctx, origin, { expanded: true, long: true, fullRoutes: true, ...options });
    const p = await ctx.newPage(), errors = [];
    p.on("pageerror", e => errors.push(String(e)));
    await p.goto(origin + "/log.html#/" + tab);
    await run(p, { mock });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
}
// WebKit에는 CDP가 없어 PointerEvent를 만들어 보낸다. 실제 손가락의 스크롤 판정은 실물 기기에서 확인한다.
const push = (p, selector, dx, dy = 0) => p.evaluate(async ([selector, dx, dy]) => {
  const el = document.querySelector(selector), box = el.getBoundingClientRect(), x = innerWidth / 2 - dx / 2, y = box.top + Math.min(20, box.height / 2);
  const send = (type, k) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x + dx * k, clientY: y + dy * k }));
  send("pointerdown", 0);
  for (let k = 1; k <= 8; k++) send("pointermove", k / 8);
  const held = new DOMMatrix(getComputedStyle(el).transform).m41;
  send("pointerup", 1);
  return held;
}, [selector, dx, dy]);

test("관심종목 줄의 이름과 가격이 차트 제목으로 이어지고, 접으면 그 줄로 돌아온다", { timeout: 60000 }, () => stage("market", async p => {
  const row = p.locator(".w-row").nth(1);
  await row.waitFor();
  await p.evaluate(() => scrollTo(0, 240));
  const top = await row.evaluate(el => el.getBoundingClientRect().top);
  const out = await row.evaluate(el => {
    el.click();
    return { texts: [...document.querySelectorAll(".text-flight")].map(x => x.textContent), hidden: [...document.querySelectorAll(".text-flight")].every(x => x.getAttribute("aria-hidden") === "true"),
      title: document.querySelector(".selected-identity h2").textContent, price: document.querySelector(".selected-price b").textContent };
  });
  assert.deepEqual(out.texts, [out.title, out.price], "날아가는 글자는 새 제목과 같은 글자다");
  assert.equal(out.title, "Synthetic B"); assert.ok(out.hidden);
  await p.waitForFunction(() => !document.querySelector(".text-flight"));
  assert.equal(await p.locator(".selected-identity h2").evaluate(el => getComputedStyle(el).opacity), "1");
  await p.locator(".chart-close").evaluate(el => el.click());
  assert.ok(Math.abs(await row.evaluate(el => el.getBoundingClientRect().top) - top) < 2);
  await p.waitForFunction(() => !document.querySelector(".text-flight"));
}));

test("동작 줄이기에서는 글자를 띄우지 않고 차트를 바로 연다", { timeout: 60000 }, () => stage("market", async p => {
  const row = p.locator(".w-row").nth(1);
  await row.waitFor();
  assert.equal(await row.evaluate(el => { el.click(); return document.querySelectorAll(".text-flight").length; }), 0);
  await p.locator(".chart-close").waitFor();
  assert.equal(await p.locator(".selected-identity h2").innerText(), "Synthetic B");
}, { reduced: "reduce" }));

test("시세 카드를 옆으로 밀면 관심종목의 이웃으로 넘어가고 끝과 세로 밀기에서는 그대로다", { timeout: 60000 }, () => stage("market", async p => {
  await p.locator(".quick-pick").first().click();
  const title = () => p.locator(".selected-identity h2").innerText();
  assert.equal(await title(), "Synthetic A");
  assert.ok(await push(p, ".selected-quote", -120) < -80, "카드가 손가락을 따라온다");
  assert.equal(await title(), "Synthetic B");
  assert.equal(await p.locator('.quick-pick[aria-pressed="true"]').innerText(), "Synthetic B");
  await p.locator(".chart-close").waitFor();
  await push(p, ".selected-quote", 30); assert.equal(await title(), "Synthetic B", "조금 민 것은 넘기지 않는다");
  await push(p, ".selected-quote", 40, 160); assert.equal(await title(), "Synthetic B", "세로로 읽는 손짓은 넘기지 않는다");
  await push(p, ".selected-quote", 120); await push(p, ".selected-quote", 120);
  assert.equal(await title(), "Synthetic A", "첫 종목에서 더 밀어도 머문다");
  await p.waitForFunction(() => !document.querySelector(".selected-quote").getAnimations().length);
  assert.equal(await p.locator(".selected-quote").evaluate(el => el.style.transform), "");
}));

test("체결 대기 주문은 최근 시세에서 주문가까지의 거리를 보이고 체결로 말하지 않는다", { timeout: 60000 }, async () => {
  const orders = [
    { code: "SYN-A", name: "Synthetic A", account: "main", market: "KR", side: "buy", limit: 108, qty: 1 },
    { code: "SYN-B", name: "Synthetic B", account: "main", market: "KR", side: "buy", limit: 220, qty: 1 },
    { code: "SYN-B", name: "Synthetic sell", account: "main", market: "KR", side: "sell", limit: 231, qty: 1 },
    { code: "SYN-NONE", name: "Synthetic none", account: "main", market: "KR", side: "buy", limit: 10, qty: 1 },
  ];
  await stage("today", async p => {
    const rows = p.locator(".today-order-action");
    await rows.first().waitFor();
    const read = i => rows.nth(i).evaluate(el => ({ text: el.querySelector(".order-gap").innerText.replace(/\s+/g, " "), near: el.querySelector(".near-rail")?.style.getPropertyValue("--near") ?? null }));
    const [buy, met, sell, none] = await Promise.all([0, 1, 2, 3].map(read));
    assert.match(buy.text, /120원.*주문가까지 [−-]10\.0%/); assert.equal(+buy.near, .5);
    assert.match(met.text, /주문가 이하 · 체결 미확인/); assert.equal(+met.near, 1);
    assert.match(sell.text, /주문가까지 \+10\.0%/);
    assert.match(none.text, /시세 미확인/); assert.equal(none.near, null, "시세가 없으면 점을 두지 않는다");
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }, { width: 320, options: { extraRaw: { "config/open_orders.json": { orders } } } });
});

test("달력은 이력으로 셈한 그날 손익만 칠하고 달은 옆으로 밀어 넘긴다", { timeout: 60000 }, () => stage("today", async p => {
  await p.locator(".day-feature > summary").click();
  await p.locator("[data-date-day]").first().waitFor();
  const month = () => p.locator("[data-month-label]").innerText();
  while (await month() !== `${dates[1].slice(0, 4)}년 ${+dates[1].slice(5, 7)}월`) await p.locator('[data-date-month="-1"]').click();
  const day = p.locator(`[data-date-day="${dates[1]}"]`);
  assert.equal(await day.getAttribute("data-gain"), "up");
  assert.match(await day.getAttribute("aria-label"), /그날 손익률 \+/);
  assert.match(await day.locator("small").innerText(), /^\+\d/);
  assert.equal(await p.locator(`[data-date-day="${dates[0]}"]`).getAttribute("data-gain"), null, "변하지 않은 날은 칠하지 않는다");
  assert.equal(await p.locator('[data-date-day$="-28"]').getAttribute("data-gain"), null, "이력이 없는 날은 칠하지 않는다");
  await day.click();
  await p.locator(".day-gain").waitFor();
  assert.match(await p.locator(".day-gain").innerText(), /그날 손익 \+.*입출금 제외/s);
  const now = await month();
  await push(p, ".day-grid", 140);
  assert.notEqual(await month(), now);
  await push(p, ".day-grid", -140);
  assert.equal(await month(), now);
}));

for (const reduced of ["no-preference", "reduce"]) test(`계좌를 바꾸면 도넛 조각이 이어서 돌고 끝은 정확한 비중이다 (${reduced})`, { timeout: 60000 }, () => stage("assets", async p => {
  await p.locator(".donut [data-arc-key]").first().waitFor();
  const out = await p.evaluate(async () => {
    const read = () => [...document.querySelectorAll(".donut circle")].map(x => x.getAttribute("stroke-dasharray") + "/" + x.getAttribute("stroke-dashoffset"));
    const pick = document.querySelector('[data-compare-key="pension"]');
    pick.click(); const first = read();
    await new Promise(r => setTimeout(r, 700)); const end = read(), exact = [...document.querySelectorAll(".donut [data-arc-key]")].map(x => +x.dataset.arcShare);
    pick.click(); await new Promise(r => setTimeout(r, 60)); pick.click(); // 도는 중에 다시 눌러도
    await new Promise(r => setTimeout(r, 700));
    return { first, end, again: read(), exact };
  });
  assert.equal(JSON.stringify(out.first) !== JSON.stringify(out.end), reduced === "no-preference");
  assert.deepEqual(out.again, out.end, "중간에 바꿔도 같은 그림으로 끝난다");
  const ring = 2 * Math.PI * 50;
  assert.equal(out.end.length, out.exact.length, "빠진 조각은 남지 않는다");
  out.end.forEach((x, i) => assert.ok(Math.abs(parseFloat(x) - Math.max(0, out.exact[i] * ring - 1.2)) < .02));
}, { reduced }));
