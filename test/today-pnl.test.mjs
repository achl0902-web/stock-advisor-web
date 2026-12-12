import test from "node:test";
import assert from "node:assert/strict";
import {dailyPnl,dailyPnlLabel} from "../assets/today-pnl.js";
import {pickBoard,levelsModel} from "../assets/store.js";

function fixture() {
  const accounts={main:{holdings:[{symbol:"US",qty:1,currency:"USD"}],cash_krw:0,cash_usd:0},
    bio:{holdings:[{symbol:"KR",qty:1,currency:"KRW"}],cash_krw:0,cash_usd:0}};
  const worth={t:["2026-12-10","2026-12-11"],v:{main:[100,110],bio:[200,210]},
    f:{main:[0,0],bio:[0,0]},pos:{main:[[0,{US:1},0,0]],bio:[[0,{KR:1},0,0]]}};
  const model={accounts,worth,fx:1300,fxDate:"2026-12-11",fxExpectedDate:"2026-12-11"};
  const views=Object.entries(accounts).map(([key,a])=>({a,live:true,total:key==="main"?120:210,
    rows:a.holdings.map(h=>({h,q:{verified:true,barDate:"2026-12-11",expectedDate:"2026-12-11"}}))}));
  return {model,views,keys:["main","bio"]};
}
test("토요일: 금요일 미국 종가는 토요일 한국 평가일, 이전 이력일이 기초",()=>{
  const {model,views,keys}=fixture();
  const x=dailyPnl(model,keys,views,"2026-12-12");
  assert.equal(x.base,320); assert.equal(x.end,330); assert.equal(x.pnl,10);
  assert.equal(x.rate,3.125); assert.equal(x.date,"2026-12-12");
  assert.equal(dailyPnlLabel(x),"12/12 평가손익");
});
test("일요일에도 토요일의 유효한 평가 구간을 유지",()=>{
  const {model,views,keys}=fixture();
  const x=dailyPnl(model,keys,views,"2026-12-13");
  assert.equal(x.pnl,10); assert.equal(x.date,"2026-12-12");
});
test("한미 종가 관측일 차이: 같은 한국 평가일은 기존 이력에 반영",()=>{
  const {model,views,keys}=fixture();
  Object.assign(views[0].rows[0].q,{barDate:"2026-12-10",expectedDate:"2026-12-10"});
  views[0].total=110;
  const x=dailyPnl(model,keys,views,"2026-12-11");
  assert.equal(x.base,300); assert.equal(x.pnl,20); assert.equal(x.date,"2026-12-11");
});
test("시세 지연, 관측일/환율 누락, 잔고 불일치 또는 입출금 이력 누락은 미확인",()=>{
  for(const corrupt of [
    (m,v)=>v[0].rows[0].q.invalid=true,
    (m,v)=>v[0].rows[0].q.expectedDate="2026-12-12",
    (m,v)=>v[1].rows[0].q.expectedDate=null,
    (m,v)=>m.fxDate=null,
    (m,v)=>m.fxStale=true,
    (m,v)=>m.accounts.main.holdings[0].qty=2,
    (m,v)=>m.worth.f.bio[1]=null
  ]){
    const {model,views,keys}=fixture(); corrupt(model,views);
    assert.equal(dailyPnl(model,keys,views,"2026-12-12"),null);
  }
});
test("환율 관측일과 필요 거래일은 시세판에서 모델까지 보존",()=>{
  const board=pickBoard({macro:[{sym:"KRW=X",last:1300,date:"2026-12-11"}],required_quotes:{"KRW=X":"2026-12-11"}});
  const m=levelsModel({accounts:{},board});
  assert.equal(m.fxDate,"2026-12-11");assert.equal(m.fxExpectedDate,"2026-12-11");
});
test("동일 평가일의 순입출금은 손익에 포함하지 않는다",()=>{
  const {model,views,keys}=fixture();
  Object.assign(views[0].rows[0].q,{barDate:"2026-12-10",expectedDate:"2026-12-10"});
  views[0].total=110; model.worth.f.main[1]=5;
  const x=dailyPnl(model,keys,views,"2026-12-11");
  assert.equal(x.pnl,15);assert.equal(x.flows,5);
});
test("여러 날짜가 건너뛰면 한 거래일로 표시하지 않는다",()=>{
  const {model,views,keys}=fixture();
  for(const v of views) Object.assign(v.rows[0].q,{barDate:"2026-12-14",expectedDate:"2026-12-14"});
  model.fxDate=model.fxExpectedDate="2026-12-14";
  const x=dailyPnl(model,keys,views,"2026-12-15");
  assert.equal(dailyPnlLabel(x),"12/11~12/15 평가손익");
});
