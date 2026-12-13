// Isolated prototype; no financial contract, network calls or deployment.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
const widths=[320,375,390,430,768,1024,1440],themes=["black","espresso","storm","cobalt"],routes=["today","assets","market","log"];
test("F2R prototype cross-engine layout and new 20 synthetic journeys", {timeout:600000},async()=>{
 const server=await serveDemo(),origin=new URL(server.url).origin,b=await launchBrowser(),engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/f2-prototype",engine);
 await mkdir(dir,{recursive:true});const layout=[],journeys=[],p=await b.newPage();await p.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const open=async(v,r,w=390,h=844,theme="black",scale=false)=>{await p.setViewportSize({width:w,height:h});await p.goto(origin+"/test-browser/fixtures/f2-prototype.html?v="+v+"&p="+r);await p.locator(".layout .block").first().waitFor();await p.locator("#theme").selectOption(theme);if(scale)await p.evaluate(()=>{const a=[...document.querySelectorAll("body *")].filter(e=>e instanceof HTMLElement&&e.children.length===0&&e.textContent.trim()).map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);for(const [e,f] of a)if(f)e.style.fontSize=f*2+"px"});};
 const click=s=>p.locator(s).first().click(),txt=s=>p.locator(s).first().innerText(),poly=()=>p.locator(".chart polyline").first().getAttribute("points");
 const match=async(s,t)=>assert.ok((await txt(s)).includes(t),s+" missing "+t);
 const count=async(s,n)=>assert.equal(await p.locator(s).count(),n);
 const change=async s=>{const old=await poly();await click(s);assert.notEqual(await poly(),old)};
 const cases=[
 ["N31","today",async()=>{await click("a[data-focus-symbol=QLD]");await match(".marketquote","$69.80")}],
 ["N32","today",async()=>{await click("a[data-focus-record=VOO]");assert.equal(await p.locator("#search").inputValue(),"VOO");await count("#results details[open]",1)}],
 ["N33","today",async()=>{await click("a[data-focus-record=QLD]");assert.equal(await p.locator("#search").inputValue(),"QLD")}],
 ["N34","today",async()=>{await click(".strategy summary");await match(".strategy","인플레 과열")}],
 ["N35","today",async()=>{await click("a[data-route=assets].tablink");await match("h1","자산")}],
 ["N36","market",async()=>{await click("[data-symbol=VOO]");await match(".marketquote","$512.10")}],
 ["N37","market",async()=>change('[data-chart="과거"]')],
 ["N38","market",async()=>{await change('[data-chart="확대"]');await match("#chartstate","범위 6봉")}],
 ["N39","market",async()=>change('[data-unit="주봉"]')],
 ["N40","market",async()=>{await click('[data-chart="과거"]');await click('[data-chart="최근"]');await match("#chartstate","최근")}],
 ["N41","market",async()=>{await click(".watch summary");await match(".watch","합성 ETF 구성 변화")}],
 ["N42","market",async()=>{await click("[data-refresh]");await match("#quote-status","실제 네트워크 호출 없음")}],
 ["N43","log",async()=>{await p.locator("#search").fill("unmatched");await match("#results","일치하는 판단 없음");await p.locator("#search").fill("");await count("#results details",4)}],
 ["N44","log",async()=>{await click("[data-filter=DC]");await count("#results details",1)}],
 ["N45","log",async()=>{await click("#results summary");await match("#results details[open]","사후 검증");await match("#results details[open]","주문")}],
 ["N46","log",async()=>{await click(".scores summary");await match(".scores details[open]","실제 판단 성적이 아닙니다")}],
 ["N47","assets",async()=>{await click('[data-account="주 계좌"]');await click('[data-account="바이오"]');await count("[data-account][aria-pressed=true]",1)}],
 ["N48","assets",async()=>{const old=await txt(".hero");await click(".controls summary");await click("[data-gift]");assert.equal(await txt(".hero"),old);await match(".balance","가상");await count(".donut",1)}],
 ["N49","assets",async()=>{await p.locator("#from").focus();await p.keyboard.press("ArrowRight");await match("#dates","2026.08.01");assert.equal(await p.locator("#from").getAttribute("aria-valuetext"),"2026.08.01")}],
 ["N50","assets",async()=>{await click("[data-account=DC]");await click("[data-currency]");await click("nav [data-route=market]");await click("nav [data-route=assets]");assert.equal(await p.locator("[data-account=DC]").getAttribute("aria-pressed"),"true");await match(".hero","$")}]
 ];
 try{
 for(const theme of themes)for(const w of widths)for(const r of routes)for(const mode of theme==="black"&&[320,390,1440].includes(w)?["normal","text200","short"]:["normal"]){
 const rec={theme,w,r,mode,status:"UNVERIFIED"};try{await open("F2R",r,w,mode==="short"?390:w<768?844:1000,theme,mode==="text200");Object.assign(rec,await p.evaluate(()=>({overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),scrollPx:Math.max(0,document.documentElement.scrollHeight-innerHeight),shortButtons:[...document.querySelectorAll("button")].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.height<43.5}).length})));rec.status=rec.overflow||rec.shortButtons?"FAIL":"PASS";if((w===390||w===1440)&&mode==="normal"||rec.status==="FAIL")await p.screenshot({path:resolve(dir,[r,theme,w,mode].join("-")+".png"),fullPage:true});}catch(e){rec.status="ERROR";rec.error=String(e).slice(0,400)}layout.push(rec);
 }
 for(const v of ["A","B","C","D","E","F2","F2R"])for(const [id,r,fn] of cases){
 const rec={v,id,r,status:"UNVERIFIED"};try{await open(v,r);await p.evaluate(()=>{window.cost={clicks:0,keys:0,scroll:0,last:scrollY,nav:0};document.addEventListener("click",e=>{cost.clicks++;if(e.target.closest("[data-route]"))cost.nav++},true);document.addEventListener("keydown",()=>cost.keys++,true);addEventListener("scroll",()=>{cost.scroll+=Math.abs(scrollY-cost.last);cost.last=scrollY})});await fn();await p.waitForTimeout(30);Object.assign(rec,await p.evaluate(()=>cost));rec.status="PASS"}catch(e){rec.status="FAIL";rec.error=String(e).slice(0,400)}journeys.push(rec);
 }
 }finally{await writeFile(resolve(dir,"layout.json"),JSON.stringify(layout,null,2));await writeFile(resolve(dir,"journeys.json"),JSON.stringify(journeys,null,2));await b.close();await server.close()}
 console.log("F2 PROTOTYPE",JSON.stringify({layout:layout.length,layoutFails:layout.filter(x=>x.status!=="PASS").length,journeys:journeys.length,journeyFails:journeys.filter(x=>x.status!=="PASS").length}));
 assert.equal(layout.length,136);assert.equal(journeys.length,140);assert.equal(layout.filter(x=>x.status!=="PASS").length,0);assert.equal(journeys.filter(x=>x.status!=="PASS").length,0);
});
