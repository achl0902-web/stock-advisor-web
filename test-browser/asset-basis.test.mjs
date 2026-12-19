import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {palettes} from "../test/fixtures/palettes.mjs";
for(const {width,preference} of [{width:390,preference:"no-preference"},{width:320,preference:"reduce"}]){
 test(`실제 보유 도넛·종목시트 독립, 증여 실제 비교선·실제값 복귀 (${width}px)`,{timeout:90000},async()=>{
  const s=await serveDemo(),origin=new URL(s.url).origin,browser=await launchBrowser();
  try{
    const ctx=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:preference});
    const mock=await mockProduction(ctx,origin,{gift:true,expanded:true,long:true,fullRoutes:true,fixedTime:"2026-12-02T08:00:00Z"});
    const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(String(e)));
    await p.clock.setFixedTime(new Date("2026-12-02T08:00:00Z"));
    await p.goto(origin+"/log.html#/assets");
    const fig=p.locator("[data-hold] .donut"),picks=p.locator("[data-arc-pick]"),pick=picks.first();
    await pick.waitFor();assert.ok(await picks.count()>=2);
    const stock=await pick.getAttribute("data-arc-pick"),arc=fig.locator(`[data-arc-index="${stock}"]`);
    const rawRing=()=>fig.locator("[data-arc-index]").evaluateAll(v=>v.map(a=>[a.getAttribute("stroke-dasharray"),a.getAttribute("stroke-dashoffset")]));
    const ring=await rawRing();
    await pick.tap();assert.equal(await pick.getAttribute("aria-pressed"),"true");assert.equal(await p.locator(".sheet").count(),0);
    assert.match(await arc.getAttribute("class"),/is-allocation-current/);
    assert.equal(await fig.locator("figcaption small").innerText(),await arc.locator("title").textContent());
    assert.match(await fig.locator("figcaption b").innerText(),/%$/);
    const row=p.locator(`.hold:has([data-arc-pick="${stock}"])`);
    assert.match(await row.getAttribute("class"),/is-allocation-current/);
    const picker=fig.getByRole("combobox",{name:"도넛에서 강조할 보유 종목"});
    assert.equal(await picker.inputValue(),stock);assert.ok(await picks.evaluateAll(nodes=>nodes.every(x=>x.tabIndex===-1)));
    await picker.focus();await p.keyboard.press("Escape");assert.equal(await pick.getAttribute("aria-pressed"),"false");
    assert.equal(await picker.inputValue(),"");
    await picker.selectOption(stock);assert.equal(await pick.getAttribute("aria-pressed"),"true");
    await p.locator("[data-hold-sort]").selectOption({index:1});assert.deepEqual(await rawRing(),ring);
    await row.locator(".hold-open").tap();await p.locator(".sheet").waitFor();await p.locator(".sheet-x").click();await p.locator(".sheet").waitFor({state:"hidden"});
    await fig.scrollIntoViewIfNeeded();const rc=await fig.boundingBox();
    await p.touchscreen.tap(Math.round(rc.x+rc.width/2+1),Math.round(rc.y+rc.height*.09));
    assert.equal(await p.locator(".sheet").count(),0);
    assert.equal(await fig.locator(".is-allocation-current").count(),0,"tap same first arc releases selection");
    const holdings=await p.locator(".holds").innerText(),actual=await p.locator("[data-actual-total]").innerText();
    await p.locator("[data-dock-more]").click();await p.locator(".gift-settings summary").click();
    const without=p.locator('[data-gift-mode="without"]'),withGift=p.locator('[data-gift-mode="actual"]');
    await without.focus();await without.press("Enter");
    const comparison=p.locator("path.ln-actual");await comparison.waitFor({state:"attached"});
    assert.equal(await p.locator("[data-actual-total]").isVisible(),false);
    assert.match(await p.locator("[data-virtual-basis]").innerText(),/가상 평가액/);
    assert.match(await p.locator("[data-scenario-actual]").innerText(),/같은 날 실제 평가액/);
    assert.equal(await p.locator(".holds").innerText(),holdings);
    const shapes=()=>p.locator("[data-trend-chart] :is(.ln-path,.ln-ref,.ln-actual)").evaluateAll(es=>es.map(e=>e.getAttribute("d")));
    const before=await shapes();assert.ok(before.length>=3);
    for(const theme of width===320?palettes:[palettes[0]]){
      await p.evaluate(t=>window.saTheme.set(t),theme);assert.deepEqual(await shapes(),before);
      if(preference==="reduce")assert.equal(await p.locator("[data-virtual-total]").evaluate(e=>getComputedStyle(e).animationName),"none");
      assert.equal(await comparison.evaluate(e=>getComputedStyle(e).stroke),await p.locator(".k-actual").evaluate(e=>getComputedStyle(e).borderTopColor));
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await withGift.press("Enter");assert.equal(await p.locator("path.ln-actual").count(),0);
    assert.equal(await p.locator("[data-actual-total]").innerText(),actual);assert.equal(await p.locator(".holds").innerText(),holdings);
    assert.equal(await p.locator(".is-virtual").count(),0);assert.equal(mock.seen.filter(x=>x.method==="POST").length,0);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await s.close();}
 });
}
