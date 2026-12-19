import test from "node:test";
import assert from "node:assert/strict";
import { valuationDepth, bridgeRows } from "../assets/performance-visuals.js";
const points = (v,p=v.map(()=>100)) => v.map((n,i)=>({t:`2026-12-${String(i+1).padStart(2,"0")}`,v:n,p:p[i]}));
const all = {from:"2026-12-01", to:"2026-12-30"};
test("낙폭: 선행 기초와 live 꼬리를 제외하고 앞선 고점에서 뒤의 저점까지",()=>{
  const q=points([300,100,120,96,116]), w={...all,from:"2026-12-02"};
  q.push({t:"지금",v:50,p:100});
  const out=valuationDepth(q,w);
  assert.deepEqual(out,{state:"ok",percent:-20,high:2,low:3,split:false});
});
test("입출금·순액이 상쇄된 계좌 이전을 손실로 계산하지 않고 그날부터 기준을 다시 잡는다",()=>{
  const q=points([200,100,120,96],[200,100,100,100]);
  assert.deepEqual(valuationDepth(q,all),{state:"ok",percent:-20,high:2,low:3,split:true});
  assert.deepEqual(valuationDepth(points([200,100,120,96]),all,new Set(["2026-12-02"])),valuationDepth(q,all));
  assert.equal(valuationDepth(points([100,20],[100,20]),all).state,"short");
});
test("누락·음수·역행·불충분은 보류; 장부상 0과 무하락을 구분",()=>{
  for (const q of [points([100,null,90]), points([10,-2]),points([10,9],[10,NaN]),[{t:"2026-12-02",v:2,p:2},{t:"2026-12-01",v:1,p:2}]])
    assert.equal(valuationDepth(q,all).state,"missing");
  assert.equal(valuationDepth(points([100]),all).state,"short");
  assert.equal(valuationDepth(points([100,100,103]),all).percent,0);
  assert.equal(valuationDepth(points([100,0]),all).percent,-100);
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
