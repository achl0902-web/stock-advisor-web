// F2 adversarial production checks. Synthetic responses only, existing engine.
import { palettes } from "../test/fixtures/palettes.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {attachJourneyMetrics,initialTarget} from "./helpers/journey-metrics.mjs";
import {installChartProbe,verifySymbol,verifyPast,verifyZoom,verifyLatest} from "./helpers/chart-oracle.mjs";
const screens={today:["/log.html#/today",".today-page"],assets:["/log.html#/assets",".period-dock .slider"],market:["/index.html#market",".stage"],log:["/log.html#/log","#run-results"]};
test("F2 production: 20 separate adversarial paths and cross-palette layout",{timeout:600000},async()=>{
 const server=await serveDemo(),origin=new URL(server.url).origin,b=await launchBrowser(),engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/f2-production",engine);
 await mkdir(dir,{recursive:true});const rows=[];
 async function open(ctx,p,screen){let [path,ready]=screens[screen];await p.goto(origin+path);await p.locator(ready).first().waitFor({timeout:12000});if(screen==="market"){const b=p.locator(".chart-open");if(await b.count())await b.click();}/* F안: 휴대폰 차트는 열어야 보인다 */}
 // 계좌·날짜·상세 설정은 도크 설정(⚙) 안에 있다. 숨겨져 있으면 먼저 연다.
 async function openSettings(p){if(await p.locator(".period-dock-settings").isHidden()){await p.locator("[data-dock-more]").click();await p.locator(".period-dock-settings").waitFor({state:"visible"});}}
 const cases=[
 ["N31","today",async p=>{assert.ok(await p.evaluate(()=>{const q=s=>document.querySelector(s);const els=[q(".today-actions:not(.today-ref)"),q(".today-qld"),q(".today-wealth"),q(".today-dd"),q(".today-reference")];return els.every(Boolean)&&els.every((e,i)=>i===0||(els[i-1].compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING))}),"오늘 순서: 문장·할 일 → QLD 전략 → 자산 요약 → 하락 비교 → 미도달 관심가")}],
 ["N32","today",async p=>{await p.locator(".today-actions a[href*=market]").first().click();await p.locator(".sheet [data-part=관심가]").waitFor();assert.match(p.url(),/#\/today$/)}],
 ["N33","today",async p=>{await p.locator(".today-order-action").first().click();await p.locator("#run-search").waitFor();assert.ok(await p.locator("#run-search").inputValue())}],
 ["N34","today",async p=>{/* QLD 전략 요약은 오늘 탭: 상태·복귀일만, 예상 매매일은 없음 */await p.locator(".today-qld").waitFor();const t=await p.locator(".today-qld").innerText();assert.match(t,/복귀일/);assert.doesNotMatch(t,/예상 매매일/)}],
 ["N35","today",async p=>{const a=p.locator(".today-wealth a");/* F안: 자산이 첫 탭이자 기본 화면이라 오늘의 자산 바로가기는 맨 아래 한 줄. 첫 화면 노출 대신 도달·이동만 확인 */await a.evaluate(e=>e.scrollIntoView({block:"center"}));assert.ok(await a.evaluate(e=>{const r=e.getBoundingClientRect(),dock=document.querySelector("#tabbar")?.getBoundingClientRect();return r.top>=0&&r.bottom<=Math.min(innerHeight,dock?.top??innerHeight)}),"Today asset entry must be reachable above the dock");await a.click();await p.locator(".period-dock .slider").waitFor()}],
 ["N36","market",async p=>({chartEvidence:await verifySymbol(p)})],
 ["N37","market",async p=>({chartEvidence:await verifyPast(p)})],
 ["N38","market",async p=>({chartEvidence:await verifyZoom(p)})],
 ["N39","market",async p=>{await p.getByRole("tab",{name:"가격선"}).click();await p.locator(".panel-ladder").waitFor()}],
 ["N40","market",async p=>({chartEvidence:await verifyLatest(p)})],
 ["N41","market",async p=>{const link=p.getByRole("link",{name:"ETF 구성 감시"});const first=await initialTarget(link);if(!process.env.F_TARGET_ROOT)assert.ok(first.inViewport&&first.hit,JSON.stringify(first));await link.click();await p.waitForURL(/market\/etf/);return {initialTarget:first}}],
 ["N42","market",async p=>{await p.getByRole("tab",{name:"히트맵"}).click();await p.locator(".heat").waitFor()}],
 ["N43","log",async p=>{await p.locator("#run-search").fill("unmatched");assert.match(await p.locator("#run-results").innerText(),/검색 결과가 없습니다/);await p.locator("#run-search").fill("");assert.ok(await p.locator(".rr").count())}],
 ["N44","log",async p=>{const before=await p.locator(".rr").allTextContents();assert.ok(before.some(x=>x.includes("Synthetic A"))&&before.some(x=>x.includes("Synthetic B")));await p.locator('[data-chip=pension]').click();const after=await p.locator(".rr").allTextContents();assert.ok(after.length>0&&after.length<before.length);assert.ok(after.every(x=>x.includes("Synthetic B")));await p.locator('[data-chip=all]').click();assert.deepEqual(await p.locator(".rr").allTextContents(),before)}],
 ["N45","log",async p=>{await p.locator(".rr").first().click();await p.locator(".run").waitFor();assert.match(await p.locator(".run").innerText(),/주문/)}],
 ["N46","log",async p=>{await p.locator('a[href="#/log/score"]').click();await p.locator(".bars").waitFor();assert.match(await p.locator("#view").innerText(),/벤치마크/)}],
 ["N47","assets",async p=>{const amount=()=>p.locator(".account [data-total] [data-krw]").getAttribute("data-krw");const before=await amount(),perf=await p.locator(".account .perf").innerText();await openSettings(p);await p.locator('[data-compare-key=pension]').click();assert.equal(await p.locator('[data-compare-key=pension]').getAttribute("aria-pressed"),"true");assert.equal(Number(await amount()),390);assert.notEqual(await p.locator(".account .perf").innerText(),perf);await p.locator('[data-compare-key=pension]').click();assert.equal(await amount(),before);assert.equal(await p.locator(".account .perf").innerText(),perf)}],
 ["N48","assets",async p=>{const v=await p.locator(".account [data-total] [data-krw]").getAttribute("data-krw"),perf=await p.locator(".account .perf").innerText();await openSettings(p);await p.locator(".gift-settings summary").click();await p.locator("[data-gift-mode=without]").click();assert.equal(await p.locator(".account [data-total] [data-krw]").getAttribute("data-krw"),v);assert.equal(await p.locator(".donut").count(),1);assert.notEqual(await p.locator(".account .perf").innerText(),perf);await p.locator("[data-gift-mode=actual]").click();assert.equal(await p.locator(".account .perf").innerText(),perf)}],
 ["N49","assets",async p=>{let x=p.locator('.slider input[data-end=from]');let old=await x.getAttribute("aria-valuetext");await x.focus();await p.keyboard.press("ArrowRight");assert.notEqual(await x.getAttribute("aria-valuetext"),old)}],
 ["N50","assets",async p=>{await openSettings(p);await p.locator('[data-unit=USD]').click();await p.locator('#tabbar a[data-tab=sise]').click();await p.locator(".stage").waitFor();await p.locator('#tabbar a[data-tab=assets]').click();await p.locator(".period-dock .slider").waitFor();assert.equal(await p.locator('[data-unit=USD]').getAttribute("aria-pressed"),"true")}]
 ];
 try{
 for(const [id,screen,fn] of cases){const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"}),rec={id,screen,status:"UNVERIFIED"};try{await mockProduction(ctx,origin,{expanded:true,gift:true,fullRoutes:true,f3Records:id==="N44",f3History:["N36","N37","N38","N40"].includes(id),fixedTime:"2026-12-07T03:00:00Z"});if(["N36","N37","N38","N40"].includes(id))await installChartProbe(ctx,origin);const flush=await attachJourneyMetrics(ctx,rec,origin);const p=await ctx.newPage();await p.clock.setFixedTime(new Date("2026-12-07T03:00:00Z"));await open(ctx,p,screen);if(id==="N35")rec.initialTarget=await initialTarget(p.locator(".today-wealth a"));const limit=await fn(p);await flush(p);rec.status=typeof limit==="string"?limit.split(":")[0]:"PASS";if(typeof limit==="string")rec.limit=limit;else if(limit)Object.assign(rec,limit)}catch(e){rec.status="FAIL";rec.error=String(e).slice(0,500)}finally{rows.push(rec);await ctx.close()}}
 if(!process.env.F3_JOURNEYS_ONLY)for(const theme of palettes)for(const width of [320,375,390,430,768,1024,1440])for(const screen of Object.keys(screens))for(const mode of theme==="graphite"&&[320,390,1440].includes(width)?["normal","text200","short"]:["normal"]){
 const ctx=await b.newContext({viewport:{width,height:mode==="short"?390:width<768?844:1000},reducedMotion:"reduce"}),rec={screen,theme,width,mode,status:"UNVERIFIED"};try{await mockProduction(ctx,origin,{expanded:true,gift:true,fullRoutes:true,stale:true});await ctx.addInitScript(t=>localStorage.setItem("sa:theme",t),theme);const p=await ctx.newPage();await open(ctx,p,screen);
 if(mode==="text200")await p.evaluate(()=>{const nodes=[...document.querySelectorAll("body *")].filter(e=>e instanceof HTMLElement&&e.children.length===0&&e.textContent.trim()).map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);for(const [e,f] of nodes)if(f)e.style.fontSize=f*2+"px"});
 Object.assign(rec,await p.evaluate(()=>({overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),scrollPx:Math.max(0,document.documentElement.scrollHeight-innerHeight),palette:document.documentElement.dataset.palette,railOverlap:(()=>{if(innerWidth<1024)return 0;const rail=document.querySelector("#tabbar").getBoundingClientRect();return Math.max(0,...[...document.querySelectorAll(".top, #view, .stage, .market-links")].filter(e=>e.getClientRects().length).map(e=>rail.right-e.getBoundingClientRect().left));})()})));rec.status=rec.overflow>0||rec.railOverlap>0.5||rec.palette!==theme?"FAIL":"PASS";if(rec.status==="FAIL"||[390,1440].includes(width)&&mode==="normal")await p.screenshot({path:resolve(dir,[screen,theme,width,mode].join("-")+".png"),fullPage:true,timeout:8000});
 }catch(e){rec.status="FAIL";rec.error=String(e).slice(0,500)}finally{rows.push(rec);await ctx.close()}
 }
 }finally{await writeFile(resolve(dir,"results.json"),JSON.stringify(rows,null,2));await b.close();await server.close()}
 console.log("F2 production adversarial",JSON.stringify({rows:rows.length,failures:rows.filter(x=>x.status!=="PASS")}));
 assert.equal(rows.length,process.env.F3_JOURNEYS_ONLY?20:20 + palettes.length * 7 * 4 + 3 * 2 * 4);assert.equal(rows.filter(x=>x.status!=="PASS").length,0);
});
