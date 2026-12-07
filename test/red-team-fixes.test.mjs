// Inverted Red Team acceptance tests: PASS means the defect is blocked.
import test from "node:test";
import assert from "node:assert/strict";
import {worthSeries,inUsd,valueAccount,state,viewOn,accountView} from "../assets/store.js";
import {mergedView} from "../assets/portfolio-merge.js";
import {withoutGifts} from "../assets/gift-scenario.js";
const t=["2026-12-01","2026-12-02"];
test("RT-NEW-01 FIX: missing/null/truncated flow becomes fictional 50% investment gain",()=>{
  const w={t,v:{main:[100,150]},fx:[1000,1000],lifecycle:{version:1,accounts:{main:{
    segments:[[0,"config"]],configured_now:true,first_observed_index:0,last_observed_index:1,opening_verified:false,closure_verified:false
  }}}};
  for(const f of [undefined,{}, {main:[0]}, {main:[0,null]}]){
    const x={...w,f};
    assert.equal(worthSeries(x,"main").sum,null);
    assert.equal(worthSeries(inUsd(x),"main").sum,null);
  }
  assert.equal(worthSeries({...w,f:{main:[0,50]}},"main").sum.rate,0);
});
test("RT-NEW-02 FIX: same-date historical fallback totals combine with current cash/holding weights",()=>{
  const make=key=>{
    const a={holdings:[{symbol:"VALID",qty:1,currency:"KRW",avg_price:100},{symbol:"STALE",qty:1,currency:"KRW"}],cash_krw:50};
    return {key,a,...valueAccount(a,{VALID:{price:120,verified:true},STALE:{price:20,invalid:true,verified:true}},1,{total_krw:100},{requireVerified:true}),fallbackWorthDate:t[0]};
  };
  const m=mergedView([make("main"),make("bio")]);
  assert.equal(m.total,200);assert.equal(m.cash,null);assert.equal(m.rows.find(r=>r.h.symbol==="VALID").weight,null);
  assert.equal(m.cashPct,null);assert.equal(m.mixedBasis,false);assert.equal(m.compositionUnavailable,true);
});
test("RT-NEW-03 FIX: gift transformation manufactures a flow from null input",()=>{
  const w={t,v:{main:[200,120]},f:{main:[0,null]},px:{S:[0,[100,120]]},cur:{S:"KRW"},events:{main:[{d:t[1],label:"합성 증여",gifts:[{sym:"S",qty:1}]}]}};
  const v=withoutGifts(w,["main"]).worth;
  assert.equal(v,null);
  assert.equal(w.f.main[1],null);
  assert.equal(worthSeries(v,"main").sum,null);
});


test("rounded producer values: preserve authoritative total, allow bounded reconstruction, reject unexplained differences",()=>{
  const old=state.model;
  try {
    const a={label:"Synthetic",holdings:[{symbol:"S",qty:100,currency:"USD",avg_price:50}],cash_krw:0,cash_usd:0};
    const w={t,v:{a:[10000000,10000050]},f:{a:[0,0]},fx:[1000,1000],cur:{S:"USD"},pos:{a:[[0,{S:100},0,0,{S:50}]]},px:{S:[0,[100,100]]}};
    state.model={accounts:{a},worth:w,runs:[],quotes:{},fx:2000};
    const past=viewOn("a",1);
    assert.equal(past.total,10000050);
    assert.equal(past.compositionUnavailable,false);
    assert.equal(past.compositionApproximate,true);
    const fallback=accountView("a");
    assert.equal(fallback.total,10000050);
    assert.equal(fallback.fx,1000);
    assert.equal(fallback.rows.length,1);
    assert.equal(mergedView([past,past]).compositionUnavailable,false);
    assert.equal(mergedView([past,past]).total,20000100);
    w.v.a[1]=11000000;
    const bad=accountView("a");
    assert.equal(bad.total,11000000);
    assert.equal(bad.compositionUnavailable,true);
    assert.deepEqual(bad.rows,[]);
    const mixed=mergedView([past,{...past,on:undefined,live:true,fx:2000}]);
    assert.equal(mixed.total,null);
    assert.deepEqual(mixed.rows,[]);
  } finally {state.model=old;}
});
