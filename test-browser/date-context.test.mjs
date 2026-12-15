import assert from "node:assert/strict";
import test from "node:test";
import {serveDemo, launchBrowser} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {fixtureFiles} from "../test/fixtures/f-design.mjs";
const time = "2026-12-01T15:30:00Z";
const date = "2026-12-02", before = "2026-12-01";
const existing = fixtureFiles({fullRoutes:true,f3Records:true}).raw;
const copy = (id, key, name, acct, at, decision) => {
  const prefix = "runs/"+id+"/", base = "runs/20261202-1200-SYN-A/";
  return Object.fromEntries(Object.keys(existing).filter(k=>k.startsWith(base)).map(k=>{
    const file=k.slice(base.length), doc=structuredClone(existing[k]);
    if (file==="brief.json") Object.assign(doc.meta,{symbol:key,name,collected_at:at});
    if (file==="account.json") doc.id=acct;
    if (file==="final_decision.json") doc.decision=decision;
    return [prefix+file,doc];
  }));
};
const crossDay = "20261201-2359-SYN-SHIFTED", older = "20261108-1700-SYN-PAST", dc = "20261202-0801-SYN-DC";
const extraRaw = {
  ...copy(crossDay,"SYN-SHIFTED", "자정 지난 판단","main","2026-12-01T15:05:00Z","buy"),
  ...copy(older,"SYN-PAST","불러오지 않은 옛 판단","main","2026-11-08T17:00:00+09:00","sell"),
  ...copy(dc,"SYN-DC","연금 판단","pension","2026-12-02T08:01:00+09:00","hold"),
  "reports/events.json": {from:"2026-11-01", to:"2026-12-31", errors:["partial"], items:[
    {date:before,end_date:"2026-12-03",title:"사흘 행사",status:"scheduled",date_zone:"ET"},
    {date,title:"아침 지표",time:"07:30",status:"scheduled",source:"https://example.com/market"},
    {date,title:"잠정 실적",status:"tentative",date_zone:"ET",url:"javascript:invalid"},
    {date,title:"오후 전망 조사",time:"20:30",status:"scheduled",stale:true},
    {date:"2026-12-10",title:"공식 금리 일정",time:"04:00",status:"scheduled"},
  ]},
  "config/trade_history/main.json": {through:date,days:[{d:date,cash_krw:929292}],trades:[
    {d:date,sym:"SYN-A",qty:3.25,amt:330,cur:"USD",side:"buy"},
    {d:date,sym:"SYN-C",qty:1,amt:400,cur:"KRW",side:"sell"},
    {d:date,sym:"SYN-UNFILLED",qty:99,side:"pending"},
  ]},
  "config/trade_history/pension.json": {through:date,trades:[{d:date,sym:"SYN-B",qty:17,amt:25000,side:"buy",cur:"KRW"}]},
};
async function stage(width, run, opts = {}) {
  const server=await serveDemo(), origin=new URL(server.url).origin,browser=await launchBrowser();
  try {
    const context=await browser.newContext({viewport:{width,height:width===320?700:844},isMobile:width<800,hasTouch:width<800,timeZone:"America/Los_Angeles",reducedMotion:"reduce"});
    const mock=await mockProduction(context,origin,{expanded:true,gift:true,fullRoutes:true,f3Records:true,f3Orders:true,long:true,fixedTime:time,extraRaw,...opts});
    const p=await context.newPage(), errors=[];
    p.setDefaultTimeout(9000);p.on("pageerror",x=>errors.push(x.message));await p.clock.setFixedTime(new Date(time));
    await run({p,mock,origin,context});assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close();}
}
const clickTab=(p,k)=>p.locator(`#tabbar [data-tab="${k}"]`).click();
const row=(p,id,section)=>p.locator(`${section} a[href="#/run/${id}"]`);
for(const width of [320,1280])test(`달력: KST 날짜 · 모든 발표 · 잠정 · 예상 · 과거 판단 · 장부를 구분 (${width}px)`,{timeout:60000},()=>stage(width,async({p,origin})=>{
  await p.goto(origin+"/log.html#/today");
  const panel=p.locator("[data-date-calendar]"), body=panel.locator("[data-day-body]");
  await panel.locator("summary").click();
  await row(p,crossDay,"[data-date-calendar]").waitFor();
  assert.match(await panel.locator("[data-day-label]").innerText(),/2026년 12월 2일/);
  assert.match(await body.innerText(),/사흘 행사[\s\S]*미국 날짜[\s\S]*아침 지표[\s\S]*07:30 KST[\s\S]*이전 수집본[\s\S]*오후 전망 조사[\s\S]*잠정 일정[\s\S]*잠정 실적/);
  assert.match(await body.innerText(),/판단 · 체결 아님[\s\S]*연금 판단[\s\S]*자정 지난 판단[\s\S]*거래내역 · 기록일\(일부 결제일\)[\s\S]*수량 3\.25/);
  assert.equal(await body.getByText("SYN-UNFILLED",{exact:true}).count(),0);
  assert.equal(await body.getByRole("link",{name:"원문",exact:true}).getAttribute("href"),"https://example.com/market");
  assert.equal(await body.locator('a[href^="javascript:"]').count(),0);
  assert.equal(await p.evaluate(()=>Object.values(localStorage).some(x=>x.includes("929292"))),false,"새 날짜 화면은 증권사 원본을 저장하지 않는다");
  assert.ok(await panel.locator(`[data-date-day="${date}"]`).evaluate(b=>b.getBoundingClientRect().width>=43.5));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
  await row(p,crossDay,"[data-date-calendar]").click();
  await p.locator(".run .hero h1").waitFor();
  assert.equal((await p.locator(".back").innerText()).trim(),"오늘");
  await p.locator(".back").click();
  await row(p,crossDay,"[data-date-calendar]").waitFor();
  assert.equal(await row(p,crossDay,"[data-date-calendar]").evaluate(el=>document.activeElement===el),true);
  await panel.locator('[data-date-day="2026-12-10"]').click();
  await body.getByText("QLD 전략 복귀 예상",{exact:true}).waitFor();
  assert.match(await body.innerText(),/확인된 일정[\s\S]*공식 금리 일정[\s\S]*예측 · 일정·주문 아님/);
  await panel.locator('[data-date-month="-1"]').click();
  await panel.locator('[data-date-day="2026-11-08"]').click();
  await row(p,older,"[data-date-calendar]").waitFor();
  await panel.locator('[data-date-day="2026-11-08"]').press("ArrowRight");
  assert.equal(await panel.locator('[data-date-day="2026-11-09"]').getAttribute("aria-pressed"),"true");
  assert.equal(await panel.locator('[data-date-day="2026-11-09"]').evaluate(el=>document.activeElement===el),true);
}));

