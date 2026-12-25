// F2 adversarial production checks. Synthetic responses only, existing engine.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
import {open} from "./helpers/f2-layout.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {attachJourneyMetrics,initialTarget} from "./helpers/journey-metrics.mjs";
test("F2 production: separate adversarial paths",{timeout:600000},async()=>{
 const server=await serveDemo(),origin=new URL(server.url).origin,b=await launchBrowser(),engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/f2-production",engine);
 await mkdir(dir,{recursive:true});const rows=[];
 const cases=[
 ["N35","today",async p=>{const a=p.locator(".today-wealth a");/* F안: 자산이 첫 탭이자 기본 화면이라 오늘의 자산 바로가기는 맨 아래 한 줄. 첫 화면 노출 대신 도달·이동만 확인 */await a.evaluate(e=>e.scrollIntoView({block:"center"}));assert.ok(await a.evaluate(e=>{const r=e.getBoundingClientRect(),dock=document.querySelector("#tabbar")?.getBoundingClientRect();return r.top>=0&&r.bottom<=Math.min(innerHeight,dock?.top??innerHeight)}),"Today asset entry must be reachable above the dock");await a.click();await p.locator(".period-dock .slider").waitFor()}],
 ["N41","market",async p=>{const link=p.getByRole("link",{name:"ETF 구성 감시"});const first=await initialTarget(link);if(!process.env.F_TARGET_ROOT)assert.ok(first.inViewport&&first.hit,JSON.stringify(first));await link.click();await p.waitForURL(/market\/etf/);return {initialTarget:first}}],
 ["N42","market",async p=>{await p.getByRole("tab",{name:"히트맵"}).click();await p.locator(".heat").waitFor()}],
 ["N45","log",async p=>{await p.locator(".rr").first().click();await p.locator(".run").waitFor();assert.match(await p.locator(".run").innerText(),/주문/)}],
 ];
 try{
 for(const [id,screen,fn] of cases){const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"}),rec={id,screen,status:"UNVERIFIED"};try{await mockProduction(ctx,origin,{expanded:true,gift:true,fullRoutes:true,fixedTime:"2026-12-07T03:00:00Z"});const flush=await attachJourneyMetrics(ctx,rec,origin);const p=await ctx.newPage();await p.clock.setFixedTime(new Date("2026-12-07T03:00:00Z"));await open(ctx,p,screen,origin);if(id==="N35")rec.initialTarget=await initialTarget(p.locator(".today-wealth a"));const limit=await fn(p);await flush(p);rec.status=typeof limit==="string"?limit.split(":")[0]:"PASS";if(typeof limit==="string")rec.limit=limit;else if(limit)Object.assign(rec,limit)}catch(e){rec.status="FAIL";rec.error=String(e).slice(0,500)}finally{rows.push(rec);await ctx.close()}}
 }finally{await writeFile(resolve(dir,"results.json"),JSON.stringify(rows,null,2));await b.close();await server.close()}
 console.log("F2 production adversarial",JSON.stringify({rows:rows.length,failures:rows.filter(x=>x.status!=="PASS")}));
 assert.equal(rows.length,cases.length);assert.equal(rows.filter(x=>x.status!=="PASS").length,0);
});
