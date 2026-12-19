import assert from "node:assert/strict";
import test from "node:test";
import { freshness, regularMarketSession, shouldRequest } from "../src/market-heatmap.js";
import { calendarFixture, holidayWires, marketWires } from "./fixtures/market-heatmap.mjs";

test("확인된 휴장일에는 이전 종가를 유지하고 자동 수집을 요청하지 않는다", () => {
  for (const date of ["2026-12-25", "2027-01-01"]) {
    const wires = holidayWires(date);
    for (const [market, hour] of [["KR", "01:00"], ["US", "16:00"]]) {
      const now = Date.parse(date + "T" + hour + ":00Z"), wire = wires[market];
      assert.deepEqual(regularMarketSession(wire, now), { state: "holiday", date });
      assert.equal(shouldRequest(wire, now), false);
      assert.match(freshness(wire, now).text, /종가 기준 · 휴장$/);
    }
  }
});

test("정규장 판단은 달력의 개장·조기 폐장 경계를 따른다", () => {
  const us = marketWires({
    us: { collectedAt: "2026-12-23T21:20:30Z", tradeDate: "2026-12-23",
      regularCalendar: calendarFixture("US", "2026-12-23", "2026-12-25", ["2026-12-23", ["2026-12-24", "13:00"]]) },
  }).US;
  for (const [clock, open] of [["14:29:59", false], ["14:30:00", true], ["17:59:59", true], ["18:00:00", false]]) {
    const now = Date.parse("2026-12-24T" + clock + "Z");
    assert.equal(regularMarketSession(us, now).state, open ? "open" : "closed");
    assert.equal(shouldRequest(us, now), open);
    assert.match(freshness(us, now).text, open ? /오늘 장중 자료 미수신/ : /종가 기준 · 장 마감/);
  }
});

test("달력 근거 누락·유효 범위 경과·오염·시세 수집 세션 모순은 휴장이나 지연으로 단정하지 않는다", () => {
  const now = Date.parse("2026-12-17T01:00:00Z");
  for (const mutation of [
    wire => delete wire.regular_calendar,
    wire => wire.regular_calendar.through = "2026-12-16",
    wire => wire.regular_calendar.through = "2026-12-99",
    wire => wire.regular_calendar.sessions = [],
    wire => wire.regular_calendar.sessions["2026-12-17"].close = "2026-12-17T15:30:00",
    wire => wire.regular_calendar.sessions["2026-12-17"].open = "2026-12-17T20:00:00Z",
    wire => wire.regular_calendar.sessions["2026-12-17"].close = "2026-12-17T08:59:00+09:00",
    wire => wire.session = "open",
  ]) {
    const wire = marketWires().KR;
    mutation(wire);
    assert.equal(regularMarketSession(wire, now).state, "unknown", String(mutation));
    assert.equal(shouldRequest(wire, now), false, String(mutation));
    assert.match(freshness(wire, now).text, /현재 장 상태 미확인$/);
    assert.doesNotMatch(freshness(wire, now).text, /오늘 장중 자료 미수신|장중 ·|휴장/);
  }
});

test("확인된 현재 장중 자료는 기존 10분 경계에서 갱신을 요청한다", () => {
  const wire = marketWires({ kr: { collectedAt: "2026-12-17T00:55:00Z", tradeDate: "2026-12-17", session: "open" } }).KR;
  const boundary = Date.parse("2026-12-17T01:05:00Z");
  assert.equal(freshness(wire, boundary).state, "live");
  assert.equal(shouldRequest(wire, boundary), false);
  assert.equal(freshness(wire, boundary + 1).state, "delayed");
  assert.equal(shouldRequest(wire, boundary + 1), true);
  assert.equal(freshness(wire, Date.parse("2026-12-17T00:54:59Z")).state, "unknown");
});


test("잘못된 수집 시각·시장·거래일은 직접 들어와도 오류나 장중 경고가 아닌 미확인이다", () => {
  const now = Date.parse("2026-12-17T01:00:00Z"), wire = marketWires().KR;
  for (const bad of [null, { ...wire, collected_at: "invalid" }, { ...wire, market: "unknown" },
    { ...wire, trade_date: 20261217 }]) {
    assert.deepEqual(freshness(bad, now), { state: "unknown", text: "자료 기준 시각·현재 장 상태 미확인" });
    assert.equal(shouldRequest(bad, now), false);
  }
});
