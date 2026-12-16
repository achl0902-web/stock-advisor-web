import assert from "node:assert/strict";
import test from "node:test";
import { heatChange, heatSample, heatStocks, breadth } from "../src/heatmap.js";
import { addHeatmap, heatTime } from "./fixtures/heatmap.mjs";

const snapshot = state => addHeatmap({ "market--snapshot.json": {} }, state);
const time = Date.parse(heatTime);

test("면적은 시총 합계, 섹터 등락은 단순평균, 분포는 원시 종목 수", () => {
  const input = snapshot();
  for (const [market, count, expected] of [["us", 9, [18, 3, 19]], ["kr", 12, [11, 2, 19]]]) {
    const sample = heatSample(input, market, time);
    assert.equal(sample.sectors.length, count);
    assert.deepEqual(Object.values(sample.counts), expected);
    for (const key of ["up", "flat", "down"]) {
      assert.equal(sample.sectors.reduce((sum, s) => sum + s.counts[key], 0), sample.counts[key]);
    }
    assert.ok(sample.sectors.every((s, i, list) => !i || list[i - 1].change >= s.change));
  }
  const { sectors } = heatSample(input, "us", time);
  const semi = sectors.find(s => s.name === "반도체");
  assert.equal(semi.change, 2.2);
  assert.equal(semi.cap, 9500e9);
  assert.deepEqual(semi.counts, { down: 2, flat: 0, up: 9 });
  const care = sectors.find(s => s.name === "헬스케어");
  assert.equal(heatChange(care.change), "+0.0049%");
  assert.deepEqual(care.counts, { down: 1, flat: 0, up: 3 });
  const utility = sectors.find(s => s.name === "유틸리티");
  assert.equal(utility.rows[0].chg, -0);
  assert.equal(heatChange(utility.change), "−0.0040%");
  assert.equal(utility.counts.down, 1);
});

test("미확인과 보합은 다르며 부호는 표시용 반올림 전 기준", () => {
  const raw = [null, undefined, "0", NaN, Infinity, 0, -0, -.00001, +.00001];
  assert.deepEqual(breadth(raw.map(chg_raw => ({ chg_raw }))), { down: 1, flat: 2, up: 1 });
  assert.equal(heatChange(null), "미확인");
  assert.equal(heatChange(-0), "0.00%");
  const input = snapshot();
  for (const row of input.heat_meta.us.rows) row.sector = " ";
  const [unclassified] = heatSample(input, "us", time).sectors;
  assert.equal(unclassified.name, "미분류");
  assert.equal(unclassified.rows.length, 40);
});

test("일부 누락과 유효 표본이 전혀 없는 섹터는 분모에 따라 표시하고 0%로 만들지 않는다", () => {
  const input = snapshot("partial"), us = input.heat_meta.us;
  us.excluded[0].sector = "누락";
  const sample = heatSample(input, "us", time);
  assert.deepEqual(Object.values(sample.counts), [14, 3, 18]);
  assert.equal(sample.total, 40);
  assert.equal(sample.valid, 35);
  const empty = sample.sectors.at(-1);
  assert.equal(empty.name, "누락");
  assert.equal(empty.total, 1);
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.change, null);
  assert.equal(empty.cap, 0);
});

test("직전 종가 대체와 클라이언트의 게시 유효 시각 경과를 모두 이전 종가로 구분", () => {
  const delayed = heatSample(snapshot("stale"), "us", time);
  assert.equal(delayed.stale, true);
  assert.equal(delayed.date, "2026-11-30");
  assert.equal(delayed.expected, "2026-12-01");
  const input = snapshot();
  const deadline = Date.parse(input.heat_meta.us.valid_until);
  assert.equal(heatSample(input, "us", deadline - 1).stale, false);
  assert.equal(heatSample(input, "us", deadline).stale, true);
  input.heat_meta.us.valid_until = null;
  assert.equal(heatSample(input, "us", time).stale, true);
});

test("오염된 시장·기간·표본·분모를 억지로 재집계하지 않는다", () => {
  const base = snapshot("partial");
  for (const mutate of [
    m => m.valid++, m => m.expected_valid = 0, m => m.total++, m => m.status = "ok",
    m => m.method = "cap", m => m.scope = "full", m => m.source = "untrusted",
    m => m.date = "2026-02-30", m => m.prev_date = m.date, m => m.expected_date = m.prev_date,
    m => m.rows[0].date = m.prev_date, m => m.rows[0].prev_date = m.date,
    m => m.rows[0].sym = "999000.KQ", m => m.rows[0].doc = "kr-0",
    m => m.rows[0].chg_raw = null, m => m.rows[0].chg_raw = -100, m => m.rows[0].chg_raw = NaN,
    m => m.rows[0].cap = 0, m => m.rows[0].last = -1, m => m.rows[0].change_unavailable = true,
    m => m.rows[0] = null, m => m.rows[0] = m.rows[1], m => m.excluded[0] = m.rows[0],
    m => m.excluded[0] = m.excluded[1], m => m.rows = null, m => m.excluded = null,
  ]) {
    const us = structuredClone(base.heat_meta.us);
    mutate(us);
    assert.equal(heatSample({ heat_meta: { us } }, "us", time), null, String(mutate));
  }
});

test("기존 종목별 시세와 종가 집계를 독립 보존", () => {
  for (const state of ["unavailable", "legacy"]) {
    const input = snapshot(state);
    assert.equal(heatSample(input, "us", time), null);
    assert.equal(heatStocks(input, "us").length, 40);
    if (state === "legacy") assert.equal(heatStocks(input, "us")[0].date, null);
  }
  const input = snapshot();
  input.heat_kr = [null, { sym: "empty" }, input.heat_kr[0], input.heat_kr[0]];
  assert.equal(heatStocks(input, "kr").length, 1);
  assert.equal(heatSample(input, "kr", time).valid, 32);
  assert.deepEqual(heatStocks({}, "us"), []);
  assert.equal(heatSample({}, "us", time), null);
});
