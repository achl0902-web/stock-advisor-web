import assert from "node:assert/strict";
import test from "node:test";
import { trustedQuote, spreadPriceLabels } from "../src/quote-detail.js";

test("가격선 겹침 군집은 참 좌표와 이름을 유지하고 라벨만 벌린다",()=>{
  const rows=spreadPriceLabels([{key:"high",y:0},{key:"a",y:100},{key:"b",y:100},{key:"c",y:101},{key:"low",y:200}],200);
  assert.deepEqual(rows.map(x=>x.y),[0,100,100,101,200]);
  assert.deepEqual(rows.map(x=>x.group),[0,1,1,1,2]);
  assert.equal(rows[0].labelY,0);
  assert.equal(rows.at(-1).labelY,200);
  assert.ok(rows.every((x,i)=>!i||x.labelY-rows[i-1].labelY>=25.99));
  assert.deepEqual(spreadPriceLabels([{y:0},{y:40},{y:65},{y:200}],200).map(x=>x.group),[0,1,1,2]);
});

test("장후 관측의 일치 확인: 거래일, 시각, 명시된 세션, 원천의 확인 가능성을 구분한다",()=>{
  const now=Date.parse("2026-12-16T21:09:00Z");
  const watch={date:"2026-12-16",source:"합성 정규장",quote_asof:"2026-12-16T21:00:00Z"};
  const extended={last:102,session:"post",close_date:"2026-12-16",asof:"2026-12-16T21:05:00Z",source:"합성 연장장",vs_close_pct:2};
  const item={kind:"watch",sym:"SYN-A",country:"US",last:100,chg:1,watch,extended};
  const show=(item,stale=false)=>trustedQuote(item,stale?{stale_quotes:[{sym:item.sym}]}:null,now);
  assert.deepEqual(show(item),{
    date:"2026-12-16",last:100,change:1,trusted:true,stale:false,label:"정규장 종가",source:"합성 정규장",at:"2026-12-16T21:00:00Z",
    layer:{session:"post",last:102,closeDate:"2026-12-16",at:"2026-12-16T21:05:00Z",source:"합성 연장장",change:2}
  });
  assert.equal(item.last,100);
  const conflicting=show({...item,last:120});
  assert.equal(conflicting.label,"기준 시세","a shared date cannot certify the wrong intraday price as the regular close");
  assert.equal(conflicting.layer.change,null);
  const explicit=show({...item,last:120,watch:{...watch,session:"regular_close"}});
  assert.equal(explicit.label,"정규장 종가");
  assert.equal(explicit.layer.change,null,"explicit close is preserved but an incompatible extended percent is not attributed to it");
  assert.equal(show(item,true).layer.change,null);
  assert.equal(show(item,true).last,100);
  assert.equal(show(item,true).label,"이전 관측 가격");
  assert.equal(show(item,true).change,null);
  assert.equal(show({...item,watch:{...watch,in_progress:true}}).layer.change,null);
  assert.equal(show({...item,watch:{...watch,session:"regular"}}).layer.change,null);
  for(const patch of [{session:"regular"},{session:"pre"},{date:"2026-12-15"},{date:"2026-12-17"}]){
    const next=show({...item,watch:{...watch,...patch}});
    assert.notEqual(next.label,"정규장 종가");
    assert.equal(next.layer.change,null);
  }
  const future=show({...item,watch:{...watch,quote_asof:"2026-12-16T21:09:01Z"}});
  assert.equal(future.at,null);
  assert.equal(future.last,null);
  assert.equal(future.trusted,false);
  assert.equal(future.layer.change,null);
  assert.equal(show({...item,watch:{...watch,date:"2026-12-17"}}).last,null);
  assert.equal(show({...item,extended:{...extended,close_date:"2026-12-15"}}).layer.change,null);
  assert.equal(show({...item,watch:{...watch,quote_asof:null,asof:extended.asof}}).at,null);
  for(const patch of [{asof:"2026-12-16T21:10:00Z"},{asof:"2026-12-16"},{asof:"2026-12-16T20:49:00Z"},{session:"unknown"},{last:NaN}]){
    assert.equal(show({...item,extended:{...extended,...patch}}).layer,null);
  }
  assert.equal(show({...item,extended:{...extended,source:""}}).layer.source,"출처 미표기");
  assert.equal(show({...item,extended:null}).layer,null);
  assert.equal(show({...item,watch:{...watch,session:"regular_close"},extended:null}).label,"정규장 종가");
});


test("미국 현지 시세일, 정규장·장전·야간 관측의 날짜 순서를 구분한다",()=>{
  const now=Date.parse("2026-12-17T13:56:00Z"); // 08:56 EST
  const watch={date:"2026-12-16",quote_asof:"2026-12-16T16:00:00-05:00"};
  const pre={last:102,session:"pre",close_date:"2026-12-16",asof:"2026-12-17T08:45:00-05:00",vs_close_pct:2};
  const item={kind:"watch",sym:"SYN-A",country:"US",last:100,watch,extended:pre};
  assert.equal(trustedQuote(item,{},now).layer.change,2);
  assert.equal(trustedQuote({...item,extended:{...pre,session:"post"}},{},now).layer.change,null);
  const naiveFuture={...item,watch:{...watch,date:"2026-12-17"}};
  const nyEvening=Date.parse("2026-12-17T02:00:00Z"); // still 12/16 in New York
  assert.equal(trustedQuote(naiveFuture,{},nyEvening).trusted,false);
  const overnight={...pre,session:"overnight",asof:"2026-12-16T20:55:00-05:00"};
  assert.equal(trustedQuote({...item,extended:overnight},{},nyEvening).layer.change,2);
});

test("서머타임 아침에도 런던 날짜의 환율을 미래 가격으로 숨기지 않는다",()=>{
  const fx={kind:"macro",country:"GL",sym:"KRW=X",last:1340,chg:.1,macro:{date:"2027-06-02"}};
  assert.equal(trustedQuote(fx,{},Date.parse("2027-06-01T23:30:00Z")).last,1340);
  assert.equal(trustedQuote(fx,{},Date.parse("2027-06-01T22:30:00Z")).last,null);
});
