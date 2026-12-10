// PR #102 회귀: 오늘 탭 섹션 순서와 데스크톱 할 일 패널 한 단 레이아웃.
// 문서 순서: 오늘 문장·할 일 → QLD 전략 → 자산 요약 → 나스닥100 하락 비교
// → 미도달 관심가 → 관심 일정. 하락 비교 위치는 README·DESIGN_SEED·PR 설명과 같다.
// 데스크톱에서 할 일 패널은 자산 요약이 빠진 뒤 한 단이다: 옛 두 단 규칙은
// 오른쪽 열을 비워 두었다.
import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";

async function openToday(width, height) {
  const server = await serveDemo();
  const browser = await launchBrowser();
  const origin = new URL(server.url).origin;
  const ctx = await browser.newContext({viewport:{width,height},reducedMotion:"reduce"});
  await mockProduction(ctx, origin, {expanded:true, gift:true, fullRoutes:true, fixedTime:"2026-12-07T03:00:00Z",
    // 공유 픽스처에는 날짜 알림이 없어 관심 일정이 렌더링되지 않는다.
    // 전체 순서(관심 일정 포함)를 검증하려고 날짜 알림만 추가한다.
    extraRaw:{"config/price_alerts.json":{items:[
      {code:"SYN-A",name:"Synthetic A",account:"Synthetic A",market:"KR",alerts:[{id:"synthetic-level",price:130,op:">=",msg:"합성 관심가: 확인"},{id:"synthetic-date",date:"2026-12-20",msg:"합성 일정: 확인"}]},
      {code:"SYN-B",name:"Synthetic B",account:"Synthetic B",market:"KR",alerts:[{id:"synthetic-reached",price:200,op:">=",msg:"합성 도달 조건"}]},
      {code:"SYN-MISSING",name:"Synthetic missing quote",account:"Synthetic A",market:"KR",alerts:[{id:"synthetic-missing",price:100,op:">=",msg:"합성 미확인 조건"}]}]}}});
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date("2026-12-07T03:00:00Z"));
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
