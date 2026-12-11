import { test } from "node:test";
import assert from "node:assert/strict";
import { historicalAccountKeys, historicalScopeKeys, worthSeries, livePositionsMatch } from "../assets/store.js";

const life = configured_now => ({ segments: [[0, "trade_history"]], first_observed_index: 0, last_observed_index: 3, configured_now });
const meta = { terminal_zero: true, breakdown_complete: false };
const fixture = () => ({
  t: ["2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07"],
  v: { main: [100,100,100,100], toss: [0,20,null,0], namu: [0,5,5,0], kis: [0,0,0,0] },
  f: { main: [0,0,0,0], toss: [0,20,0,-30], namu: [0,5,0,-8], kis: [0,0,0,0] },
  pos: { main: [[0,{},100,0]], toss: [[0,{},0,0],[3,{},0,0]], namu: [[0,{},0,0],[3,{},0,0]], kis: [[0,{},0,0]] },
  lifecycle: { version:1, accounts:{ main:life(true), toss:life(false), namu:life(false), kis:life(false) }},
  historical_accounts: { toss:meta, namu:meta, kis:meta }
});
test("Toss and Namu are the only eligible archives; combined scope affects P&L", () => {
  const w = fixture();
  assert.deepEqual(historicalAccountKeys(w), ["toss","namu"]);
  assert.equal(worthSeries(w, ["main"]).sum.pnl,0);
  assert.equal(worthSeries(w, ["main","toss"]).sum.pnl,10);
  assert.equal(worthSeries(w, ["main","namu"]).sum.pnl,3);
  const both = worthSeries(w, ["main","toss","namu"]);
  assert.equal(both.sum.pnl,13);
  assert.equal(both.points[2].v,null);
  assert.deepEqual(both.archiveGaps,["toss"]);
  assert.equal(both.sum.breakdownIncomplete,true);
});
test("missing endpoint or flow is not silently calculated", () => {
  const w = fixture();
  assert.equal(worthSeries(w, ["main","toss"],{to:w.t[2]}).sum,null);
  w.f.toss[2]=null;
  assert.equal(worthSeries(w, ["main","toss"]).sum,null);
});
test("verified zero archived balance is neutral to live positions", () => {
  assert.equal(livePositionsMatch(fixture(), {main:{holdings:[], cash_krw:100}}, ["main","toss","namu"]),true);
});

test("archive scope is atomic, excluded by default, and excluded from shared views", () => {
  const w=fixture();
  assert.deepEqual(historicalScopeKeys(w),[]);
  assert.deepEqual(historicalScopeKeys(w,true),["toss","namu"]);
  assert.deepEqual(historicalScopeKeys(w,false),[]);
  assert.deepEqual(historicalScopeKeys(w,true,true),[]);
  assert.equal(worthSeries(w,["main",...historicalScopeKeys(w,true)]).sum.pnl,13);
  assert.equal(worthSeries(w,["main",...historicalScopeKeys(w,false)]).sum.pnl,0);
  delete w.historical_accounts.namu;
  assert.deepEqual(historicalScopeKeys(w,true),[]);
});
