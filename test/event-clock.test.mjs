import assert from "node:assert/strict";
import test from "node:test";
import { eventLocalClock, eventClockDetails } from "../assets/event-clock.js";

const bls = (date, time, extra = {}) => ({
  date, time, status: "scheduled", url:"https://www.bls.gov/schedule/news_release/bls.ics", ...extra,
});

test("BLS 공식 일정의 같은 순간을 서머타임과 날짜 경계까지 구분한다", () => {
  assert.equal(eventLocalClock(bls("2026-12-18", "22:30"))?.label, "2026-12-18 08:30 GMT-5");
  assert.equal(eventLocalClock(bls("2026-06-18", "21:30"))?.label, "2026-06-18 08:30 GMT-4");
  assert.equal(eventLocalClock(bls("2026-12-18", "04:30"))?.label, "2026-12-17 14:30 GMT-5");
  assert.match(eventClockDetails(bls("2026-12-18", "22:30"), {sourceLink:true}), /22:30 KST.*현지시간[\s\S]*08:30 GMT-5 · America\/New_York[\s\S]*bls\.ics/);
});

test("BLS 공식 일정 주소가 아니면 현지시각을 붙이지 않는다", () => {
  for (const url of ["https://example.com/issuer", "https://www.bls.gov.bad.test/schedule/news_release/bls.ics",
    "https://bls.gov@evil.test/schedule/news_release/bls.ics", "https://www.bls.gov/"])
    assert.equal(eventLocalClock(bls("2026-12-18", "22:30", { url })), null);
});

test("날짜만, 미정, 잠정, 갱신 실패, 여러 날 일정은 시각·날짜를 지어내지 않는다", () => {
  for (const x of [
    bls("2026-12-18", null, {date_zone:"America/New_York"}),
    bls("2026-12-18", "24:00"),
    bls("2026-02-30", "22:30"),
    bls("2026-12-18", "22:30", {status:"tentative"}),
    bls("2026-12-18", "22:30", {stale:true}),
    bls("2026-12-18", "22:30", {end_date:"2026-12-20"}),
    {date:"2026-12-18", time:"22:30", status:"scheduled", date_zone:"America/New_York"},
  ]) assert.equal(eventClockDetails(x), "");
});
