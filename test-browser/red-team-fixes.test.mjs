// Acceptance: the exact browser reproductions must now fail closed or show correct values.
import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
async function check(options,run){
  const server=await serveDemo();let browser;
  try{browser=await launchBrowser();const origin=new URL(server.url).origin;
    const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    try{await mockProduction(ctx,origin,options);const p=await ctx.newPage();
      await p.goto(origin+"/log.html#/assets");await p.locator(".asset-header").waitFor();
      await run(p);
    }finally{await ctx.close();}
  }finally{await browser?.close();await server.close();}
}
test("RT-NEW-04 FIX: short history selects a disabled one-year preset", {timeout:45000},async()=>{
  await check({expanded:true},async p=>{
    const selected=p.locator("[data-period='365']");
    assert.equal(await selected.isDisabled(),true);
    assert.equal(await selected.getAttribute("aria-pressed"),"false");
    // 기본 기간은 주 계좌 기록 시작일(main-start)이라 어떤 프리셋도 눌린 상태가 아니다.
    for (const period of ["7","30","90","365","all"]) {
      assert.equal(await p.locator(`[data-period='${period}']`).getAttribute("aria-pressed"),"false", `기본 기간에서 ${period} 프리셋이 선택됨`);
    }
    assert.match(await p.locator(".asset-period-label").innerText(),/2026-12-01.*2026-12-02/);
  });
});
test("RT-NEW-05 FIX: historical KRW fallback is converted using current FX", {timeout:45000},async()=>{
  await check({stale:true,large:true,rtFx:true,expanded:true},async p=>{
    await p.locator("[data-dock-more]").click();
    await p.locator("[data-dock-settings]:not([hidden])").waitFor();
    await p.locator("[data-compare-key=bio]").click();
    await p.locator("[data-unit=USD]").click();
    const amount=p.locator("[data-total] [data-krw]");
    assert.equal(await amount.getAttribute("data-krw"),"120000000000");
    assert.match(await p.locator(".asset-basis").first().innerText(),/2026-12-02 이력 대체/);
    assert.equal(await amount.innerText(),"$120M");
    assert.equal(await amount.getAttribute("data-fx"),"1000");
  });
});

test("RT-NEW-01 browser: missing flow blocks actual and hypothetical result", {timeout:45000},async()=>{
  await check({expanded:true,gift:true,missingFlow:true},async p=>{
    await p.getByText("전체 투자성과 계산을 보류합니다.",{exact:false}).waitFor();
    assert.equal(await p.locator(".perf").count(),0);
    await p.locator("[data-dock-more]").click();
    await p.locator("[data-dock-settings]:not([hidden])").waitFor();
    await p.locator(".gift-settings > summary").click();
    await p.locator("[data-gift-mode=without]").click();
    assert.equal(await p.locator(".perf").count(),0);
    assert.equal(await p.locator(".gift-scenario-label").count(),0);
    await p.locator("[data-unit=USD]").click();
    assert.equal(await p.locator(".perf").count(),0);
  });
});
