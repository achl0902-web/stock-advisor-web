import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {attachJourneyMetrics,measuredBack,initialTarget} from "./helpers/journey-metrics.mjs";
test("F3 metrics retain known click, keyboard, scroll and navigation costs",{timeout:30000},async()=>{
 const b=await launchBrowser(),server=await serveDemo(),o=new URL(server.url).origin,ctx=await b.newContext({viewport:{width:390,height:600}});
 try{
   await ctx.route(url=>url.origin===o&&url.pathname.startsWith("/metric-"),route=>route.fulfill({status:200,contentType:"text/html",body:'<a id="next" href="/metric-b">next</a><button id="btn">button</button><div style="height:2200px"></div>'}));
   const row={},flush=await attachJourneyMetrics(ctx,row,o),p=await ctx.newPage();
   await p.goto(o+"/metric-a");
   const target=await initialTarget(p.locator("#next"));assert.equal(target.inViewport,true);assert.equal(target.hit,true);
   await p.evaluate(()=>scrollTo(0,400));
   await p.waitForFunction(()=>scrollY===400);
   await p.locator("#next").click();
   await p.waitForURL(/metric-b/);
   await p.locator("#btn").focus();await p.keyboard.press("Space");
   await p.evaluate(()=>scrollTo(0,300));
   await p.waitForFunction(()=>scrollY===300);
   await measuredBack(p,row);
   const cost=await flush(p);
   assert.equal(cost.clicks,2);assert.equal(cost.keys,1);
   assert.ok(cost.scrollPx>=700,"cross-document scroll must not reset");
   assert.ok(cost.documents>=2);assert.equal(cost.transitions,2);assert.equal(cost.backForwards,1);
   console.log("F3_METRIC_CONTROL",JSON.stringify(cost));
 }finally{await ctx.close();await b.close();await server.close()}
});
