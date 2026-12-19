import test from "node:test";
import assert from "node:assert/strict";
import {serveDemo,launchBrowser} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";

test("시장 탭 복귀: 레이아웃 확정 뒤 자리 보존 · 사용자의 새 스크롤 우선",{timeout:30000},async()=>{
  const s=await serveDemo(),b=await launchBrowser(),origin=new URL(s.url).origin;
  try {
    const ctx=await b.newContext({viewport:{width:390,height:700},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    await mockProduction(ctx,origin,{expanded:true,fullRoutes:true,f3Records:true,f3Orders:true,long:true});
    const p=await ctx.newPage(); p.setDefaultTimeout(6000);
    const tab=k=>p.locator('#tabbar [data-tab="'+k+'"]').click();
    await p.goto(origin+"/log.html#/assets");await p.locator(".asset-header .total").waitFor();
    await tab("sise");await p.locator("#root .w-row",{hasText:"Synthetic B"}).click();
    await p.locator("#root .chart-host canvas").first().waitFor();
    for (const user of [false,true]) {
      await p.evaluate(()=>scrollTo(0,260)); await p.waitForFunction(()=>scrollY===260);
      await tab("assets");await p.locator("#root").waitFor({state:"hidden"});
      await p.evaluate(user=>{
        window.sawRestore=false;
        if(user)window.addEventListener("sa:market-shown",()=>requestAnimationFrame(()=>{
          window.sawRestore=scrollY;
          document.documentElement.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,pointerId:1,pointerType:"touch"}));
          scrollTo(0,0);
        }),{once:true});
      },user);
      await tab("sise");
      await p.waitForURL(/#\/market$/);
      await p.waitForFunction(()=>!document.querySelector("#root").hidden && document.querySelector("#root .stage")?.getBoundingClientRect().height>0 && getComputedStyle(document.documentElement).getPropertyValue("--fnv-accent").trim() && !document.documentElement.hasAttribute("data-restoring-market"));
      await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
      if(user)assert.equal(await p.evaluate(()=>window.sawRestore),260,"the user intervened after restoring the original position");
      for (let i=0;i<3;i++) {
        assert.equal(await p.evaluate(()=>scrollY),user?0:260);
        await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(ok)));
      }
      assert.equal(await p.locator("#root .selected-identity h2").innerText(),"Synthetic B");
    }
  }finally{await b.close();await s.close();}
});
