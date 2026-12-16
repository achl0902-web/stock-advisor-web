import test from "node:test";
import assert from "node:assert/strict";
import { confirmsQuotes } from "../assets/freshness.js";
import { pickBoard, levelsModel, adoptMarketSnapshot, valueAccount } from "../assets/store.js";
import { dailyPnl } from "../assets/today-pnl.js";
import { quoteTargets, validatedQuotes, overlayQuotes } from "../src/fast-quotes.js";
import { historyIsPrevious } from "../src/board-refresh-policy.js";
import { fixtureFiles } from "./fixtures/f-design.mjs";
import { now, iso, response, setup, published, afterTotal, beforeTotal, symbols } from "./fixtures/quote-review.mjs";

const id = "a".repeat(32);
const raw = () => setup(fixtureFiles({expanded:true}));
const check = (data=response(id), snapshot=raw(), at=now) => validatedQuotes(data,id,snapshot,now,at);
test("필수 자산·환율 검증 및 정규장·종가·기존 이력 분리",()=>{
  const f = fixtureFiles({expanded:true}), snap = setup(f);
  snap.watch[2].extended = {close_date:"2026-12-14",session:"overnight",last:999};
  snap.stale_quotes = [{sym:"000001.KS"},{sym:"^IXIC"}];
  snap.errors = ["000001.KS","^IXIC"];
  const original = structuredClone(snap);
  const fresh = overlayQuotes(snap,check(response(id),snap),now);
  assert.deepEqual([...quoteTargets(snap).keys()].sort(),symbols);
  assert.equal(fresh.watch[2].extended,null);
  assert.deepEqual(fresh.watch.map(w=>[w.last,w.in_progress]),[[171,true],[210,true],[12,false]]);
  assert.deepEqual(fresh.macro.map(x=>x.last),[1321]);
  assert.deepEqual(fresh.errors,["^IXIC"]);
  assert.deepEqual(fresh.stale_quotes,[{sym:"^IXIC"}]);
  assert.equal(historyIsPrevious(fresh),false,"이력 원본과 차트 수집분을 대조하고 선반영 시각과 혼동하지 않음");
  assert.deepEqual(snap,original);
});
test("미응답·시각 역행·세션 오류·기한 초과·환율 누락은 전부 폐기",()=>{
  const bad=[
    d=>d.schema=2,d=>d.quality="degraded",d=>d.request_id="b".repeat(32),d=>d.errors={X:"expired"},
    d=>delete d.quotes["KRW=X"],d=>d.quotes["KRW=X"].last=0,d=>d.quotes["KRW=X"].date="2026-12-17",
    d=>d.quotes["KRW=X"].in_progress=false,d=>d.quotes.X=d.quotes.TST,d=>d.quotes.TST.prev=null,
    d=>d.quotes.TST.market="KR",d=>d.quotes.TST.currency="KRW",d=>d.quotes.TST.source="fixture",
    d=>d.quotes.TST.chg_pct=-20,d=>d.quotes.TST.date="2026-02-31",d=>d.quotes.TST.expected="2026-12-16",
    d=>d.quotes.TST.market_asof="2026-12-15T20:59:59Z",d=>d.quotes.TST.received_at=iso(now+1),
    d=>d.quotes.TST.valid_until=iso(now),d=>d.quotes["000001.KS"].in_progress=false,
    d=>d.quotes["000001.KS"].market_asof=iso(now-59000),d=>d.quotes["000001.KS"].market_asof=iso(now+1),
    d=>d.quotes["000001.KS"].session_open=iso(now+1),d=>d.started_at=iso(now-60000),
    d=>d.fetched_at=iso(now+4000),d=>d.quotes["KRW=X"].valid_until=iso(now+61000)
  ];
  for(const mutate of bad){const d=response(id);mutate(d);assert.throws(()=>check(d),String(mutate));}
  assert.throws(()=>check(response(id),raw(),now+9100));
  const stale=raw(); stale.watch[0].market_asof=iso(now-1000);
  assert.throws(()=>check(response(id),stale));
  const repeated=raw(); repeated.watch[0].market_asof=iso(now-2000);
  assert.throws(()=>check(response(id),repeated));
  for (const mut of [s=>s.watch[0].yf="SYN-A",s=>s.watch.push(s.watch[0]),s=>s.macro=[],s=>s.macro.push(s.macro[0])]) {
    const s=raw();mut(s);assert.throws(()=>quoteTargets(s));
  }
});
test("새 시세와 동시 도착한 전체 게시·옛 시각·같은 가격 역행 차단",t=>{
  t.mock.timers.enable({apis:["Date"],now:now+5000});
  const s=raw(), live=overlayQuotes(s,check(),now), full=structuredClone(s);
  published(full);
  Object.assign(full.watch[1],{prev:210,chg_pct:0});
  assert.equal(confirmsQuotes(live,full),false);
  for (const row of [...full.watch,...full.macro]) {
    const prior=[...live.watch,...live.macro].find(x=>(x.yf||x.sym)===(row.yf||row.sym));
    row.market_asof=prior.market_asof;
    row.in_progress=prior.in_progress;
  }
  assert.equal(confirmsQuotes(live,full),true);
  for (const change of [
    row=>row.market_asof=iso(now+90000),row=>row.date="2026-12-24",
    row=>row.code="CHANGED",row=>row.market="US",row=>row.prev=130,row=>row.chg_pct=0
  ]){
    const changed=structuredClone(full);change(changed.watch[0]);
    assert.equal(confirmsQuotes(live,changed),false);
  }
  full.watch[0].market_asof=iso(now-3000);
  assert.equal(confirmsQuotes(live,full),false);
  full.watch[0].market_asof=iso(now-2000);
  full.watch[0].last=120;
  assert.equal(confirmsQuotes(live,full),false);
  full.watch[0].market_asof=iso(now+2000);
  assert.equal(confirmsQuotes(live,full),true);
  full.errors=["000001.KS"];
  assert.equal(confirmsQuotes(live,full),false);
});
test("기존 평가·당일손익을 재사용하며 원본 불변, 가장 이른 만료 후 환율·시세 동시 보류",t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const f=fixtureFiles({expanded:true}), snap=setup(f), accounts=f.raw["config/accounts.json"];
  const worth=f.board["networth--history.json"];
  const model={...levelsModel({accounts,board:pickBoard(snap)}),runs:[],worth,openOrders:[{id:"sample"}]};
  const kept=structuredClone([accounts,worth,model.openOrders]);
  const batch=check(), fresh=overlayQuotes(snap,batch,now);
  const pnl=()=>dailyPnl(model,["main","bio"],[accounts.main,accounts.bio].map(a=>
    ({a,...valueAccount(a,model.quotes,model.fx,null,{requireVerified:true})})),"2026-12-16");
  assert.equal(adoptMarketSnapshot(model,fresh),true);
  assert.equal(pnl().end,afterTotal);
  assert.equal(pnl().pnl,afterTotal-beforeTotal);
  assert.equal(adoptMarketSnapshot(model,snap),false);
  t.mock.timers.tick(58001);
  const expired=overlayQuotes(snap,batch,Date.now());
  assert.equal(adoptMarketSnapshot(model,expired),true);
  assert.equal(model.fx,null);
  assert.equal(pnl(),null);
  assert.equal(adoptMarketSnapshot(model,fresh),false);
  assert.deepEqual([accounts,worth,model.openOrders],kept);
});

