import assert from "node:assert/strict";
import test from "node:test";
import { priceGap, isNewGapObservation } from "../src/price-gap.js";

const dated = {
  kind: "watch", sym: "SYN-A.KS", last: 9300,
  watch: { code: "SYN-A", date: "2026-12-16" },
  lines: [
    { price: 9400, label: "참고선", reference_only: true },
    { price: 10000, label: "관심가", op: ">=" },
    { price: 12000, label: "더 먼 선" },
  ],
};

test("가격선 간격은 동일 종목의 날짜가 있는 원래 가격과 실선만 쓴다", () => {
  const before = priceGap(dated);
  const after = priceGap({ ...dated, last: 9800, extended: { last: 10010 }, watch: {...dated.watch, date:"2026-12-17"} });
  assert.equal(before.distance.toFixed(2), "7.53");
  assert.equal(after.distance.toFixed(2), "2.04");
  assert.equal(after.last, 9800);
  assert.equal(isNewGapObservation(before, after), true);
  for (const changed of [{label:"새 가격선"}, {price:9800}, {op:"<="}, {sym:"SYN-B.KS"}, {date:before.date}, {last:before.last}]) {
    assert.equal(isNewGapObservation(before,{...after,...changed}), false);
  }
  assert.equal(isNewGapObservation(after,before), false);
  assert.equal(isNewGapObservation(null,after), false);
});

test("지연·결측·다른 날짜/세션·참고선은 간격으로 표시하지 않는다", () => {
  assert.equal(priceGap(dated,{stale_quotes:[{sym:"SYN-A"}]}),null);
  assert.equal(priceGap(dated,{errors:["SYN-A.KS"]}),null);
  assert.equal(priceGap({...dated,last:null}),null);
  assert.equal(priceGap({...dated,watch:{...dated.watch,date:"2026-02-30"}}),null);
  assert.equal(priceGap({...dated,watch:{...dated.watch,date:"2026-12-16T02:00:00Z"}}),null);
  assert.equal(priceGap({...dated,lines:[dated.lines[0]]}),null);
  assert.equal(priceGap({...dated,kind:"heat"}),null);
  assert.ok(priceGap(dated,{stale_quotes:[{sym:"OTHER"}]}));
  assert.equal(priceGap({...dated,last:10100}).distance.toFixed(2),"-0.99");
});

test("가격일과 만료는 stale_quotes가 비어 있어도 검사한다", () => {
  const key = "SYN-A.KS", deadline = "2026-12-17T06:30:00Z", before = Date.parse(deadline) - 1;
  const snapshot = {required_quotes:{[key]:"2026-12-16"},quote_valid_until:{[key]:deadline}};
  assert.ok(priceGap(dated,snapshot,before));
  assert.equal(priceGap(dated,snapshot,before+1), null);
  assert.equal(priceGap(dated,{...snapshot,required_quotes:{[key]:"2026-12-17"}},before),null);
  assert.equal(priceGap(dated,{required_quotes:snapshot.required_quotes},before),null);
});
