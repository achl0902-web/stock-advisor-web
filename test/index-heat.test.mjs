import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { indexChart, indexMember, indexNames, indexObservation, indexPoint } from "../src/index-heat.js";
import { indexDemoTime } from "./fixtures/index-preview.mjs";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/index-heat-wire.json", import.meta.url)));
const time = Date.parse(indexDemoTime);
const input = () => ({ index_heatmap: structuredClone(fixture) });

test("검증된 네 지수 분모와 유효 종목 부호를 각각 독립 계산한다", () => {
  const payload = input();
  assert.equal(Object.keys(indexNames).length, 4);
  const expected = [
    ["nasdaq100", "나스닥 100", [1, 0, 1], [2, 3, 1], "equal_cell", "SIM01"],
    ["sp500", "S&P 500", [0, 1, 1], [2, 3, 1], "index_weight", "SIM01"],
    ["kospi200", "코스피 200", [1, 0, 1], [2, 3, 1], "reference_cap", "9SYN01.KS"],
    ["kosdaq150", "코스닥 150", [0, 1, 1], [2, 2, 0], "equal_cell", "9KQ001.KQ"],
  ];
  for (const [id, label, breadth, sizes, basis, chart] of expected) {
    const point = indexPoint(payload, id, time);
    assert.equal(point.label, label);
    assert.deepEqual(Object.values(point.counts), breadth);
    assert.deepEqual([point.eligible, point.total, point.excluded], sizes);
    assert.equal(point.basis, basis);
    assert.ok(point.rows.some(row => row.chart === chart));
    assert.ok(point.rows.some(row => row.chart === null));
  }
  assert.equal(indexPoint(payload, "nasdaq100", time).sectors.find(x => x.name === "미분류").rows.length, 1);
  assert.equal(indexPoint(payload, "kospi200", time).sectors.reduce((n,s) => n+s.cap, 0), 20);
});

test("별도 증권 클래스는 남기고 같은 증권·같은 지수 내 중복은 거절", () => {
  const payload = input(), us = payload.index_heatmap.indexes.sp500;
  const alternative = payload.index_heatmap.indexes.nasdaq100.rows.find(r => r.sym === "SHAR.B");
  us.rows.push({ ...alternative, name: us.rows.find(r=>r.sym==="SHAR.A").name });
  us.eligible++; us.membership.instrument_count++; us.counts.down++;
  assert.equal(indexPoint(payload, "sp500", time).rows.filter(row => row.sym.startsWith("SHAR.")).length, 2);
  assert.equal(indexPoint(payload, "nasdaq100", time).rows.filter(row => row.sym === "SIM01").length, 1);
  us.rows[2] = { ...us.rows[2], sym: us.rows[0].sym, listing: us.rows[0].listing };
  assert.equal(indexPoint(payload, "sp500", time), null);
});

test("가입 상태·거래일·출처·시장·숫자가 잘못되면 지도를 보류", () => {
  for (const mutate of [
    r => r.membership.completeness = "proxy", r => r.membership.effective_date = "2026-12-17",
    r => r.trade_date = "2026-12-17", r => r.previous_trade_date = r.trade_date,
    r => r.as_of = "2026-12-16T03:00:01Z", r => r.quality = "verified_close", r => r.delay_s = null,
    r => r.source_url = "javascript:alert(1)", r => r.membership.source_url = "http://example.invalid/",
    r => r.rows[0].listing = "XKOS", r => r.rows[0].market = "US", r => r.rows[0].sym = "1234",
    r => r.rows[0].chg_pct = null, r => r.rows[0].weight = 0, r => r.counts.flat = 1,
    r => r.eligible++, r => r.excluded++, r => r.rows[1].id = r.rows[0].id,
  ]) {
    const payload = input();
    mutate(payload.index_heatmap.indexes.kospi200);
    assert.equal(indexPoint(payload, "kospi200", time), null, String(mutate));
    assert.ok(indexPoint(payload, "kosdaq150", time));
  }
  const payload = input();
  payload.index_heatmap.indexes.kosdaq150.rows[0].chart_ref = "9KQ001.KS";
  assert.equal(indexPoint(payload, "kosdaq150", time).rows.find(r=>r.sym==="9KQ001").chart, null);
});

test("지수 구성 효력·이전 종가·장중/마감 관측·제공 지연은 별도 의미", () => {
  const payload = input(), kr = payload.index_heatmap.indexes.kospi200;
  kr.delay_s = 900; kr.as_of = "2026-12-16T02:44:55Z";
  const live = indexPoint(payload, "kospi200", time), close = indexPoint(payload, "sp500", time);
  assert.equal(live.effective, "2026-12-01");
  assert.equal(live.previous, "2026-12-15");
  assert.deepEqual(indexObservation(live, time), {
    timestamp: "2026-12-16 11:44 KST", session: "정규장 장중 관측", age: "15분 전", delay: "15분 지연",
  });
  assert.match(indexObservation(close, time).timestamp, /2026-12-15 16:00 ET/);
  assert.equal(indexObservation(close, time).session, "정규장 마감 검증");
  assert.equal(indexObservation(live, time + 600_000).session, "이전 장중 관측");
  assert.equal(indexPoint({}, "nasdaq100", time), null);
});


test("국내 원본에 차트가 없을 때 동일 코드·시장·허용된 기존 문서만 선택한다", () => {
  const raw = {id:"KR/XKRX/test/KRW",market:"KR",listing:"XKRX",sym:"000123",name:"합성 코드"};
  const item = {kind:"heat",country:"KR",sym:"000123.KS",col:"heatbars",doc:"kr-2"};
  const parsed = indexMember(raw,"kospi200");
  const files = new Map([["heatbars--kr-2.json","blob"]]);
  const resolve = (r=parsed,v=item,f=files,country="KR") => indexChart(r,country,new Map([["000123.KS",v]]),f);
  assert.equal(resolve(),"000123.KS");
  assert.equal(resolve(parsed,item,null),null,"the staging candidate cannot infer charts");
  assert.equal(resolve(parsed,item,new Map()),null,"no published archive");
  assert.equal(resolve(parsed,item,files,"US"),null);
  for(const bad of [
    {...item,sym:"000125.KS"},{...item,sym:"000123.KQ"},{...item,country:"US"},{...item,kind:"macro"},
    {...item,col:"bars"},{...item,doc:123},{...item,doc:"../kr-2"},
  ]) assert.equal(resolve(parsed,bad),null);
  for(const explicit of [null,"000123.KQ","000125.KS"]) {
    assert.equal(resolve(indexMember({...raw,chart_ref:explicit},"kospi200")),null);
  }
  assert.equal(resolve(indexMember({...raw,sym:"00A123"},"kospi200")),null);
  assert.equal(indexMember(raw,"kosdaq150").localChart,null,"mixed KRX venue does not imply KOSDAQ");
  const q=indexMember({...raw,listing:"XKOS"},"kosdaq150");
  assert.equal(q.localChart,"000123.KQ");
  assert.equal(resolve(q),null,"an existing KOSPI chart cannot satisfy a KOSDAQ constituent");
  const qWatch = {...item,sym:"000123.KQ",kind:"watch",col:"bars",doc:"kq-1"};
  const recent = new Map([["barsrecent--kq-1.json","actual-archive-on-tree"]]);
  assert.equal(indexChart(q,"KR",new Map([[qWatch.sym,qWatch]]),recent),"000123.KQ");
});
