import test from "node:test";
import assert from "node:assert/strict";
import { readKrMarketIndex, verifiedKrMarketRows } from "../src/index-market-kr.js";
import { krMarketFixture, markUndatedReferenceCapitalization, markAfterRegularClose, AFTER_VIEW_TIME, AFTER_VIEW_END, MOCK_HEAD, REGION, WHEN, DUE } from "./fixtures/kr-market-feed.mjs";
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


test("KIS master reference amount may have an explicitly unknown date without changing the price observation",()=>{
  const old=reader(krMarketFixture());
  const points=reader(markUndatedReferenceCapitalization(krMarketFixture()));
  assert.equal(points.length,2);
  for (const [i,{point}] of points.entries()) {
    assert.equal(point.basis,"reference_cap");
    assert.equal(point.capitalization.effective,null);
    assert.equal(point.capitalization.dateBasis,"provider_reference_date_unknown");
    assert.equal(point.capitalization.observedAt,Date.parse("2026-12-16T02:59:40Z"));
    assert.equal(old[i].point.capitalization.effective,"2026-12-15");
    assert.deepEqual(point.counts,old[i].point.counts);
    assert.equal(point.previous,null);
    assert.equal(point.sourceAt,null);
    assert.equal(point.sourceSession,null);
  }

  for (const mutate of [
    r=>delete r.capitalization.basis,
    r=>delete r.capitalization.observed_at,
    r=>r.capitalization.effective_date="2026-12-15",
    r=>r.capitalization.provider="Unverified provider",
    r=>r.capitalization.source_url="https://new.real.download.dws.co.kr.invalid/common/master/",
    r=>r.capitalization.source_url="https://new.real.download.dws.co.kr/common/master/?different=1",
    r=>r.capitalization.observed_at="2026-12-16T03:00:01.001Z",
    r=>r.capitalization.observed_at="2026-02-30T00:00:00Z",
    r=>r.capitalization.observed_at="",
    r=>r.capitalization.previous_date=null,
    r=>r.weight_basis="equal_cell",
  ]) {
    const w=markUndatedReferenceCapitalization(krMarketFixture());mutate(w.indexes.kospi200);
    assert.deepEqual(reader(w),[]);
  }

  // A numerical daily value/assumed regular-close clock is not final-day proof.
  const noClose=markUndatedReferenceCapitalization(krMarketFixture());
  for (const index of Object.values(noClose.indexes)) {
    index.cohort.source_session="regular_close";
    index.cohort.source_as_of="2026-12-16T02:59:40Z";
    index.return_basis="verified_previous_close";
    index.previous_trade_date="2026-12-15";
  }
  assert.deepEqual(reader(noClose),[]);
});

test("December 16 after-close hold is dated historical only, not a relaxation of live validity",()=>{
  const base=()=>markAfterRegularClose(markUndatedReferenceCapitalization(krMarketFixture()));
  const view=Date.parse(AFTER_VIEW_TIME), cutoff=Date.parse(AFTER_VIEW_END), liveExpiry=Date.parse("2026-12-16T08:17:00Z");
  const see=(wire,at=view)=>verifiedKrMarketRows(wire,at,new Map());
  const rows=see(base());
  assert.deepEqual(rows.map(r=>r.point.total),[200,150]);
  for(const row of rows) {
    assert.equal(row.until,liveExpiry);
    assert.equal(row.viewUntil,cutoff);
    assert.equal(row.point.receiptContext,"after_regular_close");
    assert.equal(row.point.sourceSession,null);assert.equal(row.point.sourceAt,null);
    assert.equal(row.point.previous,null);assert.equal(row.point.delay,null);
  }
  assert.equal(see(base(),Date.parse("2026-12-16T08:16:00Z")).length,2);
  assert.equal(see(base(),cutoff-1).length,2);
  assert.deepEqual(see(base(),cutoff),[]);
  assert.deepEqual(see(base(),Date.parse("2026-12-16T08:15:10Z")),[]);
  assert.deepEqual(see(krMarketFixture(),Date.parse(DUE)),[]);

  const both=(wire,change)=>Object.values(wire.indexes).forEach(row=>Object.assign(row.cohort,change));
  for(const mutate of [
    w=>{for(const r of Object.values(w.indexes)){delete r.cohort.receipt_context;delete r.cohort.regular_close_at;delete r.cohort.view_until;}},
    w=>delete w.indexes.kosdaq150.cohort.receipt_context,
    w=>delete w.indexes.kosdaq150.cohort.view_until,
    w=>both(w,{receipt_context:"official_close"}),
    w=>both(w,{regular_close_at:"2026-12-16T06:29:00Z"}),
    w=>both(w,{view_until:"2026-12-17T00:00:01Z"}),
    w=>both(w,{received_from:"2026-12-16T06:30:00Z",received_to:"2026-12-16T06:30:12Z",valid_until:"2026-12-16T06:32:00Z"}),
    w=>both(w,{valid_until:"2026-12-16T08:17:00.001Z"}),
    w=>both(w,{received_to:"2026-12-16T08:15:20.001Z"}),
    w=>both(w,{received_from:"2026-12-16T10:59:40Z",received_to:"2026-12-16T10:59:55Z",valid_until:"2026-12-16T11:00:01Z"}),
    w=>both(w,{source_session:"regular_close"}),
    w=>both(w,{source_as_of:"2026-12-16T06:30:00Z"}),
    w=>w.indexes.kospi200.previous_trade_date="2026-12-15",
    w=>w.indexes.kospi200.cohort.received_to="2026-12-16T08:15:13Z",
    w=>w.indexes.kospi200.trade_date="2026-12-15",
  ]) {
    const w=base();mutate(w);
    assert.deepEqual(see(w,cutoff-1),[]);
  }
  const spoofedDay=krMarketFixture();both(spoofedDay,{view_until:AFTER_VIEW_END});
  assert.deepEqual(see(spoofedDay,now),[]);
});
