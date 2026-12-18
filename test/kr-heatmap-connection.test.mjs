import assert from "node:assert/strict";
import test from "node:test";
import { GithubBoard } from "../src/github-board.js";
import { clearKrHeatmapCredential, krHeatmapCredential, saveKrHeatmapCredential } from "../assets/kr-heatmap-connection.js";
import { marketWires } from "./fixtures/market-heatmap.mjs";

const SOURCE = "/repos/achl0902-web/stock-advisor";
const DATA = SOURCE + "-data/contents/heatmap-kr.json?ref=market-heatmap";
const WORK = SOURCE + "-runner/actions/workflows/market-heatmap.yml";
const KEY = "sa:kr-heatmap-owner-token";
const OWNER = {owner:"achl0902-web",repo:"stock-advisor",token:"owner-fixture"};
const PAT = "github_pat_" + "test_only_".repeat(4);
const oldWire = marketWires().KR;
const nextWire = { ...oldWire, collected_at:"2026-12-17T01:00:00Z", trade_date:"2026-12-17" };
const goodWorkflow = {path:".github/workflows/market-heatmap.yml",state:"active"};
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body),{status});
function setup(replyFor, seed = null, family = false) {
  const values = new Map(seed ? [[KEY,seed]] : []);
  globalThis.window = {saFamily:family,saSplitPublication:false};
  globalThis.localStorage = {getItem:k=>values.get(k) ?? null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const u = new URL(url);
    assert.equal(u.origin,"https://api.github.com");
    assert.equal(u.username + u.password + u.hash,"");
    assert.ok(!url.includes(PAT));
    const call = {path:u.pathname + u.search,method:opts.method ?? "GET",auth:opts.headers.Authorization,body:opts.body};
    calls.push(call);
    return replyFor(call, opts);
  };
  return {calls,values};
}
const board = (cfg = OWNER) => new GithubBoard(cfg,{sleep:async()=>{}});

test("without the separate credential, KR still reads and dispatches through the existing connection",async()=>{
  const {calls}=setup(r=>reply(r.method==="POST" ? null : oldWire,r.method==="POST" ? 204 : 200));
  const b=board();
  assert.equal(b.startKrHeatmapRefresh(),null);
  await b.readMarketHeatmap("KR");
  await b.requestMarketHeatmap("KR");
  assert.deepEqual(calls.map(r=>[r.path,r.method,r.auth]),[
    [SOURCE+"/contents/heatmap-kr.json?ref=market-heatmap","GET","Bearer owner-fixture"],
    [SOURCE+"/actions/workflows/market-heatmap.yml/dispatches","POST","Bearer owner-fixture"],
  ]);
});

test("setup makes two fixed read checks, does not dispatch, and never replaces a verified credential on failure",async()=>{
  let allow=true;
  const {calls,values}=setup((r,opts)=>{
    assert.equal(opts.redirect,"error");
    assert.equal(opts.credentials,"omit");
    if(r.path===DATA) return allow ? reply(oldWire) : reply({message:PAT},403);
    return reply(goodWorkflow);
  });
  await saveKrHeatmapCredential(OWNER,PAT);
  assert.equal(values.get(KEY),PAT);
  assert.deepEqual(calls.map(r=>r.path).sort(),[DATA,WORK].sort());
  assert.ok(calls.every(r=>r.method==="GET"));
  allow=false;
  await assert.rejects(saveKrHeatmapCredential(OWNER,PAT+"not_valid_here"),e=>!e.message.includes(PAT) && /읽지 못했어요/.test(e.message));
  assert.equal(values.get(KEY),PAT);
  assert.equal(clearKrHeatmapCredential(),true);
  assert.equal(krHeatmapCredential(OWNER),null);
});

test("configured owner uses fixed data and KR dispatch only on explicit action; US remains on old token",async()=>{
  let sent=false;
  const {calls}=setup(r=>{
    if(r.path===DATA) return reply(sent ? nextWire : oldWire);
    if(r.path===WORK+"/dispatches") {
      assert.deepEqual(JSON.parse(r.body),{ref:"main",inputs:{target:"kr"}});
      sent=true; return reply(null,204);
    }
    return reply(marketWires().US);
  },PAT);
  const b=board();
  await b.readMarketHeatmap("KR");
  await b.readMarketHeatmap("US");
  assert.equal(await b.requestMarketHeatmap("KR"),false);
  assert.equal(calls.length,2);
  const run=b.startKrHeatmapRefresh(oldWire);
  assert.equal(run,b.startKrHeatmapRefresh(oldWire));
  assert.equal((await run).collected_at,nextWire.collected_at);
  assert.equal(calls.filter(r=>r.method==="POST").length,1);
  assert.ok(calls.filter(r=>r.path===DATA || r.path.startsWith(WORK)).every(r=>r.auth==="Bearer "+PAT));
  assert.equal(calls.find(r=>r.path.includes("heatmap-us")).auth,"Bearer owner-fixture");
});

test("read and dispatch rejection stop the owner route rather than issuing another POST or falling back",async()=>{
  let dataFails=true;
  const {calls}=setup(r=>r.path===DATA && !dataFails ? reply(oldWire) : reply({message:PAT},403),PAT);
  const b=board();
  await assert.rejects(b.readMarketHeatmap("KR"),/읽지 못했어요/);
  await assert.rejects(b.startKrHeatmapRefresh(oldWire),/읽지 못했어요/);
  assert.equal(calls.filter(r=>r.method==="POST").length,0);
  dataFails=false;
  await assert.rejects(b.startKrHeatmapRefresh(oldWire),/쓰기 권한/);
  assert.equal(calls.filter(r=>r.method==="POST").length,1);
  assert.ok(calls.every(r=>r.path===DATA || r.path===WORK+"/dispatches"));
});

test("higher collection timestamp with an older trade date doesn't complete the refresh",async()=>{
  let sent=false;
  const older={...nextWire,trade_date:"2026-12-15"};
  const {calls}=setup(r=>{
    if(r.path===DATA) return reply(sent ? older : oldWire);
    sent=true; return reply(null,204);
  },PAT);
  await assert.rejects(board().startKrHeatmapRefresh(oldWire),/확인하지 못했어요/);
  assert.equal(calls.filter(r=>r.method==="POST").length,1);
});

test("family never selects the owner credential (including during an in-flight switch)",async()=>{
  const family={...OWNER,token:"family-fixture",share:true};
  const {calls}=setup(()=>reply(oldWire),PAT,true);
  assert.equal(krHeatmapCredential(family),null);
  await board(family).readMarketHeatmap("KR");
  assert.equal(board(family).startKrHeatmapRefresh(),null);
  assert.equal(await board(family).requestMarketHeatmap("KR"),false);
  await assert.rejects(saveKrHeatmapCredential(family,PAT));
  assert.deepEqual(calls.map(r=>[r.path,r.auth]),[[SOURCE+"/contents/heatmap-kr.json?ref=market-heatmap","Bearer family-fixture"]]);

  const switched=setup(()=>{globalThis.window.saFamily=true;return reply(oldWire);},PAT);
  await assert.rejects(board().readMarketHeatmap("KR"),/가족 보기/);
  assert.ok(switched.calls.every(r=>r.method==="GET"));
});
