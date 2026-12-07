// Independent diagnostic cases. Only synthetic fixtures, no production writes.
// PASS is limited to the assertion. BLOCKED_FIXTURE is never a pass.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {attachJourneyMetrics,measuredBack,initialTarget} from "./helpers/journey-metrics.mjs";
import {installChartProbe,verifySymbol,verifyPast,verifyZoom,verifyLatest} from "./helpers/chart-oracle.mjs";
const paths={today:["/log.html#/today",".today-page"],assets:["/log.html#/assets",".range-custom[open]"],market:["/index.html#market",".stage"],log:["/log.html#/log","#run-results"]};
const text=async(p,s)=>(await p.locator(s).first().innerText()).trim();
const attr=(p,s,k)=>p.locator(s).first().getAttribute(k);
const total=p=>attr(p,".account [data-total] [data-krw]","data-krw");
const thumb=p=>attr(p,".slider input[data-end=from]","aria-valuetext");
const blocked=reason=>({status:"BLOCKED_FIXTURE",reason});
const partial=reason=>({status:"PARTIAL",reason});
const visibleInViewport=async l=>l.evaluate(e=>{const r=e.getBoundingClientRect(),d=document.querySelector("#tabbar")?.getBoundingClientRect();return r.top>=0&&r.bottom<=Math.min(innerHeight,d?.top??innerHeight)&&r.width>0});
const cases=[
["A01","today","고밀도 오늘 자산 진입",{f3Orders:true},async p=>{assert.ok(await p.locator(".today-order-action").count()>=3,"고밀도 fixture 미표시");assert.ok(await visibleInViewport(p.locator(".today-wealth a")));assert.equal((await initialTarget(p.locator(".today-wealth a"))).hit,true)}],
["A02","today","미도달 관심가를 대응 조건으로 표시하지 않음",{},async p=>{const a=p.locator('.today-actions a[href="#/market/levels/SYN-A"]');assert.match(await a.innerText(),/합성 관심가/);assert.doesNotMatch(await a.innerText(),/조건 도달/);assert.match(await text(p,".today-reference"),/미도달/)}],
["A03","today","지연 종목은 즉시 대응 대상으로 오인되지 않음",{stale:true},async p=>{assert.match(await text(p,".today-fresh"),/SYN-A/);const a=p.locator('.today-actions a[href="#/market/levels/SYN-A"]');if(await a.count())assert.doesNotMatch(await a.innerText(),/조건 도달/)}],
["A04","today","관심가 없음과 시세 미확인 상태 구별",{f3Orders:true},async p=>{assert.match(await text(p,".today-actions"),/시세 미확인/);assert.match(await text(p,".today-actions"),/Synthetic missing quote/)}],
["A05","today","4번째 미체결 주문 접근",{f3Orders:true},async p=>{assert.equal(await p.locator(".today-order-action").count(),4,"모든 유효 미체결 주문에 접근 가능해야 함");assert.equal(await p.locator('.today-order-action[href="#/log/search/SYN-FOUR"]').count(),1)}],
["A06","today","최근 판단의 정확한 상세 근거",{},async p=>{await p.locator(".today-latest").click();await p.waitForURL(/20261202-1200-SYN-A/);await p.locator(".run").waitFor();assert.match(await text(p,".run"),/Synthetic A/)}],
["A07","today","주문 종목의 정확한 기록 검색어",{},async p=>{await p.locator(".today-order-action").first().click();await p.locator("#run-search").waitFor();assert.equal(await p.locator("#run-search").inputValue(),"SYN-A");assert.match(await text(p,"#run-results"),/Synthetic A/)}],
["A08","today","관심가 링크와 실제 선택 종목 일치",{},async p=>{await p.locator('.today-actions a[href="#/market/levels/SYN-A"]').click();await p.waitForURL(/levels\/SYN-A$/);await p.getByText("전체 관심가 보기",{exact:false}).waitFor();assert.match(await text(p,"#view"),/Synthetic A/)}],
["A09","assets","계좌 추가 제외시 평가액 왕복 불변",{},async p=>{const b=await total(p);await p.locator("[data-compare-key=pension]").click();assert.equal(Number(await total(p)),390);await p.locator("[data-compare-key=pension]").click();assert.equal(await total(p),b)}],
["A10","assets","선택 계좌 누락시 가짜 합계 금지",{missing:true},async p=>{await p.locator("[data-compare-key=pension]").click();assert.equal(await p.locator(".account .perf").count(),0);assert.match(await text(p,"[data-trend-summary]"),/전체 투자성과 계산을 보류합니다/)}],
["A11","assets","비교표 공개가 평가액 및 시작일 변경하지 않음",{},async p=>{const b=await total(p),d=await thumb(p);await p.locator("[data-asset-compare] summary").click();assert.equal(await total(p),b);assert.equal(await thumb(p),d);assert.match(await text(p,"[data-asset-compare] table"),/퇴직연금/)}],
["A12","assets","가상 증여의 성과만 달라지고 복원됨",{gift:true},async p=>{const b=await total(p),a=await text(p,".account .perf");await p.locator(".gift-settings summary").click();await p.locator("[data-gift-mode=without]").click();assert.notEqual(await text(p,".account .perf"),a);assert.equal(await total(p),b);await p.locator("[data-gift-mode=actual]").click();assert.equal(await text(p,".account .perf"),a)}],
["A13","assets","짧은 높이의 하단 기간 포커스 가림",{height:390,dense:true},async p=>{await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await p.waitForFunction(()=>document.querySelector(".range-float")?.hidden===false);const l=p.locator(".range-float input").first();await l.focus();assert.ok(await visibleInViewport(l));assert.equal((await initialTarget(l)).hit,true)}],
["A14","assets","큰 평가액 200% 확대의 가로 넘침",{large:true,width:320},async p=>{await p.evaluate(()=>{let a=[...document.querySelectorAll("body *")].filter(e=>!e.children.length).map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);for(let [e,f] of a)if(f)e.style.fontSize=f*2+"px"});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));return partial("가로 넘침만 검증; 잘림/대비 별도")}],
["A15","assets","정확한 날짜 설정 후 계좌 변경에도 기간 유지",{long:true},async p=>{const l=p.locator(".slider input[data-end=from]");await l.focus();await p.keyboard.press("ArrowRight");const d=await thumb(p);await p.locator("[data-compare-key=pension]").click();assert.equal(await thumb(p),d)}],
["A16","assets","양쪽 손잡이 교차 방지와 단일 조작부",{long:true},async p=>{let a=p.locator(".slider input[data-end=from]"),b=p.locator(".slider input[data-end=to]");await a.focus();await p.keyboard.press("End");await b.focus();await p.keyboard.press("Home");assert.ok(Number(await a.inputValue())<=Number(await b.inputValue()));assert.equal(await p.locator(".slider").count(),1)}],
["A17","market","선택한 두 번째 종목만 활성",{},async p=>{const a=p.locator(".quick-pick").nth(1);const expected=(await a.innerText()).trim();await a.click();assert.ok(await a.evaluate(e=>e.classList.contains("is-active")));assert.equal(await p.locator(".quick-pick.is-active").count(),1);assert.equal(await text(p,".quick-pick.is-active"),expected)}],
["A18","market","선택 종목 가격 및 실제 차트 데이터",{f3History:true},async p=>({status:"PASS",chartEvidence:await verifySymbol(p)})],
["A19","market","과거 이동 후 표시 시간 구간 변화",{f3History:true},async p=>({status:"PASS",chartEvidence:await verifyPast(p)})],
["A20","market","확대 후 표시 봉 수 감소",{f3History:true},async p=>({status:"PASS",chartEvidence:await verifyZoom(p)})],
["A21","market","과거 이동 뒤 최신 봉 복귀",{f3History:true},async p=>({status:"PASS",chartEvidence:await verifyLatest(p)})],
["A22","market","가격선 탭과 해당 종목 가격선",{f3Orders:true},async p=>{await p.locator(".quick-pick").filter({hasText:"Synthetic B"}).click();await p.getByRole("tab",{name:"가격선"}).click();await p.locator(".panel-ladder").waitFor();assert.match(await text(p,".ladder-top"),/Synthetic B/);assert.match(await text(p,".rung-line"),/합성 도달 조건.*200/s)}],
["A23","market","ETF 구성 감시 실제 보고서 도달",{},async p=>{await p.getByRole("link",{name:"ETF 구성 감시"}).click();await p.waitForURL(/market\/etf/);await p.locator(".etf").waitFor();assert.match(await text(p,".worth"),/합성 ETF/);assert.match(await text(p,".etf"),/리밸런싱 일지/);assert.match(await text(p,".rebal"),/5\.0%/)}],
["A24","market","짧은 가로 화면에서 레일의 차트 가림",{width:1024,height:390},async p=>{assert.ok(await p.evaluate(()=>{let r=document.querySelector("#tabbar").getBoundingClientRect(),s=document.querySelector(".stage").getBoundingClientRect();return r.right<=s.left||r.left>=s.right||r.bottom<=s.top||r.top>=s.bottom}))}],
["A25","log","20건 초과 기록에서 이전 판단 검색",{f3Records:true},async p=>{await p.locator("#run-search").fill("SYN-OLD");assert.equal(await p.locator(".rr").count(),0);assert.match(await text(p,"#run-search-summary"),/전체 25건.*불러온 20건.*0건/);await p.locator("#more-runs").click();await p.locator(".rr").waitFor();assert.match(await text(p,".rr"),/Synthetic old judgment/);assert.match(await text(p,"#run-search-summary"),/전체 25건.*불러온 25건.*1건/)}],
["A26","log","다른 계좌 선택시 목록 내용 실제 변화",{f3Records:true},async p=>{const before=await p.locator(".rr").allTextContents();assert.ok(before.some(x=>x.includes("Synthetic A"))&&before.some(x=>x.includes("Synthetic B")));await p.locator('[data-chip=pension]').click();const after=await p.locator(".rr").allTextContents();assert.ok(after.length>0&&after.length<before.length);assert.ok(after.every(x=>x.includes("Synthetic B")));await p.locator('[data-chip=all]').click();assert.deepEqual(await p.locator(".rr").allTextContents(),before)}],
["A27","log","정확한 검색 후 상세에서 뒤로 검색 문맥 복원",{},async (p,row)=>{await p.locator("#run-search").fill("SYN-A");await p.locator(".rr").first().click();await p.locator(".run").waitFor();await measuredBack(p,row);await p.locator("#run-search").waitFor();assert.equal(await p.locator("#run-search").inputValue(),"SYN-A")}],
["A28","log","5일 성과와 현재 성과 숫자 기준 구분",{f3Records:true},async p=>{await p.locator('a[href="#/log/score"]').click();await p.locator(".bars").waitFor();assert.match(await text(p,".bars"),/수익 [＋+]?20(?:[.,]0+)?%/);await p.locator('[data-h="5"]').click();assert.match(await text(p,".bars"),/수익 [＋+]?8(?:[.,]0+)?%/);assert.match(await text(p,".bars"),/5일 경과/);await p.locator("[data-h=now]").click();assert.match(await text(p,".bars"),/수익 [＋+]?20(?:[.,]0+)?%/)}],
["A29","log","검색 무결과에 전체 및 로드 범위 표시",{},async p=>{await p.locator("#run-search").fill("NO-MATCH");assert.equal(await p.locator(".rr").count(),0);assert.match(await text(p,"#run-search-summary"),/전체 1건.*불러온 1건.*0건/)}],
["A30","log","검색 입력 후 포커스 및 입력 내용 유지",{width:320},async p=>{const l=p.locator("#run-search");await l.focus();await p.keyboard.type("SYN-A");assert.equal(await l.inputValue(),"SYN-A");assert.ok(await l.evaluate(e=>e===document.activeElement));assert.match(await text(p,"#run-results"),/Synthetic A/)}]
];
test("independent F2R 30 diagnostic journeys",{timeout:600000},async()=>{
 const server=await serveDemo(),o=new URL(server.url).origin,b=await launchBrowser(),engine=process.env.PLAYWRIGHT_BROWSER||"chromium",dir=resolve(root,"browser-artifacts/f-baseline/redteam-new30",engine),rows=[];
 await mkdir(dir,{recursive:true});
 try{for(const [id,screen,title,options,fn] of cases){
 const ctx=await b.newContext({viewport:{width:options.width||390,height:options.height||844},reducedMotion:"reduce"}),r={id,screen,title,status:"UNVERIFIED",cost:null};
 try{await mockProduction(ctx,o,{expanded:true,fullRoutes:true,fixedTime:"2026-12-07T03:00:00Z",...options});
 if(["A18","A19","A20","A21"].includes(id))await installChartProbe(ctx,o);const flush=await attachJourneyMetrics(ctx,r,o);
 const p=await ctx.newPage();await p.clock.setFixedTime(new Date("2026-12-07T03:00:00Z"));
 await p.goto(o+paths[screen][0]);await p.locator(paths[screen][1]).first().waitFor({timeout:12000});if(id==="A01")r.initialTarget=await initialTarget(p.locator(".today-wealth a"));const outcome=await fn(p,r);Object.assign(r,outcome||{status:"PASS"});
 await flush(p);await p.screenshot({path:resolve(dir,id+".png"),fullPage:true,timeout:8000});
 }catch(e){r.status="FAIL";r.error=String(e).slice(0,700)}finally{await ctx.close();rows.push(r)}
 }}finally{await writeFile(resolve(dir,"results.json"),JSON.stringify(rows,null,2));await b.close();await server.close()}
 assert.equal(rows.length,30);console.log("Independent journeys",JSON.stringify(rows));assert.equal(rows.filter(r=>r.status==="FAIL").length,0)
});
