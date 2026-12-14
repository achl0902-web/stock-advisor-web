// Deliberately inject defects into the real synthetic app, never the deployment bundle.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {installChartProbe,verifySymbol,verifyPast,verifyZoom,patchExactly} from "./helpers/chart-oracle.mjs";
const fixedTime="2026-12-07T03:00:00Z";
const check=(v,msg)=>assert.ok(v,"ORACLE: "+msg);
const screens={today:["/log.html#/today",".today-page"],assets:["/log.html#/assets",".account .perf"],market:["/index.html#market",".stage"],log:["/log.html#/log","#run-results"]};
const amount=async p=>Number(await p.locator(".account [data-total] [data-krw]").getAttribute("data-krw"));
const perf=p=>p.locator(".account .perf").innerText();
// 계좌·날짜·상세 설정은 도크 설정(⚙) 안에 있다. 숨겨져 있으면 먼저 연다.
async function openSettings(p){if(await p.locator(".period-dock-settings").isHidden()){await p.locator("[data-dock-more]").click();await p.locator(".period-dock-settings").waitFor({state:"visible"});}}
async function verifyAccount(p){
  assert.equal(await amount(p),180);
  const before=await perf(p);
  await openSettings(p);
  await p.locator('[data-compare-key=pension]').click();
  check(await amount(p)===390,"selected account changes total to 390");
  check(await perf(p)!==before,"selected account changes performance");
  check(await p.locator("[data-hold]").innerText().then(x=>x.includes("Synthetic B")),"selected account changes composition");
  await p.locator('[data-compare-key=pension]').click();
  check(await amount(p)===180&&await perf(p)===before,"account restoration");
}
async function verifyFilter(p){
  const before=await p.locator(".rr").allTextContents();
  assert.ok(before.some(x=>x.includes("Synthetic A"))&&before.some(x=>x.includes("Synthetic B")));
  await p.locator('[data-chip=pension]').click();
  const after=await p.locator(".rr").allTextContents();
  check(after.length>0&&after.length<before.length&&after.every(x=>x.includes("Synthetic B")),"filter changes actual list");
  await p.locator('[data-chip=all]').click();
  check(JSON.stringify(await p.locator(".rr").allTextContents())===JSON.stringify(before),"filter restoration");
}
async function verifyGift(p){
  const v=await amount(p),before=await perf(p),holdings=await p.locator("[data-hold]").innerText();
  await openSettings(p);
  await p.locator(".gift-settings summary").click();
  await p.locator("[data-gift-mode=without]").click();
  const hero=p.locator("[data-virtual-total]");
  check(await hero.isVisible()&&Number(await hero.getAttribute("data-scenario-end"))===v+120&&await perf(p)!==before,"virtual hero and performance must change together");
  check(await amount(p)===v&&await p.locator("[data-hold]").innerText()===holdings,"actual holdings and value stay fixed");
  await p.locator("[data-gift-mode=actual]").click();
  check(await hero.isHidden()&&await amount(p)===v&&await perf(p)===before,"gift restoration");
}
async function verifyPeriod(p){
  const before=await perf(p),value=await amount(p);
  const old=await p.locator(".asset-period-label").innerText();
  const series=await p.locator("[data-trend-chart] svg").first().innerHTML();
  await p.locator('.slider input[data-end=to]').focus();
  await p.keyboard.press("ArrowLeft");
  await p.waitForFunction(v=>document.querySelector(".asset-period-label")?.innerText!==v,old);
  check(await perf(p)!==before,"new period must change calculated performance");
  check(await amount(p)!==value,"end date changes actual historical valuation");
  check(await p.locator("[data-trend-chart] svg").first().innerHTML()!==series,"chart reflects new date interval");
}
async function verifyStale(p){
  check((await p.locator(".today-fresh").innerText()).includes("SYN-A"),"stale quote symbol warning must remain visible");
}
async function verifyOcclusion(p){
  await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  await p.locator(".period-dock .slider").waitFor({state:"visible"});
  const l=p.locator("[data-dock-more]");
  await l.focus();
  const hit=await l.evaluate(e=>{
    const r=e.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
    const h=document.elementFromPoint(x,y);
    return r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&!!h&&(h===e||e.contains(h));
  });
  check(hit,"fixed controls must be visible and receive pointer at center");
}
const edits={
  account:["assets/view-assets.js",'panel.querySelector(".asset-header").innerHTML=assetHeader(v,keys);','void v;'],
  filter:["assets/view-log.js",'acct = v; renderRunResults();','void v; renderRunResults();'],
  gift:["assets/view-assets.js",'giftMode = button.dataset.giftMode;','void button;'],
  period:["assets/view-assets.js",'    chart.innerHTML = `<h2 class="asset-section-title">평가액과 투자원금</h2>','    if (window.__f3FrozenPerf === undefined) window.__f3FrozenPerf = summary.querySelector(".perf")?.innerHTML; else if (summary.querySelector(".perf")) summary.querySelector(".perf").innerHTML=window.__f3FrozenPerf;\n    chart.innerHTML = `<h2 class="asset-section-title">평가액과 투자원금</h2>'],
  stale:["assets/view-today.js",'status.stale.map(x => x.sym).join("·")','"숨김"'],
  occlusion:["assets/app.css",'.period-dock-settings[hidden] { display: none; }','.period-dock-settings[hidden] { display: none; }\n#tabbar {position:fixed!important;inset:0!important;height:100vh!important;z-index:99999!important;pointer-events:auto!important;}']
};
const cases=[
  ["symbol","market",verifySymbol,{f3History:true}],
  ["past","market",verifyPast,{f3History:true}],
  ["zoom","market",verifyZoom,{f3History:true}],
  ["account","assets",verifyAccount,{}],
  ["filter","log",verifyFilter,{f3Records:true}],
  ["gift","assets",verifyGift,{gift:true}],
  ["period","assets",verifyPeriod,{long:true}],
  ["stale","today",verifyStale,{stale:true}],
  ["occlusion","assets",verifyOcclusion,{dense:true,height:390}]
];
test("F3 nine mutations with paired clean control and real application oracle",{timeout:300000},async()=>{
  const b=await launchBrowser(),server=await serveDemo(),origin=new URL(server.url).origin;
  const engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/f3-mutation",engine),rows=[];
  await mkdir(dir,{recursive:true});
  async function execute(id,screen,fn,options,mutant){
    const ctx=await b.newContext({viewport:{width:390,height:options.height||844},reducedMotion:"reduce",locale:"ko-KR",timezoneId:"Asia/Seoul"});
    try{
      await mockProduction(ctx,origin,{expanded:true,fullRoutes:true,fixedTime,...options});
      let injected=false;
      if(screen==="market"){await installChartProbe(ctx,origin,mutant?id:undefined);injected=mutant;}
      if(mutant&&edits[id]){
        const [path,from,to]=edits[id],body=patchExactly(await readFile(resolve(root,path),"utf8"),from,to);
        await ctx.route(url=>url.origin===origin&&url.pathname==="/"+path,route=>{injected=true;return route.fulfill({status:200,contentType:path.endsWith(".css")?"text/css":"application/javascript",body});});
      }
      const p=await ctx.newPage();p.setDefaultTimeout(12000);
      await p.clock.setFixedTime(new Date(fixedTime));
      await p.goto(origin+screens[screen][0]);await p.locator(screens[screen][1]).first().waitFor();if(screen==="market"){const b=p.locator(".chart-open");if(await b.count())await b.click();}/* F안: 휴대폰 차트는 열어야 보인다 */
      try{
        const evidence=await fn(p);
        return {status:mutant?"SURVIVED":"CONTROL_PASS",injected,evidence};
      }catch(e){
        return {status:mutant&&injected&&e.code==="ERR_ASSERTION"&&String(e.message).includes("ORACLE:")?"KILLED":mutant?"ERROR":"CONTROL_FAIL",injected,error:String(e).slice(0,1200)};
      }finally{await p.screenshot({path:resolve(dir,id+"-"+(mutant?"mutant":"control")+".png"),fullPage:true,timeout:5000}).catch(()=>{});}
    }catch(e){return {status:"ERROR",error:String(e).slice(0,1200)}}finally{await ctx.close();}
  }
  try{
    for(const [id,screen,fn,options] of cases){
      const control=await execute(id,screen,fn,options,false);
      const mutant=control.status==="CONTROL_PASS"?await execute(id,screen,fn,options,true):{status:"BLOCKED_CONTROL"};
      rows.push({id,control,mutant});
    }
  }finally{await writeFile(resolve(dir,"results.json"),JSON.stringify(rows,null,2));await b.close();await server.close();}
  console.log("F3_MUTATION",JSON.stringify(rows));
  assert.equal(rows.length,9);
  assert.equal(rows.filter(x=>x.control.status==="CONTROL_PASS"&&x.mutant.status==="KILLED").length,9,"every mutation needs a clean control and verified detection");
});
