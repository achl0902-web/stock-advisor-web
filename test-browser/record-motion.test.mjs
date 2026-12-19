// Public app entry, real routing and date readers; only the financial responses are synthetic.
import test from "node:test";
import assert from "node:assert/strict";
import {serveDemo,launchBrowser} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";

for (const mode of ["animated","fallback","reduced"]) test("기록 표지·필름스트립: 클릭·되돌아가기·날짜/동작 줄이기 "+mode,{timeout:45000},async()=>{
  const s=await serveDemo(),origin=new URL(s.url).origin,b=await launchBrowser();
  try {
    const ctx=await b.newContext({viewport:{width:390,height:740},isMobile:true,hasTouch:true,reducedMotion:mode==="reduced"?"reduce":"no-preference"});
    await mockProduction(ctx,origin,{expanded:true,gift:true,fullRoutes:true,f3Records:true,f3Orders:true,long:true});
    await ctx.addInitScript(m=>{
      window.shuttles=[];
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(...args){
        if(this.hasAttribute("data-day-body")||this.hasAttribute("data-record-symbol")) window.shuttles.push({target:this.hasAttribute("data-day-body")?"day":"symbol",frames:args[0]});
        return animate.apply(this,args);
      };
      window.stamps=[];
      // Count actual shared-element marks for native transitions without changing navigation.
      new MutationObserver(records=>{
        for(const {target} of records) if(target.matches?.("[data-record-symbol]")&&target.style.viewTransitionName==="record-symbol")window.stamps.push(target.textContent);
      }).observe(document,{subtree:true,attributes:true,attributeFilter:["style"]});
      if(m==="fallback") Object.defineProperty(document,"startViewTransition",{value:undefined,configurable:true});
    }, mode);
    const p=await ctx.newPage(), errors=[];p.on("pageerror",e=>errors.push(e.message));
    await p.goto(origin+"/log.html#/log");
    const row=p.locator('#run-results .rr').filter({has:p.locator('[data-record-symbol]')}).first();
    const id=await row.getAttribute("href"),code=await row.locator("[data-record-symbol]").textContent();
    await row.click();
    const detail=p.locator(".run .hero [data-record-symbol]");
    await detail.waitFor();assert.equal(await detail.textContent(),code);assert.equal(new URL(p.url()).hash,id);
    await p.locator(".back").click();await row.waitFor();await p.waitForFunction(()=>document.activeElement?.matches("#run-results .rr"));
    assert.equal(await row.evaluate(x=>document.activeElement===x),true);
    const observed=await p.evaluate(()=>[window.stamps.length,window.shuttles.filter(x=>x.target==="symbol").length,typeof document.startViewTransition]);
    if(mode==="reduced") assert.deepEqual(observed.slice(0,2),[0,0]);
    else if(observed[2]!=="function")assert.ok(observed[1]>=2,"forward/back use the real symbol via WAAPI");
    else assert.ok(observed[0]>=2,"native transition pairs the row and detail identifiers");
    await p.locator('#tabbar [data-tab="today"]').click();
    const cal=p.locator("[data-date-calendar]");await cal.locator("summary").click();
    const body=cal.locator("[data-day-body]");await body.locator(".hint,li").first().waitFor();
    await p.waitForFunction(()=>!!document.querySelector("[data-day-body]")?.dataset.dateRendered);
    const start=await body.getAttribute("data-date-rendered"),prev=cal.getByRole("button",{name:"전날 기록"}),next=cal.getByRole("button",{name:"다음 날 기록"});
    await prev.click();await p.waitForFunction(d=>document.querySelector("[data-day-body]")?.dataset.dateRendered<d,start);
    const older=await body.getAttribute("data-date-rendered");assert.notEqual(start,older);
    await next.focus();await p.keyboard.press("Enter");await p.waitForFunction(d=>document.querySelector("[data-day-body]")?.dataset.dateRendered===d,start);
    assert.equal(await next.evaluate(el=>el===document.activeElement),true);
    const film=cal.locator("[data-day-film]");
    const swipe=(dy,dx)=>film.evaluate((target,[dy,dx])=>{
      const emit=(type,x,y)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,isPrimary:true,button:0,pointerId:7,pointerType:"touch",clientX:x,clientY:y}));
      emit("pointerdown",165,80);emit("pointerup",165+dx,80+dy);
    },[dy,dx]);
    await swipe(65,30);assert.equal(await body.getAttribute("data-date-rendered"),start);
    await swipe(4,72);await p.waitForFunction(d=>document.querySelector("[data-day-body]")?.dataset.dateRendered===d,older);
    const filmFrames=await p.evaluate(()=>window.shuttles.filter(x=>x.target==="day").map(x=>x.frames[0].transform));
    if(mode==="reduced")assert.deepEqual(filmFrames,[]);else for(const dir of [32,-32])assert.ok(filmFrames.includes(`translateX(${dir}px)`));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
    assert.deepEqual(errors,[]);
  } finally {await b.close();await s.close();}
});

test("이전 전환의 늦은 실패가 두 번째 전환의 동일한 마크를 정리하지 않는다",{timeout:20000},async()=>{
  const s=await serveDemo(), origin=new URL(s.url).origin, b=await launchBrowser();
  try{
    const p=await b.newPage({viewport:{width:390,height:740},reducedMotion:"no-preference"});
    await p.goto(origin+"/assets/continuity.css");
    const result=await p.evaluate(async origin=>{
      const {play}=await import(origin+"/assets/navigate.js");
      document.body.innerHTML="<b>one</b>";
      const el=document.querySelector("b"),queue=[],seen=[],parts={before:()=>({symbol:el}),after:()=>({symbol:el})};
      Object.defineProperty(document,"startViewTransition",{configurable:true,value:draw=>{
        let reject,resolve;const finished=new Promise((ok,no)=>{resolve=ok;reject=no;});
        queue.push({draw,reject,resolve});return {finished,skipTransition(){}};
      }});
      play("push",()=>seen.push("old draw"),parts);
      play("push",()=>seen.push("new draw"),parts);
      queue[0].draw();queue[0].reject(Error("superseded"));await Promise.resolve();
      const kept=[document.documentElement.dataset.nav,el.style.viewTransitionName];
      queue[1].draw();queue[1].reject(Error("interrupted"));await Promise.resolve();
      return [seen,kept,document.documentElement.dataset.nav||"",el.style.viewTransitionName];
    },origin);
    assert.deepEqual(result,[["new draw"],["push","record-symbol"],"",""]);
  }finally{await b.close();await s.close();}
});
