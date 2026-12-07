// Phase 4: matched rendering of actual checked-in versions with one synthetic harness.
// Only the chart observer is injected in memory; no render styling is changed by it.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {installChartProbe,chartState} from "./helpers/chart-oracle.mjs";
import {initialTarget} from "./helpers/journey-metrics.mjs";
const screens={
 today:["/log.html#/today",".today-page",".today-wealth a"],
 assets:["/log.html#/assets",".account .perf",".range-summary"],
 market:["/index.html#market",".stage",".chart-host"],
 log:["/log.html#/log","#run-results","#run-search"]
};
const widths=[320,375,390,430,768,1024,1440];
const themes=["black","espresso","storm","cobalt"];
const time="2026-12-07T03:00:00Z";
const environments=widths.flatMap(width=>[
 {width,height:width<768?844:1000,mode:"normal"},
 ...([320,390,1440].includes(width)?[{width,height:width<768?844:1000,mode:"text200"},{width,height:390,mode:"short"}]:[])
]).concat([{width:844,height:390,mode:"landscape"}]);
const enlarge=()=>{const nodes=[...document.querySelectorAll("body *")].filter(e=>e instanceof HTMLElement).map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);for(const [e,size] of nodes)if(Number.isFinite(size))e.style.fontSize=size*2+"px"};
async function ready(p,screen){
  if(screen==="today"){
    await p.locator(".today-total").waitFor();
    await p.waitForFunction(()=>/180원/.test(document.querySelector(".today-total")?.innerText||""));
    await p.locator(".fc-date-main").waitFor();
    await p.waitForFunction(()=>{const e=document.querySelector("[data-today-events]");return e&&!e.innerText.includes("불러오는 중")&&!e.innerText.includes("가져오지 못했습니다")});
  }
  if(screen==="assets"){
    await p.locator(".donut").waitFor();
    await p.waitForFunction(()=>document.querySelector(".account [data-total] [data-krw]")?.dataset.krw==="180"&&!!document.querySelector(".account .perf"));
  }
  if(screen==="market")await chartState(p,"SYN-A");
  if(screen==="log"){await p.waitForFunction(()=>document.querySelectorAll(".rr").length===20);await p.locator("#run-search").waitFor();}
  await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
}
async function inspect(p,screen){
  return p.evaluate(screen=>{
    const q=s=>document.querySelector(s);
    const shown=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"};
    const roots=screen==="market"?".shell":"#view";
    const selectors=screen==="assets"?".asset-header .total,.account .perf b,.range-summary,.range-handles button":screen==="today"?".today-total,.today-actions h3,.today-result,.today-wealth a":screen==="market"?".selected-quote h2,.selected-price b,.w-quote b,.quick-pick,.chart-mobile-nav button":".rr-main b,.rr-side .fig,#run-search-summary";
    const clipped=[];
    for(const e of document.querySelectorAll(selectors)){
      if(!shown(e))continue;
      const r=e.getBoundingClientRect(),style=getComputedStyle(e),range=document.createRange();range.selectNodeContents(e);
      const hiddenX=style.overflowX==="hidden"||style.overflowX==="clip",hiddenY=style.overflowY==="hidden"||style.overflowY==="clip";
      if((hiddenX&&e.scrollWidth>e.clientWidth+1)||(hiddenY&&e.scrollHeight>e.clientHeight+1)||[...range.getClientRects()].some(t=>(hiddenX&&(t.left<r.left-1||t.right>r.right+1))||(hiddenY&&(t.top<r.top-1||t.bottom>r.bottom+1))))clipped.push({text:e.innerText?.slice(0,120),className:e.className});
    }
    const readingOrder=[...document.querySelectorAll(roots+" h1,"+roots+" h2,"+roots+" h3")].filter(shown).map(e=>({level:e.tagName,text:e.innerText,top:Math.round(e.getBoundingClientRect().top+scrollY)}));
    return {overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),height:document.documentElement.scrollHeight,theme:document.documentElement.dataset.palette,font:getComputedStyle(document.body).fontFamily,fontStatus:document.fonts.status,readingOrder,clipped,canvasCount:document.querySelectorAll(".chart-host canvas").length,assetAmount:q(".account [data-total] [data-krw]")?.dataset.krw??null};
  },screen);
}
test("F3 matched three-version browser rendering",{timeout:1800000,skip:!process.env.F3_VERSION},async()=>{
  const b=await launchBrowser(),server=await serveDemo(),origin=new URL(server.url).origin;
  const target=process.env.F3_VERSION||"f3",engine=process.env.PLAYWRIGHT_BROWSER||"chromium";
  const dir=resolve(root,"browser-artifacts/f3-compare",target,engine),rows=[];
  await mkdir(dir,{recursive:true});
  try{
    for(const env of environments)for(const theme of themes)for(const [screen,[path,selector,task]] of Object.entries(screens)){
      const row={target,engine,screen,theme,...env,status:"UNVERIFIED"};
      const ctx=await b.newContext({viewport:{width:env.width,height:env.height},deviceScaleFactor:1,locale:"ko-KR",timezoneId:"Asia/Seoul",reducedMotion:"reduce",hasTouch:env.width<=430,isMobile:env.width<=430});
      try{
        const options={expanded:true,fullRoutes:true,f3History:true,f3Records:true,f3Orders:true,fixedTime:time};
        await mockProduction(ctx,origin,options);
        await ctx.addInitScript(theme=>localStorage.setItem("sa:theme",theme),theme);
        if(screen==="market")await installChartProbe(ctx,origin);
        const p=await ctx.newPage(),errors=[];
        p.on("pageerror",e=>errors.push(e.message));
        await p.clock.setFixedTime(new Date(time));
        await p.goto(origin+path);await p.locator(selector).first().waitFor({timeout:12000});
        await ready(p,screen);
        if(env.mode==="text200"){await p.evaluate(enlarge);await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))}
        row.geometry=await inspect(p,screen);
        row.firstTarget=await initialTarget(p.locator(task));
        if(screen==="market")row.chart=await chartState(p,"SYN-A");
        row.errors=errors;
        row.status=errors.length||row.geometry.overflow>0||row.geometry.theme!==theme||row.geometry.clipped.length?"FAIL":"PASS";
        if(env.mode==="normal"&&[390,1440].includes(env.width)||row.status!=="PASS"){
          const file=[screen,theme,env.width,env.height,env.mode].join("-");
          await p.screenshot({path:resolve(dir,file+".png"),timeout:10000,animations:"disabled"});
          if(env.mode==="normal"&&[390,1440].includes(env.width)&&theme==="black")await p.screenshot({path:resolve(dir,file+"-full.png"),fullPage:true,timeout:10000,animations:"disabled"});
        }
      }catch(e){row.status="ERROR";row.error=String(e).slice(0,900)}finally{rows.push(row);await ctx.close()}
    }
  }finally{await writeFile(resolve(dir,"results.json"),JSON.stringify(rows,null,2));await b.close();await server.close()}
  const count=rows.reduce((a,r)=>(a[r.status]=(a[r.status]||0)+1,a),{});
  console.log("F3_COMPARE",JSON.stringify({target,engine,count,total:rows.length,issues:rows.filter(r=>r.status!=="PASS").map(r=>({screen:r.screen,theme:r.theme,width:r.width,mode:r.mode,error:r.error,clipped:r.geometry?.clipped,overflow:r.geometry?.overflow}))}));
  assert.equal(rows.length,environments.length*themes.length*4);
  if(target==="f3")assert.equal(rows.filter(r=>r.status!=="PASS").length,0);
});
