// Phase 5 preservation and hostile edge cases, real HTML + synthetic API only.
import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";

async function withPage(options, run){
  const server=await serveDemo();let browser;
  try{
    browser=await launchBrowser();
    const o=new URL(server.url).origin;
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    try{
      const mock=await mockProduction(context,o,options);
      const p=await context.newPage(),errors=[];
      p.on("pageerror",e=>errors.push(String(e.message)));
      await run(p,o,mock);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }finally{await browser?.close();await server.close();}
}
test("F5 M15: actual records, decision detail, scorecard, ETF and legacy route aliases", {timeout:90000},async()=>{
  await withPage({expanded:true,fullRoutes:true},async(p,o,m)=>{
    await p.goto(o+"/log.html#/log");
    await p.locator("#run-search").waitFor();
    assert.match(await p.locator("#run-results").innerText(),/Synthetic A/);
    await p.locator("#run-search").fill("not-a-symbol");
    assert.match(await p.locator("#run-results").innerText(),/검색 결과가 없습니다/);
    await p.locator("#run-search").fill("SYN-A");
    await p.locator('#run-results a[href^="#/run/"]').click();
    await p.getByText("합성 판단 본문입니다.",{exact:true}).waitFor();
    await p.locator(".checks > summary").click();
    await p.getByText("합성 점검",{exact:true}).waitFor();
    assert.match(await p.locator(".hero").innerText(),/Synthetic A/);
    await p.locator('a.back').click();
    await p.locator("#run-search").waitFor();
    assert.equal(await p.locator("#run-search").inputValue(),"SYN-A");
    await p.locator('a[href="#/log/score"]').click();
    await p.locator(".bars li").first().waitFor();
    assert.match(await p.locator(".bars").innerText(),/Synthetic A/);
    assert.match(await p.locator(".bars").innerText(),/적중/);
    await p.goto(o+"/log.html#/market/etf");
    await p.locator(".rebal li").first().waitFor();
    assert.match(await p.locator(".worth").innerText(),/합성 ETF/);
    assert.match(await p.locator(".rebal").innerText(),/5.0%/);
    await p.getByText("합성 사후 평가",{exact:true}).waitFor();
    await p.goto(o+"/log.html#/assets/pension");
    await p.locator(".asset-header").waitFor();
    assert.match(p.url(),/#\/assets$/);
    await p.goto(o+"/log.html#/accounts");
    await p.locator(".asset-header").waitFor();
    assert.equal(await p.locator(".slider").count(),1);
    assert.ok(m.seen.some(x=>x.path==="git/trees/main-head"));
  });
});
test("F5 M17: negative cash is explicit and no misleading positive-only donut", {timeout:45000},async()=>{
  await withPage({expanded:true,negativeCash:true},async(p,o)=>{
    await p.goto(o+"/log.html#/assets");await p.locator(".asset-header").waitFor();
    const amount=Number(await p.locator("[data-total] [data-krw]").getAttribute("data-krw"));
    assert.equal(amount,150); // 120+60-30, independent oracle
    assert.equal(await p.locator(".donut").count(),0);
    assert.match(await p.locator(".holds").innerText(),/현금[\s\S]*[−-]30원/);
    await p.getByText("음수 잔고 또는 보유액이 있어",{exact:false}).waitFor();
  });
});
test("F5 M01/M02: actual comparison never assigns a return to an unobserved account", {timeout:45000},async()=>{
  await withPage({expanded:true,lifecycleGap:true},async(p,o)=>{
    await p.goto(o+"/log.html#/assets");await p.locator(".perf").waitFor();
    const compare=p.locator("[data-asset-compare]");
    await compare.locator("summary").click();
    const pension=compare.locator("tbody tr").filter({hasText:"퇴직연금"});
    await pension.waitFor();
    assert.ok((await pension.locator("td").allTextContents()).every(x=>x==="–")); // 전체 기간이면 시작일 칸도 비어 있다
    assert.match(await compare.locator("tbody tr").filter({hasText:"주 계좌"}).innerText(),/20[.,]00%/);
    assert.equal(await p.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"false");
    await p.locator("[data-dock-more]").click();
    await p.locator("[data-compare-key=pension]").click();
    await p.getByText("전체 투자성과 계산을 보류합니다.",{exact:false}).waitFor();
  });
});


test("F5 UX: direct comparison requires one disclosure, no viewport scroll or selection mutation", {timeout:45000},async()=>{
  await withPage({expanded:true,gift:true},async(p,o)=>{
    await p.goto(o+"/log.html#/assets");await p.locator(".perf").waitFor();
    const disclosure=p.locator("[data-asset-compare]");
    // F안: 계좌 비교는 가끔 쓰는 기능이라 조작부 아래로 내려갔다(점진 공개). 한 번 스크롤해 닿고, 여는 동작은 스크롤·선택을 바꾸지 않는다.
    await disclosure.locator("summary").evaluate(e=>e.scrollIntoView({block:"center"}));
    const initial=await p.evaluate(()=>scrollY);
    const rect=await disclosure.locator("summary").boundingBox();
    const dockTop=await p.evaluate(()=>Math.min(...[".tabbar",".period-dock"].map(s=>document.querySelector(s)?.getBoundingClientRect().top??innerHeight)));
    assert.ok(rect && rect.y>=0 && rect.y+rect.height<=dockTop,"comparison entry is reachable and not hidden under the floating controls");
    await disclosure.locator("summary").click();await disclosure.locator("tbody tr").nth(2).waitFor();
    assert.equal(await p.evaluate(()=>scrollY),initial);
    assert.equal(await p.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"false");
    const real=await disclosure.locator("tbody").innerText();
    assert.match(real,/50[.,]00%/);
    assert.ok(await p.locator(".gift-settings").evaluate(e=>e.closest(".period-dock-settings")!==null),"gift is a period-detail option");
    assert.equal(await p.locator(".gift-settings").getAttribute("open"),null);
  });
});
