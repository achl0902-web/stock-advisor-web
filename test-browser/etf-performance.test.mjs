import test from "node:test";
import assert from "node:assert/strict";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";

test("ETF date presets and custom range use common endpoints on mobile", {timeout:90000}, async()=>{
 const server=await serveDemo();let browser,ctx;
 try{
  browser=await launchBrowser();ctx=await browser.newContext({viewport:{width:390,height:844}});
  const origin=new URL(server.url).origin;
  const p={schema:1,currency:"KRW",basis:"vendor_adjusted_market_close",active:"426020",passive:"360750",asof:"2026-12-09",rows:[["2026-01-02",100,100],["2026-11-02",100,100],["2026-12-08",120,110],["2026-12-09",130,115]]};
  const md="# TIME 미국S&P500액티브 (426020) 구성 변경 이력\n- 데이터: 테스트\n## 리밸런싱 일지 (0회)\n";
  await mockProduction(ctx,origin,{extraRaw:{"etfwatch/reports/426020.md":md,"etfwatch/reports/426020_performance.json":p}});
  const page=await ctx.newPage();await page.goto(origin+"/log.html#/market/etf");
  const box=page.locator("[data-etf-comparison]");
  await box.locator('[data-etf-period="all"]').click();
  assert.match(await box.innerText(),/\+15\.00%p/);
  await box.locator('[data-date="etf-from"]').fill("2026-12-08");
  assert.match(await box.innerText(),/\+3\.79%p/);
  assert.equal(await box.locator('svg[role="img"]').count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
 }finally{await ctx?.close();await browser?.close();await server.close();}
});
