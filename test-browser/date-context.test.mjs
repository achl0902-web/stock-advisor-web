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
    const context=await browser.newContext({viewport:{width,height:width===320?700:844},isMobile:width<800,hasTouch:width<800,timezoneId:"America/Los_Angeles",reducedMotion:"reduce"});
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

test("가족 모드에는 달력·차트 기록·거래내역 요청이 없다",{timeout:60000},()=>stage(390,async({p,origin,mock})=>{
  await p.goto(origin+"/log.html?view=family#/assets");
  await p.locator(".asset-header .total").waitFor();
  assert.equal(await p.locator("[data-chart-records],[data-date-calendar]").count(),0);
  await p.evaluate(()=>{location.hash="#/today"});
  await p.waitForURL(/#\/assets$/);
  assert.equal(mock.seen.some(x=>/git\/trees\/(?:main-head|HEAD)|trade_history|reports\/events/.test(x.path)),false);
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

test("달력의 코드·스타일·거래내역은 오늘에서 펼치기 전까지 요청하지 않는다", {timeout:60000}, ()=>stage(390,async({p,origin,context,mock})=>{
  await context.addInitScript(()=>{window.requestIdleCallback=()=>1;});
  const calendarFiles = [];
  p.on("request", r => { if (/\/assets\/(?:view-)?date-records\.(?:js|css)$/.test(new URL(r.url()).pathname)) calendarFiles.push(r.url()); });
  const books = fixtureFiles({expanded:true,gift:true,fullRoutes:true,f3Records:true,f3Orders:true,long:true}).raw;
  const privateBlob = "git/blobs/main-"+Object.keys({...books,...extraRaw}).indexOf("config/trade_history/main.json");
  const hasBooks=()=>mock.seen.some(x=>x.path===privateBlob);
  await p.goto(origin+"/log.html#/assets");
  await p.locator(".asset-header .total").waitFor();
  assert.equal(await p.locator("[data-chart-records],[data-date-calendar]").count(),0);
  assert.deepEqual(calendarFiles,[]);
  assert.equal(mock.seen.some(x=>/^git\/trees\/(?:main-head|HEAD)|trade_history|reports\/events/.test(x.path)),false);
  await clickTab(p,"today");
  const panel=p.locator("[data-date-calendar]");
  await panel.waitFor();
  assert.deepEqual(calendarFiles,[]);
  assert.equal(hasBooks(),false);
  await panel.locator("summary").click();
  await row(p,crossDay,"[data-date-calendar]").waitFor();
  assert.equal(hasBooks(),true);
  assert.equal(new Set(calendarFiles.map(url=>new URL(url).pathname)).size,3);
}));

const clockRaw = structuredClone(extraRaw);
clockRaw["reports/events.json"].items.push({
  date,title:"합성 고용 발표",kind:"jobs",time:"04:30",status:"scheduled",url:"https://www.bls.gov/schedule/news_release/bls.ics",
});
test("발표의 KST 날짜를 유지하면서 검증된 현지 시각만 펼친다 (320px)",{timeout:60000},()=>stage(320,async({p,origin})=>{
  await p.goto(origin+"/log.html#/today");
  const events = p.locator("[data-today-events]");
  const row = events.locator(".today-order").filter({hasText:"합성 고용 발표"});
  const disclosure = row.locator(".event-clock"), trigger = disclosure.locator("summary");
  const local = disclosure.locator(".event-clock-local");
  await trigger.waitFor();
  assert.match(await trigger.innerText(),/2026-12-02 04:30 KST/);
  assert.equal(await local.isVisible(),false);
  assert.ok(await trigger.evaluate(el=>el.getBoundingClientRect().height>=44));
  await trigger.tap();
  assert.equal(await local.isVisible(),true);
  assert.match(await local.innerText(),/2026-12-01 14:30 GMT-5 · America\/New_York/);
  assert.equal(await local.evaluate(el=>getComputedStyle(el).animationName),"none");
  assert.equal(await row.getByRole("link",{name:"원문"}).getAttribute("href"),"https://www.bls.gov/schedule/news_release/bls.ics");
  assert.equal(await events.locator(".today-order").filter({hasText:"잠정 실적"}).locator(".event-clock").count(),0);
  const panel=p.locator("[data-date-calendar]");
  await panel.locator(":scope > summary").tap();
  const dayClock=panel.locator("[data-day-body] .day-row").filter({hasText:"합성 고용 발표"}).locator(".event-clock");
  await dayClock.locator("summary").press("Enter");
  assert.match(await dayClock.locator(".event-clock-local").innerText(),/2026-12-01 14:30/);
  assert.match(await panel.locator("[data-day-label]").innerText(),/2026년 12월 2일/);
  assert.equal(await dayClock.locator("summary").evaluate(el=>document.activeElement===el),true);
  await dayClock.locator("summary").press("Space");
  assert.equal(await dayClock.locator(".event-clock-local").isVisible(),false);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
},{extraRaw:clockRaw}));
