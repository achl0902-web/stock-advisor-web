// Independent F2R evidence collection; synthetic requests only. No production writes.
import { test } from "node:test";
import { mkdir, writeFile, mkdtemp, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { launchBrowser, serveDemo, root } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
const refs={before:"d1d87bee8e7982814ed497e251e33a133864ae78",after:"990f88269ead2ae5ccf0ed9d7c52d3fb09b2c918"};
const screens={today:["/log.html#/today",".today-page"],assets:["/log.html#/assets",".range-custom"],market:["/index.html#market",".stage"],log:["/log.html#/log","#run-results"]};
const fixture={expanded:true,gift:true,fullRoutes:true,stale:true,dense:true,long:true};
const fixed=new Date("2026-12-07T05:00:00Z");
async function sample(p){
 return p.evaluate(()=>{
 const rect=e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(x=>Math.round(x))};
 const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden";
 const controls=[...document.querySelectorAll("button,a[href],input,summary,[role=tab]")].filter(visible);
 const fixed=[...document.querySelectorAll("body *")].filter(e=>visible(e)&&["fixed","sticky"].includes(getComputedStyle(e).position)).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,100),rect:rect(e)}));
 const clipped=[...document.querySelectorAll("body *")].filter(e=>visible(e)&&e.children.length===0&&e.textContent.trim()&&((e.scrollWidth>e.clientWidth+2&&["hidden","clip"].includes(getComputedStyle(e).overflowX))||(e.scrollHeight>e.clientHeight+2&&["hidden","clip"].includes(getComputedStyle(e).overflowY)))).slice(0,40).map(e=>({text:e.textContent.trim().slice(0,80),rect:rect(e)}));
 return {width:innerWidth,height:innerHeight,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),scrollExtent:document.documentElement.scrollHeight-innerHeight,palette:document.documentElement.dataset.palette,headings:[...document.querySelectorAll("h1,h2,h3")].filter(visible).map(e=>({text:e.innerText,size:getComputedStyle(e).fontSize,rect:rect(e)})),fixed,clipped,smallControls:controls.filter(e=>e.getBoundingClientRect().height<44&&e.getBoundingClientRect().width<44).slice(0,50).map(e=>({text:(e.innerText||e.getAttribute("aria-label")||"").slice(0,60),rect:rect(e)})),dom:[...document.querySelectorAll("main section,main h1,main h2,main h3,#view section")].filter(visible).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,100),rect:rect(e)})),cost:window.auditCost||null}
 })
}
const matrix=[];
for(const theme of ["black","espresso","storm","cobalt"])for(const width of [320,375,390,430,768,1024,1440])for(const screen of Object.keys(screens))for(const mode of ["normal","short","landscape","text200"])matrix.push({theme,width,screen,mode});
test("independent fixed-ref F2R visual evidence",{timeout:1800000},async()=>{
 const engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/redteam-f2r",engine);await mkdir(dir,{recursive:true});
 const tmp=await mkdtemp(join(tmpdir(),"f2r-audit-")); const b=await launchBrowser();const rows=[];
 try{
 for(const [target,sha] of Object.entries(refs)){
  const checkout=join(tmp,target);
  execFileSync("git",["fetch","--no-tags","origin",sha],{cwd:root,stdio:"inherit"});
  execFileSync("git",["worktree","add","--detach",checkout,sha],{cwd:root,stdio:"inherit"});
  process.env.F_TARGET_ROOT=checkout;const server=await serveDemo(),origin=new URL(server.url).origin;
  try{
   for(const m of matrix){
    const {theme,width,screen,mode}=m; const height=mode==="short"?390:mode==="landscape"?Math.min(390,Math.floor(width*.6)):width<768?844:1000;
    const row={target,sha,engine,...m,height,status:"UNVERIFIED"}; let ctx;
    try{
     ctx=await b.newContext({viewport:{width,height},reducedMotion:"reduce",locale:"ko-KR",timezoneId:"Asia/Seoul",deviceScaleFactor:1});
     // Freeze the mock collection timestamp too, not only browser Date.
     const RealDate=Date;globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[fixed.getTime()]))}static now(){return fixed.getTime()}};
     try{await mockProduction(ctx,origin,fixture)}finally{globalThis.Date=RealDate}
     await ctx.addInitScript(t=>localStorage.setItem("sa:theme",t),theme);
     const p=await ctx.newPage();await p.clock.setFixedTime(fixed);
     const [path,ready]=screens[screen];await p.goto(origin+path);await p.locator(ready).first().waitFor({timeout:12000});await p.waitForTimeout(250);
     if(mode==="text200")await p.evaluate(()=>{const nodes=[...document.querySelectorAll("body *")].filter(e=>e instanceof HTMLElement).map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);for(const [e,f] of nodes)if(f)e.style.setProperty("font-size",f*2+"px","important")});
     Object.assign(row,await sample(p)); row.status="MEASURED";
     if(width===390||width===1440||row.overflow||row.clipped.length)await p.screenshot({path:join(dir,[target,theme,width,screen,mode].join("-")+".png"),fullPage:true,timeout:10000});
     if(theme==="black"&&width===390&&mode==="normal"){
      const focus=[];for(let i=0;i<30;i++){await p.keyboard.press("Tab");focus.push(await p.evaluate(()=>{let e=document.activeElement,r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y);return {label:(e.getAttribute("aria-label")||e.innerText||e.tagName).slice(0,80),visible:!!h&&(e.contains(h)||h.contains(e)),rect:[r.x,r.y,r.width,r.height]}}))}row.keyboard=focus;
     }
    }catch(e){row.status="ERROR";row.error=String(e).slice(0,400)}finally{rows.push(row);if(ctx)await ctx.close()}
   }
  }finally{await server.close();delete process.env.F_TARGET_ROOT;execFileSync("git",["worktree","remove","--force",checkout],{cwd:root})}
 }
 }finally{await writeFile(join(dir,"matrix.json"),JSON.stringify(rows,null,2));await b.close();await rm(tmp,{recursive:true,force:true})}
 console.log("REDTEAM_MATRIX",JSON.stringify({engine,expected:matrix.length*2,measured:rows.filter(x=>x.status==="MEASURED").length,errors:rows.filter(x=>x.status==="ERROR").length,overflow:rows.filter(x=>x.overflow>0).length,clipped:rows.filter(x=>x.clipped?.length).length}));
 if(rows.length!==matrix.length*2||rows.some(x=>x.status==="ERROR"))throw Error("Incomplete evidence");
});
