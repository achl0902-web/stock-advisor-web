import test from "node:test";
import assert from "node:assert/strict";
import {scoreObservation, scoreSummary, state, verdict} from "../assets/store.js";

const x = {start:"2026-12-03",date:"2026-12-10",ret:.08,bench:.03,excess:.05,hit:true,filled:["2차"]};
const aligned = {basis:"collection_next_full_open",decision:"buy",h:{now:x}};
test("legacy simulated score stays readable but is not comparable or counted as an independent result", () => {
  const legacy = {decision:"hold",h:{now:{...x,plan_ret:.25,lump_ret:0,hit:true}}};
  const saved = state.model;
  try {
    state.model = {scorecard:[legacy,aligned]};
    assert.equal(scoreObservation(legacy),null);
    assert.deepEqual(scoreSummary(),{n:2, comparable:1});
    assert.deepEqual(legacy.h.now.filled,["2차"]);
    assert.equal(legacy.h.now.plan_ret,.25);
  } finally { state.model = saved; }
});
test("missing evidence is not a tie or zero; same-window hold is never a sell verdict", () => {
  assert.equal(scoreObservation({...aligned,h:{now:{...x,start:"2026-12-11"}}}),null);
  assert.equal(scoreObservation({...aligned,h:{now:{...x,ret:null}}}),null);
  assert.equal(verdict("hold",x),null);
  assert.equal(verdict("buy",{...x,excess:null,hit:null}),null);
  assert.deepEqual(verdict("buy",x),{text:"적중",ok:true});
  assert.deepEqual(verdict("sell",{...x,excess:0,hit:null}),{text:"무승부",ok:null});
});
