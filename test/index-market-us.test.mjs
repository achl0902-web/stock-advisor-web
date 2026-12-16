import test from "node:test";
import assert from "node:assert/strict";
import { readUsMarketIndex, verifiedUsMarketRows } from "../src/index-market-kr.js";
const cfg={owner:"achl0902-web",repo:"stock-advisor",token:"CANARY"};
test("US uses only fixed private ref and rejects shared mode",async()=>{
  const calls=[],signal=new AbortController().signal;
  const sha="a".repeat(40);
  const fetcher=async(url,init)=>{
    calls.push(url);assert.equal(init.method,"GET");assert.equal(init.redirect,"error");
    if(url.endsWith("/branches/market-index-us"))return Response.json({name:"market-index-us",commit:{sha}});
    if(url.endsWith("/contents/index-heatmap-us.json?ref="+sha))return Response.json({schema:2,indexes:{}});
    return Response.json({private:true,visibility:"private",full_name:"achl0902-web/stock-advisor"});
  };
  assert.equal(await readUsMarketIndex({...cfg,share:true},()=>true,signal,fetcher),null);
  assert.equal(calls.length,0);
  assert.deepEqual(await readUsMarketIndex(cfg,()=>true,signal,fetcher),{schema:2,indexes:{}});
  assert.equal(calls.length,3);
  assert.deepEqual(verifiedUsMarketRows({schema:2,indexes:{}},Date.now(),new Map()),[]);
});
