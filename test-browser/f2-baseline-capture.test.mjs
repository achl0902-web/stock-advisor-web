// Audit-only baseline. Production pages, synthetic fixtures, no real network.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
const routes=[["today","/log.html#/today",".today-page"],["assets","/log.html#/assets",".range-custom[open]"],["market","/index.html#market",".stage"],["log","/log.html#/log","#run-results"]];
test("F2 frozen production baseline, synthetic only", {timeout:600000},async()=>{
 const server=await serveDemo(),origin=new URL(server.url).origin,browser=await launchBrowser();
 const engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/f2-production",engine);
 await mkdir(dir,{recursive:true});const rows=[];
 try {
 for(const [name,path,ready] of routes) for(const theme of ["black","espresso","storm","cobalt"]) for(const width of [320,375,390,430,768,1024,1440]){
 const modes=theme==="black"&&[320,390,1440].includes(width)?["normal","text200","short"]:["normal"];
 for(const mode of modes){
 const height=mode==="short"?390:width<768?844:1000;
 const c=await browser.newContext({viewport:{width,height}});const rec={name,theme,width,height,mode,status:"UNVERIFIED"};
 try {
 await mockProduction(c,origin,{expanded:true,gift:true,stale:true});
 await c.addInitScript(t=>localStorage.setItem("sa:theme",t),theme);
 const p=await c.newPage();await p.goto(origin+path);await p.locator(ready).first().waitFor({timeout:12000});
 if(mode==="text200")await p.evaluate(()=>{for(const e of document.querySelectorAll("body *")){if(e instanceof HTMLElement&&e.children.length===0&&e.textContent.trim()){const f=parseFloat(getComputedStyle(e).fontSize);if(f)e.style.fontSize=f*2+"px"}}});
 await p.evaluate(()=>document.fonts.ready);
 Object.assign(rec,await p.evaluate(()=>({scroll:Math.max(0,document.documentElement.scrollHeight-innerHeight),overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),palette:document.documentElement.dataset.palette,headings:[...document.querySelectorAll("h1,h2,h3")].filter(e=>e.getBoundingClientRect().bottom<=innerHeight&&e.getBoundingClientRect().top>=0).map(e=>e.textContent.trim()),buttons:[...document.querySelectorAll("button")].filter(e=>e.getBoundingClientRect().height>0).length})));
 rec.status="MEASURED";if([390,1440].includes(width)&&mode==="normal"||mode!=="normal")await p.screenshot({path:resolve(dir,[name,theme,width,mode].join("-")+".png"),fullPage:true,timeout:8000});
 }catch(e){rec.status="ERROR";rec.error=String(e).slice(0,500)}finally{rows.push(rec);await c.close()}
 }}
 }finally{await writeFile(resolve(dir,"results.json"),JSON.stringify(rows,null,2));await browser.close();await server.close()}
 console.log("F2 BASELINE",JSON.stringify({rows:rows.length,errors:rows.filter(x=>x.status==="ERROR").length,overflow:rows.filter(x=>x.overflow>0).length}));
 assert.equal(rows.length,136);assert.equal(rows.filter(x=>x.status==="ERROR").length,0);
});
