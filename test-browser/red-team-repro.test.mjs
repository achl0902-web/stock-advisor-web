// Reproduction-only: PASS means the frozen defect is witnessed in the actual HTML route.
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
test("RT-NEW-04 REPRO: short history selects a disabled one-year preset", {timeout:45000},async()=>{
  await check({expanded:true},async p=>{
    const selected=p.locator("[data-period='365']");
    assert.equal(await selected.isDisabled(),true);
    assert.equal(await selected.getAttribute("aria-pressed"),"true");
    assert.match(await p.locator(".asset-period-label").innerText(),/2026-12-01.*2026-12-02/);
  });
});
test("RT-NEW-05 REPRO: historical KRW fallback is converted using current FX", {timeout:45000},async()=>{
  await check({stale:true,large:true,rtFx:true,expanded:true},async p=>{
    await p.locator("[data-compare-key=bio]").click();
    await p.locator("[data-unit=USD]").click();
    const amount=p.locator("[data-total] [data-krw]");
    assert.equal(await amount.getAttribute("data-krw"),"120000000000");
    assert.match(await p.locator(".asset-basis").first().innerText(),/2026-12-02 이력 대체/);
    assert.equal(await amount.innerText(),"$60.0M");
    assert.notEqual(await amount.innerText(),"$120.0M");
  });
});
