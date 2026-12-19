import assert from "node:assert/strict";
import test from "node:test";
import { selectedQuoteDetail, spreadPriceLabels } from "../src/quote-detail.js";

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
  const item={country:"US",last:100,watch,extended};
  const show=(item,stale=false)=>selectedQuoteDetail(item,stale,now);
  assert.deepEqual(show(item),{
    date:"2026-12-16",label:"정규장 종가",source:"합성 정규장",at:"2026-12-16T21:00:00Z",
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
  for(const patch of [{session:"regular"},{session:"pre"},{date:"2026-12-15"},{date:"2026-12-17"}]){
    const next=show({...item,watch:{...watch,...patch}});
    assert.notEqual(next.label,"정규장 종가");
    assert.equal(next.layer.change,null);
  }
  assert.equal(show({...item,watch:{...watch,quote_asof:"2026-12-16T21:09:01Z"}}).at,null);
  assert.equal(show({...item,watch:{...watch,quote_asof:null,asof:extended.asof}}).at,null);
  for(const patch of [{asof:"2026-12-16T21:10:00Z"},{asof:"2026-12-16"},{session:"unknown"},{last:NaN}]){
    assert.equal(show({...item,extended:{...extended,...patch}}).layer,null);
  }
  assert.equal(show({...item,extended:{...extended,source:""}}).layer.source,"출처 미표기");
  assert.equal(show({...item,extended:null}).layer,null);
  assert.equal(show({...item,watch:{...watch,session:"regular_close"},extended:null}).label,"정규장 종가");
});
