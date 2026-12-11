import test from "node:test";
import assert from "node:assert/strict";
import { activePlanLines, chartLines } from "../assets/plan-lines.js";
import { mergeLevels, nearest } from "../assets/store.js";
import { buildRegistry } from "../src/board-datafeed.js";

const today = "2026-12-11";
const config = {items:[{code:"QLD", name:"QLD", market:"US", account:"main", until:"2027-05-25",
  alerts:[],buy_plan:{id:"p1",steps:[{price:63.3,drawdown_pct:19.5},{price:59.73,drawdown_pct:21.5}],
    benchmark_reference:{QQQ:{peak_close:759.66,peak_date:"2026-10-06"},"^NDX":{peak_close:31224.4707,peak_date:"2026-10-06"}}}}]};
const source = {source_code:"QLD",source_plan_id:"p1",source_step:2,source_price:59.73,op:"<=",id:"p1-2",price:59.73,label:"2단계 매수",reference_only:false};
const derived = (sym, price, peak) => ({...source,id:"p1-2:"+sym,price,reference_only:true,label:"QLD 2단계 참고",drawdown_pct:21.5,peak_close:peak,peak_date:"2026-10-06"});
const snapshot = {QLD:[source],QQQ:[derived("QQQ",596.33,759.66)],"^NDX":[derived("^NDX",24511.21,31224.4707)]};
test("원본 미소진 단계만 관심가이며 QQQ와 NDX는 독립 알림으로 등장하지 않는다",()=>{
  const active = activePlanLines(config,snapshot,today);
  assert.deepEqual(active,snapshot);
  const levels = mergeLevels(config,{},()=> "main",today,snapshot);
  assert.deepEqual(levels.flatMap(i=>i.prices.map(x=>x.price)),[59.73]);
  assert.equal(nearest(levels,{QLD:{price:60}},10)[0].level.id,"p1-2");
  assert.equal(nearest(mergeLevels(config,{"p1-2":today},()=> "main",today,snapshot),{QLD:{price:60}}).length,0);
});
test("삭제·만료·가격 변경·소진이면 게시된 예전 참고선도 즉시 제외",()=>{
  assert.deepEqual(activePlanLines(null,snapshot,today),{});
  assert.deepEqual(activePlanLines(config,snapshot,"2027-05-26"),{});
  assert.deepEqual(activePlanLines(config,{...snapshot,QLD:[]},today),{});
  const next = structuredClone(config);
  next.items[0].buy_plan.steps[1].price=60;
  assert.deepEqual(activePlanLines(next,snapshot,today),{});
  next.items[0].buy_plan.steps[1].price=59.73;
  delete next.items[0].buy_plan.benchmark_reference;
  assert.deepEqual(activePlanLines(next,snapshot,today),{QLD:[source]});
});
test("시장 registry에서 원본 및 지수 참고선이 같은 표시 계약을 쓴다",()=>{
  const base = {heat_us:[],heat_kr:[],macro:[{sym:"QQQ",last:650},{sym:"^NDX",last:25000}],
    watch:[{code:"QLD",yf:"QLD",market:"US",accounts:[],lines:[],last:60}],plan_lines:activePlanLines(config,snapshot,today)};
  const r=buildRegistry(base);
  for(const sym of ["QLD","QQQ","^NDX"]) assert.deepEqual(r.get(sym).lines,snapshot[sym]);
  assert.deepEqual(buildRegistry({...base,plan_lines:{}}).get("^NDX").lines,[]);
  assert.deepEqual(chartLines([{price:59.73,op:"<=",label:"old"}],[source]),[source]);
});
