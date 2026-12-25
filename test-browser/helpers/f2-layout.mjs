// F2 cross-palette layout, split evenly over the f2-layout-*.test.mjs files so that CI can run the parts at once.
import {palettes} from "../../test/fixtures/palettes.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./browser.mjs";
import {mockProduction} from "./mock-production.mjs";
const screens={today:["/log.html#/today",".today-page"],assets:["/log.html#/assets",".period-dock .slider"],market:["/index.html#market",".stage"],log:["/log.html#/log","#run-results"]};
export async function open(ctx,p,screen,origin){let [path,ready]=screens[screen];await p.goto(origin+path);await p.locator(ready).first().waitFor({timeout:12000});if(screen==="market"){const b=p.locator(".chart-open");if(await b.count())await b.click();}/* F안: 휴대폰 차트는 열어야 보인다 */}
const PARTS=6; // f2-layout-1..6.test.mjs
const cells=palettes.flatMap(theme=>[320,375,390,430,768,1024,1440].flatMap(width=>Object.keys(screens).flatMap(screen=>(theme==="graphite"&&[320,390,1440].includes(width)?["normal","text200","short"]:["normal"]).map(mode=>({theme,width,screen,mode})))));
export const layoutTest=part=>test("F2 cross-palette layout "+part+"/"+PARTS,{timeout:600000},async()=>{
 assert.equal(cells.length,palettes.length*7*4+3*2*4);
 const mine=cells.filter((_,i)=>i%PARTS===part-1);
 const server=await serveDemo(),origin=new URL(server.url).origin,b=await launchBrowser(),engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/f2-production",engine);
 await mkdir(dir,{recursive:true});const rows=[];
 try{
 for(const {theme,width,screen,mode} of mine){
 const ctx=await b.newContext({viewport:{width,height:mode==="short"?390:width<768?844:1000},reducedMotion:"reduce"}),rec={screen,theme,width,mode,status:"UNVERIFIED"};try{await mockProduction(ctx,origin,{expanded:true,gift:true,fullRoutes:true,stale:true});await ctx.addInitScript(t=>localStorage.setItem("sa:theme",t),theme);const p=await ctx.newPage();await open(ctx,p,screen,origin);
 if(mode==="text200")await p.evaluate(()=>{const nodes=[...document.querySelectorAll("body *")].filter(e=>e instanceof HTMLElement&&e.children.length===0&&e.textContent.trim()).map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);for(const [e,f] of nodes)if(f)e.style.fontSize=f*2+"px"});
 Object.assign(rec,await p.evaluate(()=>({overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),scrollPx:Math.max(0,document.documentElement.scrollHeight-innerHeight),palette:document.documentElement.dataset.palette,railOverlap:(()=>{if(innerWidth<1024)return 0;const rail=document.querySelector("#tabbar").getBoundingClientRect();return Math.max(0,...[...document.querySelectorAll(".top, #view, .stage, .market-links")].filter(e=>e.getClientRects().length).map(e=>rail.right-e.getBoundingClientRect().left));})()})));rec.status=rec.overflow>0||rec.railOverlap>0.5||rec.palette!==theme?"FAIL":"PASS";if(rec.status==="FAIL"||[390,1440].includes(width)&&mode==="normal")await p.screenshot({path:resolve(dir,[screen,theme,width,mode].join("-")+".png"),fullPage:true,timeout:8000});
 }catch(e){rec.status="FAIL";rec.error=String(e).slice(0,500)}finally{rows.push(rec);await ctx.close()}
 }
 }finally{await writeFile(resolve(dir,"layout-"+part+".json"),JSON.stringify(rows,null,2));await b.close();await server.close()}
 console.log("F2 cross-palette layout",JSON.stringify({part,rows:rows.length,failures:rows.filter(x=>x.status!=="PASS")}));
 assert.equal(rows.length,mine.length);assert.equal(rows.filter(x=>x.status!=="PASS").length,0);
});
