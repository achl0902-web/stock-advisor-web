import test from "node:test";
import assert from "node:assert/strict";
import {validRows,period,presetStart,chart} from "../assets/etf-performance.js";
const rows=[["2026-01-02",100,100],["2026-01-05",110,105],["2026-01-06",99,100]];
test("same start and end, no lookahead, signed excess and relative return",()=>{
 const r=period(rows,"2026-01-03","2026-01-06");
 assert.equal(r.first,"2026-01-05");assert.equal(r.last,"2026-01-06");
 assert.ok(Math.abs(r.a+10)<1e-10);assert.ok(Math.abs(r.b-(100/105-1)*100)<1e-10);
 assert.equal(r.points[0].a,0);assert.equal(r.points[0].b,0);
 assert.equal(period(rows,"2026-01-03","2026-01-05"),null);
 assert.match(chart(r.points),/stroke-dasharray/);
});
test("reject incorrect basis or duplicated dates",()=>{
 const p={schema:1,currency:"KRW",basis:"vendor_adjusted_market_close",active:"426020",passive:"360750",rows};
 assert.equal(validRows(p).length,3);
 assert.deepEqual(validRows({...p,basis:"raw"}),[]);
 assert.deepEqual(validRows({...p,rows:[rows[0],rows[0]]}),[]);
 assert.equal(presetStart("2026-01-02",7),"2025-12-26");
});
