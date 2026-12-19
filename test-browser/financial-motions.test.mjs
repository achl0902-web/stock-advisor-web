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
    assert.match(await p.locator(".depth-caption").innerText(),/2026-11-30 고점 200원 → 2026-12-03 기말 96원 · −52\.00%/);
    assert.match(await p.locator(".depth-caption").innerText(),/평가액 기준 · 입출금 포함 · 투자수익률 낙폭이 아님 · 기말: 마지막 확인 평가 기록/);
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

test("모바일 고점 대비: 새 고점 0%, 과거 저점이 아닌 선택 기말, 표시 통화만 비교",{timeout:45000},async()=>{
  const srv=await serveDemo(),browser=await launchBrowser();let ctx;
  try{
    ctx=await browser.newContext({viewport:{width:320,height:780},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const origin=new URL(srv.url).origin;
    await mockProduction(ctx,origin,{configureBoard(board){
      const w=board["networth--history.json"];
      w.t=["2026-11-30","2026-12-01","2026-12-02","2026-12-03"];
      w.v.main=[200,90,180,210]; w.f.main=[0,0,0,0];
      w.fx=[100,100,200,200]; w.v.pension=[200,200,200,200]; w.f.pension=[0,0,0,0];
      w.pos.main=[[0,{"SYN-A":2},0,0,{"SYN-A":80}]]; // Show latest confirmed value, not unrelated live positions.
    }});
    const p=await ctx.newPage(),errors=[]; p.on("pageerror", e=>errors.push(String(e)));
    await p.goto(origin+"/log.html#/assets");
    await p.getByRole("button",{name:"고점 대비"}).click();
    const note=p.locator(".depth-caption"), shade=p.locator(".valuation-depth");
    assert.match(await note.innerText(),/2026-12-03 고점·기말 210원 · 0\.00%/);
    assert.equal(await shade.count(),0);
    await p.locator("[data-dock-more]").click();
    await p.locator(".period-dock-settings .range-fine summary").click();
    await p.locator('.period-dock-settings [data-date="to"]').fill("2026-12-02");
    assert.match(await note.innerText(),/2026-11-30 고점 200원 → 2026-12-02 기말 180원 · −10\.00%/);
    assert.doesNotMatch(await note.innerText(),/마지막 확인|210원|90원/);
    assert.equal(await shade.count(),1);
    await p.locator("[data-unit=USD]").click();
    assert.match(await note.innerText(),/2026-11-30 고점 \$2\.00 → 2026-12-02 기말 \$0\.90 · −55\.00%/);
    assert.equal(await shade.count(),1);
    assert.deepEqual(errors,[]);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  }finally{await ctx?.close();await browser.close();await srv.close();}
});

test("모바일 고점 대비: 평가액 안쪽 빈 구간과 선택 기말 누락 시 숨은 고점을 추정하지 않는다",{timeout:45000},async()=>{
  const srv=await serveDemo(),browser=await launchBrowser();
  try{
    for(const values of [[200,null,180,210],[200,90,180,null]]){
      const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
      const origin=new URL(srv.url).origin;
      await mockProduction(ctx,origin,{configureBoard(board){
        const w=board["networth--history.json"];
        w.t=["2026-11-30","2026-12-01","2026-12-02","2026-12-03"];
        w.v.main=values; w.f.main=[0,0,0,0]; w.fx=[100,100,200,200];
        w.v.pension=[200,200,200,200]; w.f.pension=[0,0,0,0];
        w.pos.main=[[0,{"SYN-A":2},0,0,{"SYN-A":80}]];
      }});
      const page=await ctx.newPage(); await page.goto(origin+"/log.html#/assets");
      await page.getByRole("button",{name:"고점 대비"}).click();
      assert.match(await page.locator(".depth-caption").innerText(),/평가 기록이 완전하지 않아.*계산을 보류/);
      assert.equal(await page.locator(".valuation-depth").count(),0);
      assert.equal(await page.locator(".return-bridge").count(),1,"기존 기초·기말·투자손익은 변경하지 않는다");
      await ctx.close();
    }
  }finally{await browser.close();await srv.close();}
});

test("모바일 고점 대비: 기존 차트가 선택한 실제 최신 평가값과 같은 기말을 표시한다",{timeout:45000},async()=>{
  const srv=await serveDemo(),browser=await launchBrowser();let ctx;
  try{
    ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const origin=new URL(srv.url).origin, fixedTime="2026-12-03T03:00:00Z";
    await mockProduction(ctx,origin,{fixedTime,configureBoard(board){
      const w=board["networth--history.json"];
      w.v.main=[200,180]; w.f.main=[0,0];
      board["market--snapshot.json"].watch[0].last=190;
    }});
    const p=await ctx.newPage();
    await p.clock.setFixedTime(new Date(fixedTime)); await p.goto(origin+"/log.html#/assets");
    await p.getByRole("button",{name:"고점 대비"}).click();
    assert.match(await p.locator(".ln-selected").innerText(),/지금[\s\S]*190원/);
    assert.match(await p.locator(".depth-caption").innerText(),
      /2026-12-01 고점 200원 → 2026-12-03 기말 190원 · −5\.00%[\s\S]*기말: 최근 확보 시세/);
    assert.match(await p.locator(".perf-facts").innerText(),/기말 평가금액[\s\S]*190원/);
  }finally{await ctx?.close();await browser.close();await srv.close();}
});
