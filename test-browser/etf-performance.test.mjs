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
  await ctx.addInitScript(()=>localStorage.setItem("sa:theme","editorial"));
  const page=await ctx.newPage();await page.goto(origin+"/log.html#/market/etf");
  const box=page.locator("[data-etf-comparison]");
  await page.locator('.period-dock [data-dock-period="all"]').click();
  assert.equal(await page.locator('.period-dock-presets [aria-pressed="true"]').innerText(),"전체");
  assert.equal(await page.locator('.period-dock-presets button').allTextContents().then(x=>x.join('|')),"1주|1개월|3개월|1년|전체");
  assert.equal(await page.locator("html").getAttribute("data-palette"),"editorial");
  const dockStyle=()=>page.evaluate(()=>{const b=document.querySelector(".period-dock-presets button");if(!b?.isConnected)throw new Error("period dock preset is not attached");const s=getComputedStyle(b);return [s.fontSize,s.height,s.borderRadius,s.backgroundColor]});
  const etfStyle=await dockStyle();
  await page.goto(origin+"/log.html#/assets");
  await page.locator(".asset-header").waitFor();
  await page.locator(".period-dock").waitFor();
  assert.deepEqual(await dockStyle(),etfStyle);
  await page.goto(origin+"/log.html#/market/etf");
  await page.locator('.period-dock [data-dock-period="all"]').click();
  assert.match(await box.innerText(),/\+15\.00%p/);
  await page.locator('[data-dock-more]').click();
  await page.locator('.period-dock-settings .range-fine summary').click();
  await page.locator('.period-dock-settings [data-date="from"]').fill("2026-12-08");
  assert.match(await box.innerText(),/\+3\.79%p/);
  assert.equal(await box.locator('[data-line] svg[role="img"]').count(),1);
  assert.equal(await page.locator('.slider input').count(),2);
  assert.equal(await page.locator('.period-dock-presets [aria-pressed="true"]').count(),0);
  await box.locator('[data-line]').focus();
  await page.keyboard.press('Home');
  assert.match(await box.locator('.ln-selected').innerText(),/TIGER 0\.00%/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  await page.locator('[data-chip="0168K0"]').click();
  await page.getByText("TIGER 기술이전바이오액티브 (0168K0)",{exact:true}).waitFor();
  assert.equal(await page.locator(".period-dock").count(),0);
  assert.equal(await page.locator("html.has-period-dock").count(),0);
 }finally{await ctx?.close();await browser?.close();await server.close();}
});