test("전체판 동시 갱신 시 매핑·가격일·기한 대조, 만료 뒤에는 일봉 재조회로만 표시",async t=>{
  const {compatible}=await import("../src/fast-quotes.js");
  const {handoff}=await import("../assets/freshness.js");
  const s=raw(), batch=check(), live=overlayQuotes(s,batch,now);
  assert.equal(compatible(s,batch),true);
  for (const fn of [
    x=>x.watch[0].code="CHANGED", x=>x.watch[0].date="2026-12-17",
    x=>x.watch.pop(), x=>x.watch[0].market_asof=iso(now+5000),
    x=>x.required_quotes.TST="2026-12-16"
  ]){
    const changed=structuredClone(s);fn(changed);
    assert.equal(compatible(changed,batch),false);
  }
  const full=structuredClone(s);
  published(full);
  assert.equal(handoff(live,full,now+5000),null);
  assert.equal(handoff(live,full,now+61000).dailyOnly,true);
  full.watch[0].market_asof=iso(now-10000);
  assert.equal(handoff(live,full,now+61000),null);
});

test("시세 요청에 인증·계좌 정보가 없고 redirect·cache를 거부",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const {fetchQuotes}=await import("../src/fast-quotes.js");
  let cache="private, no-store";
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.equal(url,"/api/quotes/v1");
    assert.deepEqual([opts.mode,opts.credentials,opts.redirect,opts.referrerPolicy,opts.cache],
      ["same-origin","same-origin","error","no-referrer","no-store"]);
    assert.deepEqual(Object.keys(opts.headers).sort(),["Accept","Content-Type"]);
    const data=JSON.parse(opts.body);
    assert.deepEqual(Object.keys(data).sort(),["request_id","symbols"]);
    assert.deepEqual(data.symbols,symbols);
    return new Response(JSON.stringify(response(data.request_id)),{headers:{"content-type":"application/json","cache-control":cache}});
  });
  assert.equal((await fetchQuotes(raw(),new AbortController().signal)).quotes.size,4);
  cache="public, max-age=20";
  await assert.rejects(fetchQuotes(raw(),new AbortController().signal));
});
