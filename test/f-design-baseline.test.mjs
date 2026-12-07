// Phase 0: synthetic input only. No GitHub credentials or network.
// Exercise the same model entry points as the production asset and log routes.
import test from "node:test";
import assert from "node:assert/strict";
import { loadAssetModel, loadModel, state, viewOn, worthSeries, inUsd, valueAccount } from "../assets/store.js";

import { dates, fixtureFiles } from "./fixtures/f-design.mjs";
function fixture(options) {
  const { raw, board } = fixtureFiles(options);
  const read = (files, path, pick) => {
    assert.ok(Object.hasOwn(files, path), "unexpected fixture read: " + path);
    const data = structuredClone(files[path]);
    return typeof pick === "function" ? pick(data) : data;
  };
  return {
    headOnly: async () => "synthetic-head", index: async () => "synthetic-head",
    list: () => [], has: () => false,
    raw: async path => read(raw, path), json: async path => read(raw, path),
    board: async (path, pick) => read(board, path, pick),
  };
}

test("F baseline: both real loaders use the same complete fixture and scope", async () => {
  for (const load of [loadAssetModel, loadModel]) {
    const m = await load(fixture());
    assert.deepEqual(Object.keys(m.accounts), ["main", "pension"]);
    const { sum } = worthSeries(m.worth, ["main", "pension"], {}, null, dates[1]);
    assert.deepEqual([sum.base, sum.end, sum.flows, sum.pnl, sum.rate], [300, 330, 0, 30, 10]);
  }
});

// RT01 and RT02 are now mandatory release-blocking regressions.
test("RT01 P0: missing selected account must not produce an unlabeled total return", async () => {
  const m = await loadAssetModel(fixture({ missing: true }));
  const series = worthSeries(m.worth, ["main", "pension"], {}, null, dates[1]);
  assert.equal(series.sum, null);
});

test("RT02 P0: carried price must expose its actual date", async () => {
  const previous = state.model;
  try {
    state.model = await loadAssetModel(fixture({ gap: true }));
    const v = viewOn("main", 1);
    assert.equal(v.on, dates[1]);
    assert.equal(v.rows[0].q.price, 100);
    assert.equal(v.rows[0].q.barDate, dates[0]);
  } finally {
    state.model = previous;
  }
});

test("all-null or absent account history is not silently omitted; zero is valid", () => {
  const w = {t:dates,v:{main:[100,120],pension:[null,null]},f:{main:[0,0]}};
  assert.equal(worthSeries(w,["main","pension"]).sum,null);
  assert.deepEqual(worthSeries(w,["main","pension"]).missing,["pension"]);
  assert.equal(worthSeries({...w,v:{main:[0,0]}},"main").sum.rate,null);
  assert.equal(worthSeries({...w,v:{main:[100,120]},f:{main:[0,Infinity]}},"main").sum,null);
});
test("FX does not use a future observation or invalid rate", () => {
  const w={t:dates,v:{main:[100,120]},fx:[null,1300]};
  assert.equal(inUsd(w),null);
  assert.equal(inUsd({...w,fx:[0,1300]}),null);
});
test("invalid price, quantity, FX or cash must not produce NaN/Infinity totals", () => {
  const a={holdings:[{symbol:"SYN-A",qty:1,currency:"USD"}],cash_krw:0,cash_usd:0};
  for(const [acct,price,fx] of [[a,Infinity,1300],[a,100,Infinity],[{...a,cash_krw:NaN},100,1300],[{...a,holdings:[{...a.holdings[0],qty:NaN}]},100,1300]]){
    assert.equal(valueAccount(acct,{"SYN-A":{price}},fx).total,null);
  }
});


test("lifecycle: existing position with missing early valuation is not treated as a new deposit",()=>{
  const t=["2026-12-01","2026-12-02","2026-12-03"];
  const w={t,v:{main:[100,120,130],pension:[null,200,210]},f:{main:[0,0,0],pension:[0,0,0]},pos:{pension:[[0,{S:1},0,0]]}};
  assert.equal(worthSeries(w,["main","pension"]).sum,null);
  const opened={...w,pos:{pension:[[1,{S:1},0,0]]}};
  const s=worthSeries(opened,["main","pension"]).sum;
  assert.deepEqual([s.base,s.end,s.flows,s.principal,s.pnl,s.rate],[100,340,200,300,40,40/300*100]);
});
test("lifecycle: closed account with explicit zero and withdrawal; zero/negative principal has no rate",()=>{
  const t=["2026-12-01","2026-12-02","2026-12-03"];
  const w={t,v:{main:[100,110,0]},f:{main:[0,0,-110]},pos:{main:[[0,{S:1},0,0],[2,{},0,0]]}};
  const s=worthSeries(w,"main").sum;
  assert.deepEqual([s.end,s.flows,s.principal,s.pnl,s.rate],[0,-110,-10,10,null]);
  const zero=worthSeries({...w,v:{main:[100,100,0]},f:{main:[0,0,-100]}},"main").sum;
  assert.deepEqual([zero.principal,zero.pnl,zero.rate],[0,0,null]);
});
test("invalid realized or income breakdown is withheld without altering verified aggregate PNL",()=>{
  const w={t:dates,v:{main:[100,120]},f:{main:[0,0]},realized:{main:[[dates[1],"S",Infinity]]},income:{main:[[dates[1],"배당",3]]}};
  const s=worthSeries(w,"main").sum;
  assert.equal(s.pnl,20);assert.equal(s.rate,20);assert.equal(s.realized,undefined);assert.equal(s.breakdownInvalid,true);
});
