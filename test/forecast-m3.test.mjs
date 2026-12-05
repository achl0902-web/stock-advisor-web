import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
const dom = new JSDOM('<div id="view"></div>', {url:"https://example.test/"});
globalThis.document = dom.window.document;
globalThis.window = dom.window;
const { forecastBlock } = await import("../assets/view-home.js");

const keys = ["votes","ma20","calm","infl"];
const gain = (v,i) => ({votes:v,ma20:0,calm:0,infl:i});
const horizon = (h,p0,g) => ({h,p0,gain:g});
function fixture() {
  const a = horizon(5,.20,gain(.1,.25)), b = horizon(5,.30,gain(.1,.20)), w=.73;
  const blend = (x,y) => w*x+(1-w)*y;
  const p0=blend(a.p0,b.p0), g=Object.fromEntries(keys.map(k=>[k,blend(a.gain[k],b.gain[k])]));
  const row={h:5,n:5000,count:p0*5000,gain:Object.fromEntries(keys.map(k=>[k,g[k]*5000])),leaders:["infl"]};
  const basis={model:"fsim-3.0-m3",method:"M3-mix",components:[{cand:"A",w,horizons:[a],before:a},{cand:"B",w:1-w,horizons:[b],before:b}],horizons:[horizon(5,p0,g)],before:horizon(5,p0,g)};
  const verify={model:"fsim-3.0-m3",metric:"rps",n:230,episodes:17,vsB1:.101,ciB1:{episode:[.01,.2],block:[.01,.3]},beatsB1:true,base:{vsB1:.051},confirm:{vsB1:.314,baseVsB1:.311,episodes:23}};
  return {v:2,date:"2026-12-04",model:"fsim-3.0-m3",H:60,ck:[5],nmc:5000,items:[{k:"regime",now:0,date:"2026-12-14",q1:"2026-12-11",q3:"2027-01-05",cdf:[p0],cand:"A",candLabel:"혼합 A/B",mix:{components:[{cand:"A",w,cdf:[a.p0]},{cand:"B",w:1-w,cdf:[b.p0]}]},verify}],bottleneck:{method:"single-gate-waiver-v1",before:{...row,date:"2026-12-11"},horizons:[row],basis,validity:{label:"diagnostic",evaluatedModel:"fsim-2.1",nmc:2000,top1:{hit:.612,base:.392}}}};
}
const render = f => forecastBlock(f,f.date,{regime:"out",next:"out"});

test("M3 소수 환산 개수 및 개발·확인 구간, 병목 검증 모델 표시",()=>{
  const f=fixture(), h=render(f);
  assert.match(h,/22.7% → 46.4%/);
  assert.match(h,/확인 구간 · 1995~2009/);
  assert.match(h,/\+31.4% \/ \+31.1%/);
  assert.match(h,/M3 혼합 병목 별도 미검증/);
  assert.doesNotMatch(h,/예측 우위 확인/);
});
test("M3 병목 모델·가중치·확률·조건 증가분 불일치 차단",()=>{
  const edits=[
    f=>{delete f.bottleneck.basis},
    f=>{f.bottleneck.basis.model="fsim-2.1"},
    f=>{f.bottleneck.basis.components[0].w=.5},
    f=>{f.bottleneck.basis.horizons[0].p0=.99},
    f=>{f.bottleneck.basis.components[0].horizons[0].gain.infl=.3},
    f=>{f.items[0].cdf[0]=.8},
  ];
  for(const edit of edits){const f=fixture();edit(f);assert.doesNotMatch(render(f),/<div class="fc-gate">/);}
});
test("표시 모델과 다른 검증 성적은 숨기며 shadow를 읽지 않는다",()=>{
  const f=fixture();
  f.items[0].verify.model="fsim-2.1";
  assert.doesNotMatch(render(f),/\+10.1%/);
  const old={...f,model:"fsim-2.1",bottleneck:null,items:[{...f.items[0],candLabel:"기존",verify:null}],shadow:{...fixture(),display:false}};
  assert.doesNotMatch(render(old),/혼합 A\/B|확인 구간 · 1995~2009/);
});

test("actual pinned producer snapshot: displayed base CDF and model diagnostic, not shadow",()=>{
 const s=JSON.parse(readFileSync(new URL("./fixtures/qld-status-20261204.json",import.meta.url),"utf8"));
 const h=forecastBlock(s.forecast,s.date,s);
 assert.match(h,/22%/);assert.match(h,/51%/);assert.match(h,/75%/);
 assert.match(h,/36.6% → 62.6%/);
 assert.doesNotMatch(h,/M3 혼합 병목 별도 미검증/);
});

test("gate dates require matching model and are separate from the diagnostic",()=>{
 const s=JSON.parse(readFileSync(new URL("./fixtures/qld-status-20261204.json",import.meta.url),"utf8")),f=s.forecast,rg=f.items.find(x=>x.k==="regime");
 rg.tradeDate="2026-12-21";rg.p=10;
 f.reentryGates={model:f.model,method:"first-gate-fulfillment-v1",date:f.date,nmc:f.nmc,components:[{cand:rg.cand,w:1}],items:Object.fromEntries(["votes","ma20","calm","infl"].map(k=>[k,{current:k==="infl",p:5,date:"2026-12-11",cdf:[.6,.7,.8,.95,1]}]))};
 dom.window.document.body.innerHTML=forecastBlock(f,s.date,s);
 assert.match(document.querySelector(".fc-gate-list").textContent,/위험 축 1개 이하[\s\S]*12\/11/);
 assert.match(document.querySelector(".fc-trade").textContent,/12\/21 미국 종가/);
 assert.equal(document.querySelector(".fc-bottleneck").closest("details").open,false);
 assert.equal(document.querySelector(".fc-tiles").closest("details").open,false);
 f.reentryGates.model="wrong";
 assert.doesNotMatch(forecastBlock(f,s.date,s),/class="fc-gate-list"/);
 assert.doesNotMatch(forecastBlock(f,s.date,{...s,stale:true}),/12\/21|fc-gate-list/);
});

test("actual published snapshot after Phase 4 projection repair renders dates and days without synthetic gate data",()=>{
 const s=JSON.parse(readFileSync(new URL("./fixtures/qld-status-20261204-published.json",import.meta.url),"utf8"));
 dom.window.document.body.innerHTML=forecastBlock(s.forecast,s.date,s);
 const list=document.querySelector(".fc-gate-list");
 assert.ok(list);assert.match(list.textContent,/위험 축 1개 이하[\s\S]*12\/11[\s\S]*5거래일/);
 assert.match(document.querySelector(".fc-trade").textContent,/12\/21 미국 종가/);
 assert.deepEqual([...document.querySelectorAll(".fc-risk-list .fc-axis-date")].map(x=>x.textContent),["12/7","12/11","12/22","해소 불필요"]);
 assert.deepEqual([...document.querySelectorAll(".fc-risk-list .fc-risk-value small")].map(x=>x.textContent),["1거래일","5거래일","12거래일"]);
 assert.equal(document.querySelector(".fc-bottleneck").closest("details").open,false);
});
