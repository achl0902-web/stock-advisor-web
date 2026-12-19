import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
const etf = {schema:1,currency:"KRW",basis:"vendor_adjusted_market_close",active:"426020",passive:"360750",
  rows:[["2026-01-02",100,200],["2026-11-02",100,200],["2026-12-02",120,220],["2026-12-03",130,230]]};
const md="# TIME 미국S&P500액티브 (426020) 구성 변경 이력\n- 데이터: 테스트\n## 리밸런싱 일지 (0회)\n";
for(const preference of ["no-preference","reduce"]) test("기존 자산·ETF 조작: 수심선·손익 브리지·기준점 도킹 "+preference,{timeout:90000},async()=>{
  const srv=await serveDemo(),browser=await launchBrowser();let ctx;
  try {
    ctx=await browser.newContext({viewport:{width:preference==="reduce"?320:390,height:844},isMobile:true,hasTouch:true,reducedMotion:preference});
    const origin=new URL(srv.url).origin;
    await mockProduction(ctx,origin,{extraRaw:{"etfwatch/reports/426020.md":md,"etfwatch/reports/426020_performance.json":etf},configureBoard(board){
      const w=board["networth--history.json"];
      w.t=["2026-11-30","2026-12-01","2026-12-02","2026-12-03"];
      w.v.main=[200,100,120,96];w.f.main=[0,-100,0,0];
      w.v.pension=[200,200,200,200];w.f.pension=[0,0,0,0];
      w.fx=[1300,1300,1300,1300];w.px["SYN-A"]=[0,[200,100,120,96]];w.px["SYN-B"]=[0,[200,200,200,200]];
      // Different holdings prevent a live quote being mixed into this test period.
      w.pos.main=[[0,{"SYN-A":2},0,0,{"SYN-A":80}]];
    }});
    const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(String(e)));
    await p.goto(origin+"/log.html#/assets");const button=p.getByRole("button",{name:"고점 대비"});
    await button.waitFor();assert.equal(await button.getAttribute("aria-pressed"),"false");
    await button.focus();await button.press("Enter");
    assert.match(await p.locator(".depth-caption").innerText(),/2026-12-02 고점 120원 → 2026-12-03 저점 96원 · .20\.00%/);
    assert.match(await p.locator(".depth-caption").innerText(),/무입출금/);
    assert.equal(await p.locator(".valuation-depth").isVisible(),true);
    assert.equal(await p.locator(".valuation-depth").evaluate(n=>getComputedStyle(n).animationName),preference==="reduce"?"none":"valuation-ink");
    await button.press("Enter");assert.equal(await p.locator(".depth-caption").isVisible(),false);
    const bridge=p.locator("details.return-bridge"),summary=bridge.locator("summary");
    await summary.focus();await summary.press("Enter");
    assert.deepEqual(await bridge.locator("li b").allInnerTexts(),["200원","−100원","−4원","96원"]);
    assert.equal(await bridge.locator(".bridge-step").first().evaluate(n=>getComputedStyle(n).animationName),preference==="reduce"?"none":"valuation-ink");
    const facts=await p.locator(".perf-facts").innerText();assert.match(facts,/100원/);
    await p.goto(origin+"/log.html#/market/etf");
    const box=p.locator("[data-etf-comparison]");await box.waitFor();
    assert.equal(await box.locator(".zero-dock").count(),1);assert.equal(await box.locator(".is-docking").count(),0);
    await p.locator('[data-dock-period="all"]').click();assert.equal(await box.locator(".zero-dock.is-docking").count(),1);
    assert.equal(await box.locator(".dock-ring").first().evaluate(n=>getComputedStyle(n).animationName),preference==="reduce"?"none":"comparison-dock");
    await box.locator("[data-line]").focus();await p.keyboard.press("Home");
    assert.match(await box.locator(".ln-selected").innerText(),/TIME 0.00%/);assert.match(await box.locator(".ln-selected").innerText(),/TIGER 0.00%/);
    await p.locator('[data-dock-period="all"]').click();assert.equal(await box.locator(".is-docking").count(),0,"same dates never replay");
    await p.locator("[data-dock-more]").click();await p.locator(".period-dock-settings .range-fine summary").click();
    await p.locator('.period-dock-settings [data-date="from"]').fill("2026-12-03");
    assert.match(await box.innerText(),/공통 거래일을 2일 이상/);assert.equal(await box.locator(".zero-dock").count(),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    assert.deepEqual(errors,[]);
  } finally {await ctx?.close();await browser.close();await srv.close();}
});
test("검증되지 않은 입출금에서 브리지와 낙폭은 나오지 않는다",{timeout:45000},async()=>{
  const server=await serveDemo(),browser=await launchBrowser();let context;
  try{
    context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const origin=new URL(server.url).origin;
    await mockProduction(context,origin,{configureBoard(data){data["networth--history.json"].f.main[1]=null;}});
    const page=await context.newPage();await page.goto(origin+"/log.html#/assets");
    await page.getByText(/입출금 기록이 누락된 계좌/).first().waitFor();
    assert.equal(await page.locator("[data-depth-toggle], .return-bridge, .valuation-depth").count(),0);
  }finally{await context?.close();await browser.close();await server.close();}
});
