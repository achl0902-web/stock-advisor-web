import test from "node:test";
import assert from "node:assert/strict";
import { readKrMarketIndex, verifiedKrMarketRows } from "../src/index-market-kr.js";
import { krMarketFixture, MOCK_HEAD, REGION, WHEN, DUE } from "./fixtures/kr-market-feed.mjs";
const cfg={owner:"achl0902-web",repo:"stock-advisor",token:"SYNTHETIC_FAMILY"};
const now=Date.parse(WHEN), reader=wire=>verifiedKrMarketRows(wire,now,new Map());
test("KR market-only envelope requires exact complete benchmark set and common clocks, rejects account fields",()=>{
  assert.deepEqual(reader(krMarketFixture()).map(r=>r.point.total),[200,150]);
  for(const mutate of [
    w=>w.indexes.sp500={},
    w=>w.indexes.kospi200.rows[0].accounts={},
    w=>w.indexes.kospi200.holdings=[],
    w=>w.indexes.kospi200.rows[0].quote.kis_app_secret="SYNTHETIC-CANARY",
    w=>w.indexes.kospi200.rows[0].quote.last=1000,
    w=>{for(const r of Object.values(w.indexes)) r.cohort.valid_until="2026-12-16T03:09:01.000Z";},
    w=>{for(const r of Object.values(w.indexes)) r.cohort.received_from="2026-12-16T02:59:39.000Z";},
    w=>{for(const r of Object.values(w.indexes)) r.cohort.source_session="regular_close";},
    w=>w.indexes.kosdaq150.cohort.valid_until="2026-12-16T03:01:00.000Z",
    w=>w.indexes.kosdaq150.cohort.received_to="2026-12-16T03:00:00.750Z",
    w=>w.indexes.kosdaq150.rows[0].market="US",
    w=>{w.indexes.kosdaq150.rows.pop(); w.indexes.kosdaq150.eligible--;w.indexes.kosdaq150.excluded++;},
  ]) {
    const w=krMarketFixture(); mutate(w);
    assert.deepEqual(reader(w),[]);
  }
  assert.deepEqual(verifiedKrMarketRows(krMarketFixture(),Date.parse(DUE),new Map()),[]);
});

test("KR reader never follows redirects, checks fixed private repo+immutable ref, and bounds bytes before parse",async()=>{
  const calls=[];
  const ctrl=new AbortController();
  let mode="oversize";
  const fetcher=async(url,init)=>{
    calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"error");
    assert.equal(init.headers.Authorization,"Bearer SYNTHETIC_FAMILY");
    assert.equal(init.credentials,"omit");
    if(url.endsWith("/branches/market-index-kr"))
      return Response.json({name:"market-index-kr",commit:{sha:MOCK_HEAD}});
    if(url.endsWith("/contents/index-heatmap-kr.json?ref="+MOCK_HEAD))
      return mode==="oversize" ? new Response("한".repeat(180_000)) : Response.json(krMarketFixture());
    return Response.json({private:mode!=="public",visibility:mode==="public"?"public":"private",full_name:REGION.slice(7)});
  };
  assert.equal(await readKrMarketIndex({...cfg,repo:"different"},()=>true,ctrl.signal,fetcher),null);
  assert.equal(await readKrMarketIndex(cfg,()=>false,ctrl.signal,fetcher),null);
  assert.equal(calls.length,0);
  assert.equal(await readKrMarketIndex(cfg,()=>true,ctrl.signal,fetcher),null);
  assert.equal(calls.length,3);
  mode="public";calls.length=0;
  assert.equal(await readKrMarketIndex(cfg,()=>true,ctrl.signal,fetcher),null);
  assert.deepEqual(calls,["https://api.github.com"+REGION]);
  mode="ok";calls.length=0;
  assert.equal(reader(await readKrMarketIndex(cfg,()=>true,ctrl.signal,fetcher)).length,2);
  assert.equal(calls.at(-1),"https://api.github.com"+REGION+"/contents/index-heatmap-kr.json?ref="+MOCK_HEAD);
});