for(const width of [390,1280])test(`자산: 선택 계좌·기간·달러·증여·읽은 날짜·스크롤·행 초점이 원문 왕복에서 유지 (${width}px)`,{timeout:60000},()=>stage(width,async({p,origin,context,mock})=>{
  await context.addInitScript(()=>{document.addEventListener("visibilitychange",()=>{});window.requestIdleCallback=()=>1;});
  await p.goto(origin+"/log.html#/assets");
  const panel=p.locator("[data-chart-records]"), body=panel.locator("[data-day-body]");
  await panel.waitFor();
  assert.equal(mock.seen.some(x => x.path==="git/trees/main-head"),false,"기본 자산 화면에 날짜 기능 비용을 얹지 않는다");
  await p.locator("[data-dock-more]").click();await p.locator("[data-compare-key=bio]").click();
  await p.locator("[data-unit=USD]").click();
  await p.locator(".gift-settings > summary").click();
  await p.locator("[data-gift-mode=without]").click();
  await p.locator("[data-dock-more]").click();
  await p.locator(".asset-workspace .line").press("End");
  await panel.locator("summary").click();
  await row(p,crossDay,"[data-chart-records]").waitFor();
  assert.match(await body.innerText(),/Synthetic A[\s\S]*수량 3\.25[\s\S]*매도 기록/);
  assert.doesNotMatch(await body.innerText(),/연금 판단|17주|SYN-UNFILLED/);
  const status=()=>p.evaluate(()=>({date:document.querySelector("[data-chart-date]").textContent,
    period:document.querySelector(".asset-period-label").textContent.trim(),
    key:[...document.querySelectorAll('[data-compare-key][aria-pressed="true"]')].map(x=>x.dataset.compareKey),
    usd:document.querySelector("[data-unit=USD]").getAttribute("aria-pressed"),
    gift:document.querySelector("[data-gift-mode=without]").getAttribute("aria-pressed"),
    dateFrom:document.querySelector("[data-date=from]").value,dateTo:document.querySelector("[data-date=to]").value,
    y:scrollY}));
  const item=row(p,crossDay,"[data-chart-records]");
  await item.evaluate(el=>{el.scrollIntoView({block:"center"});el.focus({preventScroll:true})});await p.waitForTimeout(80);
  const a=await status();assert.equal(a.date,date);
  await item.press("Enter"); await p.locator(".run .hero h1").waitFor();
  assert.equal((await p.locator(".back").innerText()).trim(),"자산");
  await p.locator(".back").click();await item.waitFor();await p.waitForTimeout(80);
  assert.deepEqual(await status(),a);
  assert.ok(await item.evaluate(el=>document.activeElement===el));
  // WebKit reattaches the chart beneath the last pointer location. Passive movement is not a selection.
  const chart = p.locator(".asset-workspace .line");
  await chart.evaluate(el=>{const r=el.getBoundingClientRect();el.dispatchEvent(new PointerEvent("pointermove",{pointerType:"mouse",buttons:0,clientX:r.left+10}));});
  assert.deepEqual(await status(),a);
  await chart.press("ArrowLeft");
  await panel.locator("[data-chart-date]",{hasText:before}).waitFor();
  await body.getByText("2026년 12월 1일",{exact:true}).waitFor();
  assert.equal(await item.count(),0);
  assert.equal(await p.locator("[data-chart-records]").count(),1);
}));

