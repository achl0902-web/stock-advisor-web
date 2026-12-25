// 오늘 탭의 과제 우선순위·도달성·금융 의미를 합성 데이터로 검증한다.
import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";

async function openToday(width, height, fixedTime = "2026-12-07T03:00:00Z", freshQuotes = false) {
  const server = await serveDemo();
  const browser = await launchBrowser();
  const origin = new URL(server.url).origin;
  const ctx = await browser.newContext({viewport:{width,height},reducedMotion:"reduce"});
  await mockProduction(ctx, origin, {expanded:true, gift:true, fullRoutes:true, fixedTime, freshQuotes,
    // 공유 픽스처에는 날짜 알림이 없어 관심 일정이 렌더링되지 않는다.
    // 전체 순서(관심 일정 포함)를 검증하려고 날짜 알림만 추가한다.
    extraRaw:{"config/price_alerts.json":{items:[
      {code:"SYN-A",name:"Synthetic A",account:"Synthetic A",market:"KR",alerts:[{id:"synthetic-level",price:130,op:">=",msg:"합성 관심가: 확인"},{id:"synthetic-date",date:"2026-12-20",msg:"합성 일정: 확인"}]},
      {code:"SYN-B",name:"Synthetic B",account:"Synthetic B",market:"KR",alerts:[{id:"synthetic-reached",price:200,op:">=",msg:"합성 도달 조건 200원 도달: 확인"}]},
      {code:"SYN-MISSING",name:"Synthetic missing quote",account:"Synthetic A",market:"KR",alerts:[{id:"synthetic-missing",price:100,op:">=",msg:"합성 미확인 조건"}]}]}}});
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(fixedTime));
  await p.goto(origin + "/log.html#/today");
  await p.locator(".today-page").waitFor({timeout:12000});
  return {server, browser, ctx, p};
}

test("오늘 탭 순서: 문장·할 일 → QLD → 자산 요약 → 하락 비교 → 미도달 → 관심 일정", {timeout:120000}, async () => {
  const {server, browser, ctx, p} = await openToday(390, 844);
  try {
    assert.ok(await p.evaluate(() => {
      const q = s => document.querySelector(s), ref = q(".today-actions.today-ref");
      if (!ref) return false;
      const sch = [...ref.querySelectorAll("h3")].find(h => h.textContent.trim().startsWith("관심 일정"));
      const els = [q(".today-actions:not(.today-ref)"), q(".today-qld"), q(".today-wealth"), q(".today-dd"), q(".today-reference"), sch];
      return els.every(Boolean) && els.every((e, i) => i === 0 || (els[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING));
    }), "오늘 탭 6개 섹션이 문서 순서대로 렌더링된다");
  } finally { await ctx.close(); await browser.close(); await server.close(); }
});

test("데스크톱에서 할 일 상세와 참고 영역이 잘리거나 서로 겹치지 않는다", {timeout:120000}, async () => {
  const {server, browser, ctx, p} = await openToday(1440, 1000);
  try {
    const areas = [".today-action-details", ".today-primary", ".today-secondary"];
    const boxes = [];
    for (const area of areas) {
      const item = p.locator(area);
      assert.ok(await item.isVisible(), area);
      assert.ok(await item.evaluate(el => el.scrollWidth <= el.clientWidth + 1), area);
      const box = await item.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 1441, area);
      for (const b of boxes) {
        assert.ok(b.x + b.width <= box.x || box.x + box.width <= b.x ||
          b.y + b.height <= box.y || box.y + box.height <= b.y, area);
      }
      boxes.push(box);
    }
  } finally { await ctx.close(); await browser.close(); await server.close(); }
});

test("오늘 재구성: 자산 요약·미도달 관심가·수집 상태", {timeout:120000}, async () => {
  const {server, browser, ctx, p} = await openToday(390, 844);
  try {
    // 시안 형식 자산 요약: 제목·총평가액·당일 손익·보유 종목·현금·바로가기 하나.
    const wealth = await p.locator(".today-wealth").innerText();
    assert.match(wealth, /자산 요약/);
    assert.ok(await p.locator(".today-wealth .today-total").innerText() !== "", "총평가액 표시");
    assert.match(await p.locator(".today-wealth .today-daily").innerText(), /당일 손익 미확인/, "평가 기준일(2026-12-02)이 오늘(2026-12-07)이 아니므로 당일 손익은 미확인 표시 — 수집 시각만 새롭다고 오래된 거래일 손익을 오늘 손익으로 표시하지 않는다");
    assert.match(wealth, /Synthetic A 120원/);
    assert.match(wealth, /Synthetic C 60원/);
    assert.equal(await p.locator(".today-wealth a").count(), 1, "자산 요약 바로가기는 하나만 유지한다");
    const reached = p.locator(".today-quote").first();
    assert.match(await reached.innerText(), /210원/);
    assert.match(await reached.locator("..").innerText(), /200원 이상/);
    assert.match(await reached.locator("..").innerText(), /2026-12-02 가격 관측일/);
    assert.equal((await reached.locator("..").innerText()).match(/200원/g)?.length, 1, "기존 관심가 문구와 기준가가 중복되지 않는다");
    const near = p.locator(".today-reference + .today-list li a").first();
    assert.ok(await near.isVisible());
    assert.match(await near.innerText(), /Synthetic A/);
    assert.ok(await near.getAttribute("href"));
    assert.equal(await p.locator(".today-judgment, .today-latest").count(), 0, "최근 판단 패널이 오늘 탭에 없다");
    // 수집 배너가 브리핑 최상단이다.
    const first = await p.evaluate(() => document.querySelector(".today-page").firstElementChild.className);
    assert.ok(first.includes("today-fresh"), `수집 배너가 최상단이다 (${first})`);
  } finally { await ctx.close(); await browser.close(); await server.close(); }
});

test("당일 손익: 평가 기준일이 오늘이면 계산값을 표시한다", {timeout:120000}, async () => {
  // 기준일(2026-12-02) = 오늘(KST) = 마지막 이력일 = 종가 관측일. 증여 −120원을
  // 제외한 투자손익 +50원(+38.46%)이 표시된다.
  const {server, browser, ctx, p} = await openToday(390, 844, "2026-12-02T03:00:00Z");
  try {
    const daily = await p.locator(".today-wealth .today-daily").innerText();
    assert.match(daily, /\+50원/, `당일 손익 계산값이 표시된다 (${daily})`);
    assert.match(daily, /\+38\.46%/, `당일 수익률이 표시된다 (${daily})`);
  } finally { await ctx.close(); await browser.close(); await server.close(); }
});

test("최근 거래일 시세가 아직 유효하면 다음날에도 실제 평가일과 손익을 표시한다", {timeout:120000}, async () => {
  const {server,browser,ctx,p}=await openToday(390,844,"2026-12-03T03:00:00Z",true);
  try {
    const daily=await p.locator(".today-wealth .today-daily").innerText();
    assert.match(daily,/12\/2 평가손익/);
    assert.match(daily,/\+50원/);
    assert.match(daily,/\+38\.46%/);
  } finally { await ctx.close(); await browser.close(); await server.close(); }
});
