// 09_INDEPENDENT_USER_JOURNEYS.md: exact J01–J20 and R21–R30 IDs.
// Tests run against production pages with synthetic network data. Assertions are
// deliberately narrow; a passing automated assertion is not a human UX test.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {launchBrowser,serveDemo,root} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {attachJourneyMetrics} from "./helpers/journey-metrics.mjs";
import {dates} from "../test/fixtures/f-design.mjs";

const selected = (p,k)=>p.locator('[data-compare-key="'+k+'"]');
const total = p=>p.locator(".account [data-total] [data-krw]");
const amount = async p=>Number(await total(p).getAttribute("data-krw"));
const perf = p=>p.locator(".account .perf");
const checkRate = async(p,value)=>assert.match(await perf(p).innerText(),new RegExp(value.replace(".","[.,]")+"\\s*%"));
const openAsset = async(p,origin)=>{
  await p.goto(origin+"/log.html#/assets");
  await p.locator(".period-dock .slider").waitFor();
};
// 계좌·날짜·상세 설정은 도크 설정(⚙) 안에 있다. 숨겨져 있으면 먼저 연다.
const openSettings = async p=>{
  if(await p.locator(".period-dock-settings").isHidden()){
    await p.locator("[data-dock-more]").click();
    await p.locator(".period-dock-settings").waitFor({state:"visible"});
  }
};
// 설정 패널이 열린 채로는 하단 도크가 본문을 덮으므로, 본문 조작 전에는 닫는다.
const closeSettings = async p=>{
  if(!(await p.locator(".period-dock-settings").isHidden())){
    await p.locator("[data-dock-more]").click();
    await p.locator(".period-dock-settings").waitFor({state:"hidden"});
  }
};
const setAccount = async(p,key,on)=>{
  await openSettings(p);
  const button=selected(p,key);
  if((await button.getAttribute("aria-pressed"))!==String(on)) await button.click();
  assert.equal(await button.getAttribute("aria-pressed"),String(on));
};
const single = async(p,k)=>{
  await setAccount(p,k,true);
  for(const other of ["main","bio","pension"]) if(other!==k && await selected(p,other).count()) await setAccount(p,other,false);
};
const scrollBottom = async p=>{await p.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));};
const dockReady = async p=>{await scrollBottom(p);await p.locator(".period-dock .slider").waitFor({state:"visible"});};
const noOverflow = async p=>assert.equal(await p.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth)),0);
const shareNotice = p=>p.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false});
const actual = p=>p.locator("[data-gift-mode=actual]");
const virtual = p=>p.locator("[data-gift-mode=without]");
const dateField = (p,end)=>p.locator('[data-date="'+end+'"]');
const fromThumb = p=>p.locator('.slider input[data-end=from]');
const toThumb = p=>p.locator('.slider input[data-end=to]');
const market = async(p,origin)=>{
  await p.goto(origin+"/index.html#market");
  await p.locator(".stage").waitFor();
};
const cases=[
  {id:"J01",title:"투자 총액과 누적 수익률",run:async({p,o})=>{
    await openAsset(p,o); await setAccount(p,"pension",true);
    assert.equal(await amount(p),390); await checkRate(p,"11.43");
  }},
  {id:"J02",title:"운용계좌만 평가액",run:async({p,o})=>{
    await p.goto(o+"/log.html#/today");await p.locator(".today-total").waitFor();
    assert.match(await p.locator(".today-total").innerText(),/180원/);
    await p.locator('.today-wealth a[href="#/assets"]').click();
    await p.locator(".period-dock .slider").waitFor();
    assert.equal(await amount(p),180);
    assert.equal(await selected(p,"pension").getAttribute("aria-pressed"),"false");
  }},
  {id:"J03",title:"선택 기간과 당일 구분",limit:"PARTIAL: 당일 독립 수익 지표는 미제공; 날짜별 기준 검증",run:async({p,o})=>{
    await openAsset(p,o);await openSettings(p);await p.locator(".range-fine > summary").click();
    await dateField(p,"from").fill(dates[1]);await dateField(p,"from").dispatchEvent("change");
    assert.match(await p.locator(".perf-baseline").innerText(),/전일 종가/);
    assert.match(await p.locator(".perf-facts").innerText(),/기초 평가금액/);
    assert.match(await fromThumb(p).getAttribute("aria-valuetext"),/2일/);
  }},
  {id:"J04",title:"특정 종목 비중",run:async({p,o})=>{
    await openAsset(p,o);assert.equal(await p.locator(".donut").count(),1);
    assert.match(await p.locator(".donut").getAttribute("aria-label"),/Synthetic A 67%/);
    assert.match(await p.locator(".donut").getAttribute("aria-label"),/Synthetic C 33%/);
  }},
  {id:"J05",title:"다음 주문 또는 관심가",run:async({p,o})=>{
    await p.goto(o+"/log.html#/today");
    const a=p.locator('.today-actions a[href="#/market/levels/SYN-A"]');
    await a.waitFor();const t=await a.innerText();assert.match(t,/Synthetic A/);assert.match(t,/8\.3% 위/);assert.doesNotMatch(t,/합성 관심가/);
    await p.locator(".today-order-action").waitFor();
    // 보던 화면 위에서 같은 종목의 관심가가 열리고, 원래 주소는 링크에 남아 직접 열 수 있다.
    await a.click();const peek=p.locator(".sheet");await peek.waitFor();
    assert.match(await peek.innerText(),/Synthetic A[\s\S]*SYN-A[\s\S]*합성 관심가/);assert.match(p.url(),/#\/today$/);
    await p.goto(o+"/log.html#/market/levels/SYN-A");
    await p.getByText("전체 관심가 보기",{exact:false}).waitFor();
  }},
  {id:"J06",title:"QLD 복귀 전망 기준일",run:async({p,o})=>{
    await p.goto(o+"/log.html#/today"); // 참고용 QLD 전략은 오늘 탭 요약, 자세한 전망은 백테스터
    await p.locator(".today-qld").waitFor();
    const t=await p.locator(".today-qld").innerText();
    assert.match(t,/복귀일/);assert.doesNotMatch(t,/예상 매매일/);
    assert.match(await p.locator(".today-qld a.more").getAttribute("href"),/back-testing\/qld/);
  }},
  {id:"J07",title:"주계좌/DC 동일 기간 수익률 비교",run:async({p,o,target})=>{
    await openAsset(p,o);const date=await fromThumb(p).getAttribute("aria-valuetext");
    await single(p,"main");await checkRate(p,"20.00");
    await single(p,"pension");await checkRate(p,"5.00");
    assert.equal(await fromThumb(p).getAttribute("aria-valuetext"),date);
    const disclosure=p.locator("[data-asset-compare]");
    if(target==="before")return "PARTIAL: 원본 순차 비교; 동시 비교 미제공";
    await disclosure.locator("summary").click();
    const table=disclosure.locator("table");await table.waitFor();
    assert.match(await table.locator("tr").filter({hasText:"주 계좌"}).innerText(),/20[.,]00%/);
    assert.match(await table.locator("tr").filter({hasText:"퇴직연금"}).innerText(),/5[.,]00%/);
    assert.equal(await selected(p,"pension").getAttribute("aria-pressed"),"true");
    assert.equal(await selected(p,"main").getAttribute("aria-pressed"),"false");
  }},
  {id:"J08",title:"주·바이오·DC 연속 비교",run:async({p,o})=>{
    await openAsset(p,o);
    for(const [k,v] of [["main",120],["bio",60],["pension",210]]){
      await single(p,k);assert.equal(await amount(p),v);
    }
  }},
  {id:"J09",title:"DC 위험자산 한도",run:async({p,o})=>{
    await openAsset(p,o);await single(p,"pension");
    assert.match(await p.locator(".gauge").innerText(),/100(?:[.,]0)?%\s*\/ 한도 70%/);
    assert.match(await p.locator(".gauge").innerText(),/30(?:[.,]0)?%p 넘었습니다/);
  }},
  {id:"J10",title:"증여 제외 가상 투자성과",options:{gift:true},run:async({p,o,target})=>{
    await openAsset(p,o);await single(p,"main");await checkRate(p,"50.00");
    await openSettings(p);await p.locator(".gift-settings > summary").click();await virtual(p).click();
    await checkRate(p,"20.00");assert.equal(await amount(p),120);
    assert.match(await p.locator(".gift-scenario-label").innerText(),/가상 시나리오/);
    if(target==="before")return "PARTIAL: 원본은 실제 평가액을 가상 색으로 표시";
    const hero=p.locator("[data-virtual-total]");
    assert.ok(await hero.isVisible());
    assert.equal(Number(await hero.getAttribute("data-scenario-end")),240);
    assert.equal(await hero.innerText(),"240원");
    assert.match(await p.locator(".asset-header .asset-basis").first().innerText(),/2026-12-02 평가 · 가상 평가액/);
    assert.match(await p.locator("[data-scenario-actual]").innerText(),/120원/);
    assert.equal(await p.locator(".ln-selected b").innerText(),"240원");
    const holdings=await p.locator("[data-hold]").innerText();
    await p.locator("[data-unit=USD]").click();
    assert.ok(Math.abs(Number(await hero.getAttribute("data-scenario-end"))-240/1300)<1e-10);
    assert.equal(await p.locator(".ln-selected b").innerText(),"$0.18");
    await p.locator("[data-unit=KRW]").click();
    assert.equal(await p.locator("[data-hold]").innerText(),holdings);
    await selected(p,"pension").click();
    assert.equal(Number(await hero.getAttribute("data-scenario-end")),450);
    await selected(p,"pension").click();
    assert.equal(Number(await hero.getAttribute("data-scenario-end")),240);
    await toThumb(p).focus();
    await p.keyboard.press("ArrowLeft");
    await p.waitForFunction(()=>document.querySelector("[data-virtual-total]")?.dataset.scenarioEnd==="200");
    assert.equal(await hero.innerText(),"200원");
    await p.keyboard.press("ArrowRight");
    await p.waitForFunction(()=>document.querySelector("[data-virtual-total]")?.dataset.scenarioEnd==="240");
    await actual(p).click();
    assert.ok(await hero.isHidden());
    assert.equal(await p.locator("[data-total]").innerText(),"120원");
    assert.match(await p.locator(".asset-header .asset-basis").first().innerText(),/실제 평가액/);
  }},
  {id:"J11",title:"원화와 달러 성과",run:async({p,o})=>{
    await openAsset(p,o);await checkRate(p,"20.00");await openSettings(p);await p.locator("[data-unit=USD]").click();
    await checkRate(p,"20.00");assert.match(await perf(p).innerText(),/\$/);
    await p.locator("[data-unit=KRW]").click();assert.match(await perf(p).innerText(),/원/);
  }},
  {id:"J12",title:"정확한 시작·종료 날짜",run:async({p,o})=>{
    await openAsset(p,o);await openSettings(p);await p.locator(".range-fine > summary").click();
    await dateField(p,"to").fill(dates[0]);await dateField(p,"to").dispatchEvent("change");
    assert.equal(await dateField(p,"from").inputValue(),dates[0]);
    assert.equal(await dateField(p,"to").inputValue(),dates[0]);assert.equal(await amount(p),150);
    await dateField(p,"to").fill(dates[1]);await dateField(p,"to").dispatchEvent("change");
    assert.equal(await amount(p),180);
  }},
  {id:"J13",title:"하단 종목 조회 중 기간 조정",height:390,run:async({p,o})=>{
    await openAsset(p,o);await dockReady(p);
    await openSettings(p);await p.locator(".range-fine > summary").click();
    await p.locator('.period-dock [data-select-end=from]').click();
    await fromThumb(p).focus();await p.keyboard.press("ArrowRight");
    assert.match(await fromThumb(p).getAttribute("aria-valuetext"),/2일/);
    assert.equal(await p.locator(".slider").count(),1);
  }},
  {id:"J14",title:"시장 방문 후 자산 상태 복원",run:async({p,o})=>{
    await openAsset(p,o);await setAccount(p,"pension",true);await openSettings(p);await p.locator("[data-unit=USD]").click();
    await fromThumb(p).focus();await p.keyboard.press("ArrowRight");
    const before=await fromThumb(p).getAttribute("aria-valuetext");
    await p.locator('#tabbar a[data-tab=sise]').click();await p.locator(".stage").waitFor();
    await p.locator('#tabbar a[data-tab=assets]').click();await p.locator(".period-dock .slider").waitFor();
    assert.equal(await selected(p,"pension").getAttribute("aria-pressed"),"true");
    assert.equal(await p.locator("[data-unit=USD]").getAttribute("aria-pressed"),"true");
    assert.equal(await fromThumb(p).getAttribute("aria-valuetext"),before);
  }},
  {id:"J15",title:"일부 시세 지연",options:{stale:true},run:async({p,o})=>{
    await openAsset(p,o);
    assert.match(await p.locator(".price-status").innerText(),/시세 날짜 지연/);
    await p.locator(".price-status details > summary").click();
    assert.match(await p.locator(".price-status").innerText(),/SYN-A: 2026-12-01/);
  }},
  {id:"J16",title:"시세 수집 후 자산 검증",limit:"PARTIAL: 실제 Runner 수집 대신 동일 프런트 요청·응답 계약 모의",run:async({p,o,m})=>{
    await market(p,o);
    await p.getByRole("button",{name:"새로 불러오기",exact:true}).click();
    await p.getByRole("button",{name:"새로 불러오기",exact:true}).waitFor({timeout:15000});
    await p.locator("#sync-open").click();await p.getByText(/시세판·평가손익 갱신 완료/).waitFor({timeout:15000});
    assert.deepEqual(m.dispatched,[{ref:"main",inputs:{target:"refresh"}}]);
    assert.ok(m.seen.some(x=>x.method==="POST"&&x.path==="actions/workflows/publish.yml/dispatches"));
    await p.locator('#tabbar a[data-tab=assets]').click();await p.locator(".period-dock .slider").waitFor();
  }},
  {id:"J17",title:"연결 실패 후 재시도",run:async({p,o,m})=>{
    // 요청 목록은 시작만 센다. 권한 오류 화면이 먼저 뜨더라도 함께 시작된 읽기까지 종결한다.
    // WebKit에서 응답 중인 문서를 리로드하면 정상 CORS 응답도 폐기 중 오류로 기록될 수 있다.
    const pending=new Set();
    let activity=0;
    p.on("request",request=>{
      if(!["fetch","xhr"].includes(request.resourceType()))return;
      pending.add(request);activity++;
    });
    const finish=request=>{if(pending.delete(request))activity++;};
    p.on("requestfinished",finish);
    p.on("requestfailed",finish);
    const trees=()=>m.seen.filter(x=>x.method==="GET"&&x.path==="git/trees/main-head").length;
    const quiet=async(n=-1)=>{
      let stable=0;
      for(let i=0;i<200;i++){
        const before=activity;
        await p.waitForTimeout(40);
        stable=trees()>n&&!pending.size&&before===activity?stable+1:0;
        if(stable===2)return;
      }
      assert.fail(`J17: background reads did not settle (trees=${trees()}, expected > ${n}, pending=${pending.size})`);
    };
    let n=trees();
    m.failNext({path:"commits",abort:true});
    await p.goto(o+"/log.html#/assets");await p.locator("#retry").waitFor();
    await quiet();await p.locator("#retry").click();await p.locator(".period-dock .slider").waitFor();assert.equal(await amount(p),180);
    for(const status of [500,401,403,404]){
      await quiet(n);n=trees();
      m.failNext({path:"commits",status});await p.locator("#refresh").click();
      if(status===500){await p.locator("#retry").waitFor();await quiet();await p.locator("#retry").click();}
      else {
        await p.locator("#setup-form").waitFor();
        assert.equal(await p.locator(".account").count(),0);
        // 새로고침이 함께 시작한 모의 시세 요청이 끝나기 전에 문서를 폐기하면
        // WebKit에서 정상 응답까지 네트워크 오류로 보고한다.
        await p.waitForFunction(()=>!window.saShell?.ownerRefresh?.busy);
        await quiet();
        await p.reload();
      }
      await p.locator(".period-dock .slider").waitFor();assert.equal(await amount(p),180);
    }
    await quiet(n);
    m.failNext({path:"commits",delay:250});
    await p.locator("#refresh").click();await p.locator('#tabbar a[data-tab=log]').click();
    await p.locator("#run-results").waitFor();assert.equal(await p.locator(".account").count(),0);
    await quiet();
  }},
  {id:"J18",title:"승인된 공유 데이터 제공",limit:"BLOCKED_PRODUCT: 승인 데이터셋 없음; fail-closed만 검증",run:async({p,o,m})=>{
    await p.goto(o+"/log.html?view=family#/assets");await shareNotice(p).waitFor();
    assert.equal(m.seen.length,0);assert.equal(await p.locator(".account").count(),0);
  }},
  {id:"J19",title:"공유 상태 개인 접근 차단",run:async({p,o,m})=>{
    for(const path of ["/log.html?view=family#/settings","/log.html?view=all#/log","/index.html?view=family#market"]){
      await p.goto(o+path);await shareNotice(p).waitFor();
      assert.equal(await p.locator('input[name=token]').count(),0);
    }
    assert.equal(m.seen.length,0);
  }},
  {id:"J20",title:"키보드 기간 조정 및 성과 조회",limit:"PARTIAL: 키보드·DOM 값 검증; 인지 및 스크린리더 실험 아님",run:async({p,o})=>{
    await openAsset(p,o);await fromThumb(p).focus();await p.keyboard.press("ArrowRight");
    assert.match(await fromThumb(p).getAttribute("aria-valuetext"),/2일/);
    await p.keyboard.press("Tab");assert.notEqual(await p.evaluate(()=>document.activeElement?.tagName),"BODY");
    await perf(p).waitFor();
  }},
  {id:"R21",title:"빠른 계좌 토글 20회",width:375,height:390,limit:"PARTIAL: JS click 반복; 실제 손가락 연속 조작은 미검증",run:async({p,o})=>{
    await openAsset(p,o);const before=await amount(p);
    const b=selected(p,"pension");await b.evaluate(el=>{for(let i=0;i<20;i++)el.click();});
    assert.equal(await b.getAttribute("aria-pressed"),"false");assert.equal(await amount(p),before);
  }},
  {id:"R22",title:"하단 계좌 및 기간 조작",width:320,options:{dense:true},run:async({p,o})=>{
    await openAsset(p,o);await dockReady(p);await openSettings(p);
    await p.locator(".period-dock-settings [data-compare-key=pension]").click();assert.equal(await amount(p),390);
    const geometry=await p.evaluate(()=>{
      const b=document.querySelector("[data-dock-more]"), f=document.querySelector(".period-dock"), s=document.querySelector(".period-dock-settings");
      const bounds=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};};
      return {button:bounds(b),dock:bounds(f),settings:bounds(s),scroll:scrollY,innerHeight,innerWidth,hidden:s.hidden,expanded:b.getAttribute("aria-expanded"),position:getComputedStyle(f).position,visibility:getComputedStyle(f).visibility};
    });
    assert.ok(!geometry.hidden && geometry.expanded==="true" && geometry.button.y>=0 && geometry.button.bottom<=geometry.innerHeight+1,JSON.stringify(geometry));
    await p.locator("[data-dock-more]").click();await fromThumb(p).focus();
    await p.keyboard.press("ArrowRight");assert.match(await fromThumb(p).getAttribute("aria-valuetext"),/2일/);
    assert.equal(await p.locator(".account-filter").count(),1);assert.equal(await p.locator(".slider").count(),1);
  }},
  {id:"R23",title:"USD·가상·기간의 실제 시장 왕복",width:320,height:390,options:{gift:true,long:true},run:async({p,o})=>{
    await openAsset(p,o);await p.locator("[data-dock-period='7']").click();await openSettings(p);await p.locator("[data-unit=USD]").click();
    await p.locator(".gift-settings > summary").click();await virtual(p).click();
    const d=await fromThumb(p).getAttribute("aria-valuetext");
    await p.locator('#tabbar a[data-tab=sise]').click();await p.locator(".stage").waitFor();
    await p.locator('#tabbar a[data-tab=assets]').click();await p.locator(".period-dock .slider").waitFor();
    assert.equal(await virtual(p).getAttribute("aria-pressed"),"true");assert.equal(await p.locator("[data-unit=USD]").getAttribute("aria-pressed"),"true");
    assert.equal(await p.locator("[data-period='7']").getAttribute("aria-pressed"),"true");
    assert.equal(await fromThumb(p).getAttribute("aria-valuetext"),d);
    await p.reload();await p.locator(".period-dock .slider").waitFor();assert.equal(await actual(p).getAttribute("aria-pressed"),"true");
  }},
  {id:"R24",title:"현금 필드 누락",width:768,height:900,options:{missingCash:true},limit:"PARTIAL: 기존 생략=0 계약과 NaN 금지; 원천 누락 의미 구별 필요",run:async({p,o})=>{
    await openAsset(p,o);assert.doesNotMatch(await p.locator("#view").innerText(),/NaN|Infinity|∞/);
    assert.equal(await amount(p),180);
  }},
  {id:"R25",title:"큰 잔고 및 음수 수익",width:375,options:{large:true},run:async({p,o})=>{
    await openAsset(p,o);await single(p,"main");
    assert.equal(await amount(p),120000000000);assert.match(await perf(p).innerText(),/−40[.,]00%/);
    assert.match(await perf(p).innerText(),/80,000,000,000원/);await noOverflow(p);
  }},
  {id:"R26",title:"공유 URL 새로고침과 저장소",width:320,height:390,run:async({p,o,m})=>{
    await p.goto(o+"/log.html?view=family#/assets");await shareNotice(p).waitFor();
    await p.reload();await shareNotice(p).waitFor();assert.equal(m.seen.length,0);
    assert.doesNotMatch(await p.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)])),/PRIVATE_CANARY/);
  }},
  {id:"R27",title:"기간 키 조작 후 화면 회전",width:430,height:640,limit:"PARTIAL: viewport 회전 모의; 실제 기기 회전 아님",run:async({p,o})=>{
    await openAsset(p,o);await fromThumb(p).focus();await p.keyboard.press("ArrowRight");
    const d=await fromThumb(p).getAttribute("aria-valuetext");await p.setViewportSize({width:640,height:430});
    await p.waitForTimeout(100);assert.equal(await fromThumb(p).getAttribute("aria-valuetext"),d);
    assert.equal(await fromThumb(p).evaluate(el=>el===document.activeElement),true);await noOverflow(p);
  }},
  {id:"R28",title:"키보드 및 aria-valuetext",width:768,height:640,limit:"PARTIAL: VoiceOver 발화는 실기기 검증 필요",run:async({p,o})=>{
    await openAsset(p,o);const before=await fromThumb(p).getAttribute("aria-valuetext");
    await fromThumb(p).focus();await p.keyboard.press("ArrowRight");
    assert.notEqual(await fromThumb(p).getAttribute("aria-valuetext"),before);
    assert.equal(await fromThumb(p).getAttribute("aria-label"),"기간 시작일");
  }},
  {id:"R29",title:"수집 완료 후에도 지연 경고 유지",width:768,options:{stale:true},limit:"PARTIAL: 실제 외부 수집 미실행",run:async({p,o,m})=>{
    await market(p,o);assert.match(await p.locator("#sync").innerText(),/시세 1건 지연/);
    const old=await p.locator("#sync").innerText();
    await p.getByRole("button",{name:"새로 불러오기",exact:true}).click();
    await p.getByRole("button",{name:"갱신 중",exact:true}).waitFor({timeout:5000});
    await p.getByRole("button",{name:"새로 불러오기",exact:true}).waitFor({timeout:15000});
    assert.match(await p.locator("#sync").innerText(),/시세 1건 지연/);
    assert.ok(m.seen.some(x=>x.method==="POST"&&x.path==="actions/workflows/publish.yml/dispatches"));
    assert.ok(old.includes("지연"));
  }},
  {id:"R30",title:"증여 실제·가상 범위와 도넛",width:1440,height:390,options:{gift:true},run:async({p,o,target})=>{
    await openAsset(p,o);await single(p,"main");const before=await amount(p);
    await closeSettings(p); // 설정이 열린 채로는 도크가 본문을 덮어 비교 요약을 누를 수 없다
    const disclosure=p.locator("[data-asset-compare]");
    let real;
    if(target!=="before"){
      await disclosure.locator("summary").click();await disclosure.locator("table").waitFor();
      real=await disclosure.locator("tbody").innerText();
      assert.match(real,/50[.,]00%/);
    }
    await openSettings(p);await p.locator(".gift-settings > summary").click();await virtual(p).click();
    assert.equal(await amount(p),before);assert.equal(await p.locator(".donut").count(),1);
    if(target!=="before"){
      assert.ok(await p.locator("[data-virtual-total]").isVisible());
      assert.equal(await p.locator("[data-total]").innerText(),"240원");
    }
    assert.match(await p.locator(".trend").innerText(),/가상 투자수익률/);
    if(target!=="before")assert.equal(await disclosure.locator("tbody").innerText(),real);
    await actual(p).click();assert.equal(await p.locator(".gift-scenario-label").count(),0);
    if(target==="before")return "PARTIAL: 원본 별도 계좌 비교 미제공";
  }}
];

