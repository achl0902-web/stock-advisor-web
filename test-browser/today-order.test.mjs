// PR #102 회귀: 오늘 탭 섹션 순서와 데스크톱 할 일 패널 한 단 레이아웃.
// 문서 순서: 오늘 문장·할 일 → QLD 전략 → 자산 요약 → 나스닥100 하락 비교
// → 미도달 관심가 → 관심 일정. 하락 비교 위치는 README·DESIGN_SEED·PR 설명과 같다.
// 데스크톱에서 할 일 패널은 자산 요약이 빠진 뒤 한 단이다: 옛 두 단 규칙은
// 오른쪽 열을 비워 두었다.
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
      {code:"SYN-B",name:"Synthetic B",account:"Synthetic B",market:"KR",alerts:[{id:"synthetic-reached",price:200,op:">=",msg:"합성 도달 조건"}]},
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

test("데스크톱 할 일 패널은 한 단이다: 빈 오른쪽 열이 없다", {timeout:120000}, async () => {
  const {server, browser, ctx, p} = await openToday(1440, 1000);
  try {
    const cols = await p.locator(".today-actions:not(.today-ref)").evaluate(e => getComputedStyle(e).gridTemplateColumns.split(" ").filter(Boolean).length);
    assert.equal(cols, 1, "할 일 패널 그리드는 한 단이다");
    const boxes = await p.evaluate(() => {
      const panel = document.querySelector(".today-actions:not(.today-ref)");
      const details = document.querySelector(".today-action-details");
      const pr = panel.getBoundingClientRect(), dr = details.getBoundingClientRect();
      return {panelRight: pr.right, detailsRight: dr.right, panelWidth: pr.width, detailsWidth: dr.width};
    });
    assert.ok(Math.abs(boxes.panelRight - boxes.detailsRight) <= 2, `할 일 상세가 패널 오른쪽 끝까지 닿는다 (${JSON.stringify(boxes)})`);
    assert.ok(boxes.detailsWidth > boxes.panelWidth * 0.9, "할 일 상세가 패널 너비 대부분을 쓴다");
  } finally { await ctx.close(); await browser.close(); await server.close(); }
});

test("오늘 재구성: 자산 요약 형식·미도달 간결 행·데스크톱 단일 단", {timeout:120000}, async () => {
  const {server, browser, ctx, p} = await openToday(390, 844);
  try {
    // 시안 형식 자산 요약: 제목·총평가액·당일 손익·보유 종목·현금·바로가기 하나.
    const wealth = await p.locator(".today-wealth").innerText();
    assert.match(wealth, /자산 요약/);
    assert.ok(await p.locator(".today-wealth .today-total").innerText() !== "", "총평가액 표시");
    assert.match(await p.locator(".today-wealth .today-daily").innerText(), /확인 중/, "평가 기준일(2026-12-02)이 오늘(2026-12-07)이 아니므로 당일 손익은 미확인 표시 — 수집 시각만 새롭다고 오래된 거래일 손익을 오늘 손익으로 표시하지 않는다");
    assert.match(wealth, /Synthetic A 120원/);
    assert.match(wealth, /Synthetic C 60원/);
    assert.equal(await p.locator(".today-wealth a").count(), 1, "자산 요약 바로가기는 하나만 유지한다");
    // 미도달 행은 종목명 + 도달 거리만 간결히 표시한다(관심 일정 행은 별도).
    const nearRows = await p.locator(".today-ref .today-list li:has(a)").evaluateAll(els => els.map(e => ({ text: e.innerText, small: e.querySelectorAll("small").length })));
    assert.ok(nearRows.length >= 1, "미도달 행이 있다");
    assert.ok(nearRows.every(r => r.small === 0), `미도달 행에 설명문이 없다 (${JSON.stringify(nearRows)})`);
    // 제거된 것: 오늘 h1·안내 부문구·최근 판단 패널.
    assert.equal(await p.locator(".today-heading").count(), 0, "시안에는 없는 '오늘' 제목이 없다");
    assert.equal(await p.locator(".today-sentence-sub").count(), 0, "중복 안내 부문구가 없다");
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

test("데스크톱 오늘은 단일 단이다: 2단 그리드·보조 열 구분선이 없다", {timeout:120000}, async () => {
  const {server, browser, ctx, p} = await openToday(1440, 1000);
  try {
    const cols = await p.locator(".today-page").evaluate(e => getComputedStyle(e).gridTemplateColumns.split(" ").filter(Boolean).length);
    assert.equal(cols, 1, "오늘 페이지는 데스크톱에서도 한 단이다");
    const sec = await p.locator(".today-secondary").evaluate(e => {
      const c = getComputedStyle(e);
      return { borderLeft: c.borderLeftWidth, paddingLeft: c.paddingLeft };
    });
    assert.equal(sec.borderLeft, "0px", `보조 열 구분선이 없다 (${JSON.stringify(sec)})`);
    assert.equal(sec.paddingLeft, "0px", `보조 열 왼쪽 여백이 없다 (${JSON.stringify(sec)})`);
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
