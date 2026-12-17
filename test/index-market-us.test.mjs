import test from "node:test";
import assert from "node:assert/strict";
import { readUsMarketIndex, verifiedUsMarketRows } from "../src/index-market-kr.js";
import { usMarketFixture, US_WHEN } from "./fixtures/us-market-feed.mjs";
const cfg={owner:"achl0902-web",repo:"stock-advisor",token:"CANARY"};
test("US uses only fixed private ref for personal and family modes",async()=>{
  const calls=[],signal=new AbortController().signal;
  const sha="a".repeat(40);
  const fetcher=async(url,init)=>{
    calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"error");
    if(url.endsWith("/branches/market-index-us"))return Response.json({name:"market-index-us",commit:{sha}});
    if(url.endsWith("/contents/index-heatmap-us.json?ref="+sha))return Response.json({schema:2,indexes:{}});
    return Response.json({private:true,visibility:"private",full_name:"achl0902-web/stock-advisor"});
  };
  assert.deepEqual(await readUsMarketIndex({...cfg,share:true},()=>true,signal,fetcher),{schema:2,indexes:{}});
  assert.equal(calls.length,3);
  calls.length=0;
  assert.deepEqual(await readUsMarketIndex(cfg,()=>true,signal,fetcher),{schema:2,indexes:{}});
  assert.equal(calls.length,3);
  assert.deepEqual(verifiedUsMarketRows({schema:2,indexes:{}},Date.now(),new Map()),[]);
});

test("complete 518-listing US wire is accepted, overlap disagreement and expiry are rejected",()=>{
  const w=usMarketFixture(), now=Date.parse(US_WHEN);
  const rows=verifiedUsMarketRows(w,now,new Map());
  assert.deepEqual(rows.map(r=>r.point.total),[503,101]);
  assert.deepEqual(verifiedUsMarketRows(w,Date.parse("2026-12-16T15:05:00Z"),new Map()),[]);
  w.indexes.nasdaq100.rows[0].quote.change_pct=9;
  assert.deepEqual(verifiedUsMarketRows(w,now,new Map()),[]);
});

test("family US reader keeps the existing repository and private visibility boundary",async()=>{
  const calls=[],signal=new AbortController().signal;
  const fetcher=async(url,init)=>{
    calls.push(url);
    assert.equal(init.method,"GET");
    assert.equal(init.credentials,"omit");
    return Response.json({private:false,visibility:"public",full_name:"achl0902-web/stock-advisor"});
  };
  assert.equal(await readUsMarketIndex({...cfg,share:true,repo:"unrelated"},()=>true,signal,fetcher),null);
  assert.deepEqual(calls,[]);
  assert.equal(await readUsMarketIndex({...cfg,share:true},()=>true,signal,fetcher),null);
  assert.deepEqual(calls,["https://api.github.com/repos/achl0902-web/stock-advisor"]);
});