test("가족 모드에는 달력·차트 기록·거래내역 요청이 없다",{timeout:60000},()=>stage(390,async({p,origin,mock})=>{
  await p.goto(origin+"/log.html?view=family#/assets");
  await p.locator(".asset-header .total").waitFor();
  assert.equal(await p.locator("[data-chart-records],[data-date-calendar]").count(),0);
  await p.evaluate(()=>{location.hash="#/today"});
  await p.waitForURL(/#\/assets$/);
  assert.equal(mock.seen.some(x=>/git\/trees\/main-head|trade_history|reports\/events/.test(x.path)),false);
},{share:true}));

test("거래내역 응답이 늦어도 접고 다시 열거나 다른 탭에서 돌아오면 선택한 날짜가 계속 표시된다",{timeout:60000},()=>stage(390,async({p,origin,context})=>{
  const opts={expanded:true,gift:true,fullRoutes:true,f3Records:true,f3Orders:true,long:true};
  const key=Object.keys({...fixtureFiles(opts).raw,...extraRaw}).indexOf("config/trade_history/main.json");
  let unblock;
  const pending = new Promise(ok=>{unblock=ok;});
  await context.route(`**/git/blobs/main-${key}`, async r=>{await pending; return r.fallback();});
  await p.goto(origin+"/log.html#/today");
  const panel=p.locator("[data-date-calendar]"), toggle=panel.locator("summary"), body=panel.locator("[data-day-body]");
  await toggle.click();
  await panel.locator('[data-date-day="2026-12-01"]').click();
  await toggle.click();await toggle.click();
  await panel.locator('[data-date-day="2026-12-01"]').waitFor();
  await clickTab(p,"assets");
  unblock();
  await clickTab(p,"today");
  assert.equal(await panel.locator('[data-date-day="2026-12-01"]').getAttribute("aria-pressed"),"true");
  await body.getByText("사흘 행사",{exact:true}).waitFor();
  await body.getByText("판단 · 체결 아님",{exact:true}).waitFor();
  assert.equal(await body.getByText("자정 지난 판단",{exact:true}).count(),0);
}));

test("작고 짧은 화면에서 방향키로 이동한 날짜를 하단 탭 뒤에 숨기지 않는다",{timeout:60000},()=>stage(320,async({p,origin})=>{
  await p.setViewportSize({width:320,height:480});
  await p.goto(origin+"/log.html#/today");
  await p.locator("[data-date-calendar] summary").click();
  await p.locator("[data-date-calendar] [data-day-body] .day-row").first().waitFor();
  await p.locator('[data-date-day="2026-12-02"]').focus();
  await p.keyboard.press("ArrowDown");await p.keyboard.press("ArrowDown");
  await p.keyboard.press("ArrowDown");await p.keyboard.press("ArrowDown");
  const focused=p.locator('[data-date-day="2026-12-30"]');
  assert.equal(await focused.evaluate(el=>el===document.activeElement),true);
  assert.equal(await focused.evaluate(el=>{
    const r=el.getBoundingClientRect();return r.bottom < document.querySelector("#tabbar").getBoundingClientRect().top &&
      el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  }),true);
}));