test("F audit: 30 distinct journey IDs, evidence and cost counters", {timeout:600000},async t=>{
  const server=await serveDemo(),o=new URL(server.url).origin;
  const browser=await launchBrowser();
  const engine=process.env.PLAYWRIGHT_BROWSER==="webkit"?"webkit":"chromium";
  const override=Number(process.env.F_JOURNEY_WIDTH)||0;
  const target=process.env.F_TARGET_ROOT?"before":"after";
  const dir=resolve(root,"browser-artifacts","f-baseline",engine,target,"journeys"+(override?"-"+override:""));
  await mkdir(dir,{recursive:true});
  const results=[];
  try{
    for(const journey of cases) await t.test(journey.id+" "+journey.title,{timeout:45000},async()=>{
      const width=override||journey.width||390,height=journey.height||844;
      const context=await browser.newContext({viewport:{width,height},isMobile:width<=430,hasTouch:width<=430,reducedMotion:"reduce"});
      const row={id:journey.id,title:journey.title,width,height,engine,target,cost:null,status:"UNVERIFIED",limit:journey.limit||null,errors:[]};
      results.push(row);
      try{
        const m=await mockProduction(context,o,{expanded:true,fixedTime:"2026-12-07T03:00:00Z",...journey.options});
        const flush=await attachJourneyMetrics(context,row,o);
        const p=await context.newPage();
        await p.clock.setFixedTime(new Date("2026-12-07T03:00:00Z"));
        p.setDefaultTimeout(12000);
        p.on("pageerror",e=>row.errors.push(String(e.message)));
        try{
          const limitation=await journey.run({p,o,m,target});
          Object.assign(row,await flush(p));
          assert.deepEqual(row.errors,[]);
          row.limit=limitation||row.limit;
          row.status=row.limit?row.limit.split(":")[0]:"PASS";
        }catch(e){row.status="FAIL";row.error=String(e.message);throw e;}
        finally{
          await p.screenshot({path:resolve(dir,journey.id+".png"),timeout:5000}).catch(()=>{});
          row.privateApiRequests=m.seen.length;
        }
      }finally{await context.close();}
    });
  }finally{
    await writeFile(resolve(dir,"results.json"),JSON.stringify(results,null,2));
    await browser.close();await server.close();
  }
});
