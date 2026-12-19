import test from "node:test";
import assert from "node:assert/strict";
import { valuationDepth, bridgeRows } from "../assets/performance-visuals.js";
const dates = Array.from({length:6}, (_,i)=>`2026-12-0${i+1}`);
const points = (v,p=v.map(()=>100)) => v.map((n,i)=>({t:dates[i],v:n,p:p[i]}));
const scope = (a,b) => ({from:dates[a],to:dates[b]});
const at = (p, i) => ({to:p[i].t,end:p[i].v});

test("고점 대비: 선택 기말만 비교하고 기간 전 기초·과거 최저점·미래의 고점을 제외한다",()=>{
  const q=points([300,100,120,60,110,130]);
  const out=valuationDepth(q,scope(1,4),dates,at(q,4));
  assert.deepEqual(out,{state:"ok",percent:(110/120-1)*100,high:2,end:4});
  assert.deepEqual(valuationDepth(q,scope(1,5),dates,at(q,5)),{state:"ok",percent:0,high:5,end:5});
});
test("평가액 변동에 입출금이 포함된다. 기말이 새 고점 또는 같은 고점이면 0%",()=>{
  const q=points([200,100,120,96],[200,100,100,100]);
  const w=scope(0,3), t=dates.slice(0,4);
  assert.deepEqual(valuationDepth(q,w,t,at(q,3)),{state:"ok",percent:-52,high:0,end:3});
  const equal=points([100,50,100]);
  assert.deepEqual(valuationDepth(equal,scope(0,2),dates,at(equal,2)),{state:"ok",percent:0,high:2,end:2});
});
test("차트가 채택한 최근 확보 시세만 기말에 포함하고 과거 기간에는 섞지 않는다",()=>{
  const t=dates.slice(0,3), q=points([100,120,90]);
  q.push({t:"지금",v:108,p:100});
  assert.deepEqual(valuationDepth(q,scope(0,2),t,at(q,3)),{state:"ok",percent:(108/120-1)*100,high:1,end:3});
  assert.deepEqual(valuationDepth(q,scope(0,2),t,at(q,2)),{state:"ok",percent:-25,high:1,end:2});
  assert.deepEqual(valuationDepth(q,scope(0,1),t,at(q,1)),{state:"ok",percent:0,high:1,end:1});
  assert.equal(valuationDepth(q,scope(0,1),t,at(q,3)).state,"missing");
});
test("누락·중복·역행·음수·오래된 기말·서로 다른 평가액은 보류한다",()=>{
  const q=points([100,80,90]), w=scope(0,2);
  for(const rows of [points([100,null,90]),points([100,-2,90]),points([100,Infinity,90]),
     [q[0],q[2]],[q[0],q[1],q[1],q[2]],[q[1],q[0],q[2]]])
    assert.equal(valuationDepth(rows,w,dates,at(q,2)).state,"missing");
  assert.equal(valuationDepth(q,w,dates,at(q,1)).state,"missing");
  assert.equal(valuationDepth(q,w,dates,{to:dates[2],end:91}).state,"missing");
  assert.deepEqual(valuationDepth(q,scope(0,0),dates,at(q,0)),{state:"ok",percent:0,high:0,end:0});
  assert.equal(valuationDepth(points([0,0]),scope(0,1),dates,{to:dates[1],end:0}).state,"noPeak");
  assert.equal(valuationDepth(points([100,0]),scope(0,1),dates,{to:dates[1],end:0}).percent,-100);
});
test("브리지: 기존 기초·순입출금·순손익·기말만 재사용하고, 손실·순출금도 하나의 축에서 연결",()=>{
  const sum={base:100,flows:-15,principal:85,pnl:-25,end:60};
  const rows=bridgeRows(sum);
  assert.deepEqual(rows.map(x=>x.value),[100,-15,-25,60]);
  assert.equal(rows[0].finish,rows[1].start); assert.equal(rows[1].finish,rows[2].start);assert.equal(rows[2].finish,rows[3].finish);
  assert.ok(rows[1].start<rows[1].finish&&rows[2].start<rows[2].finish);
  assert.equal(bridgeRows({...sum, flows:null}),null);
  assert.equal(bridgeRows({base:0,flows:0,principal:0,pnl:0,end:0}).every(x=>x.start===x.finish),true);
});
