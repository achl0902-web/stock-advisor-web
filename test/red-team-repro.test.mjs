// Frozen e1509fd adversarial REPRODUCTION assertions. A pass means the defect is reproduced,
 // not that the candidate is safe. Synthetic input only.
import test from "node:test";
import assert from "node:assert/strict";
import {worthSeries,inUsd,valueAccount} from "../assets/store.js";
import {mergedView} from "../assets/portfolio-merge.js";
import {withoutGifts} from "../assets/gift-scenario.js";
const t=["2026-12-01","2026-12-02"];
test("RT-NEW-01 REPRO: missing/null/truncated flow becomes fictional 50% investment gain",()=>{
  const w={t,v:{main:[100,150]},fx:[1000,1000],lifecycle:{version:1,accounts:{main:{
    segments:[[0,"config"]],configured_now:true,first_observed_index:0,last_observed_index:1,opening_verified:false,closure_verified:false
  }}}};
  for(const f of [undefined,{}, {main:[0]}, {main:[0,null]}]){
    const x={...w,f};
    assert.equal(worthSeries(x,"main").sum.rate,50);
    assert.ok(Math.abs(worthSeries(inUsd(x),"main").sum.rate-50)<1e-8);
  }
  assert.equal(worthSeries({...w,f:{main:[0,50]}},"main").sum.rate,0);
});
test("RT-NEW-02 REPRO: same-date historical fallback totals combine with current cash/holding weights",()=>{
  const make=key=>{
    const a={holdings:[{symbol:"VALID",qty:1,currency:"KRW",avg_price:100},{symbol:"STALE",qty:1,currency:"KRW"}],cash_krw:50};
    return {key,a,...valueAccount(a,{VALID:{price:120,verified:true},STALE:{price:20,invalid:true,verified:true}},1,{total_krw:100},{requireVerified:true}),fallbackWorthDate:t[0]};
  };
  const m=mergedView([make("main"),make("bio")]);
  assert.equal(m.total,200);assert.equal(m.cash,100);assert.equal(m.rows.find(r=>r.h.symbol==="VALID").weight,120);
  assert.equal(m.cashPct,50);assert.equal(m.mixedBasis,false);
});
test("RT-NEW-03 REPRO: gift transformation manufactures a flow from null input",()=>{
  const w={t,v:{main:[200,120]},f:{main:[0,null]},px:{S:[0,[100,120]]},cur:{S:"KRW"},events:{main:[{d:t[1],label:"합성 증여",gifts:[{sym:"S",qty:1}]}]}};
  const v=withoutGifts(w,["main"]).worth;
  assert.equal(v.f.main[1],120);
  assert.equal(w.f.main[1],null);
  assert.ok(worthSeries(v,"main").sum);
});
