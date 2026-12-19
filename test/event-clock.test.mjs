import assert from "node:assert/strict";
import test from "node:test";
import { eventLocalClock, eventClockDetails } from "../assets/event-clock.js";

const bls = (date, time, extra = {}) => ({
  date, time, status: "scheduled", url:"https://www.bls.gov/schedule/news_release/bls.ics", ...extra,
});
const issuer = (source_at, source_timezone, extra = {}) =>
  bls("2026-12-18", "04:30", {url:"https://example.com/issuer", source_at, source_timezone, ...extra});

test("BLS 공식 일정의 같은 순간을 서머타임과 날짜 경계까지 구분한다", () => {
  assert.equal(eventLocalClock(bls("2026-12-18", "22:30"))?.label, "2026-12-18 08:30 GMT-5");
  assert.equal(eventLocalClock(bls("2026-06-18", "21:30"))?.label, "2026-06-18 08:30 GMT-4");
  assert.equal(eventLocalClock(bls("2026-12-18", "04:30"))?.label, "2026-12-17 14:30 GMT-5");
  assert.match(eventClockDetails(bls("2026-12-18", "22:30"), {sourceLink:true}), /22:30 KST.*현지시간[\s\S]*08:30 GMT-5 · America\/New_York[\s\S]*bls\.ics/);
});

test("출처 IANA와 오프셋 timestamp가 게시된 같은 순간일 때만 현지시각을 추가한다", () => {
  const valid = issuer("2026-12-17T19:30:00Z", "Europe/London");
  assert.match(eventLocalClock(valid)?.label, /^2026-12-17 19:30 GMT(?:\+0)?$/);
  for (const x of [
    issuer("2026-12-17T19:30:00", "Europe/London"),
    issuer("2026-12-17T19:31:00Z", "Europe/London"),
    issuer("2026-12-17T19:30:00Z", "ET"),
    issuer("2026-12-17T19:30:00Z", "America/Unknown"),
    issuer(undefined, "Europe/London"),
    issuer(valid.source_at, valid.source_timezone, {url:"https://bls.gov@evil.test/schedule/news_release/bls.ics"}),
    bls("2026-12-18", "22:30", {url:"https://www.bls.gov.bad.test/schedule/news_release/bls.ics"}),
    bls("2026-12-18", "22:30", {url:"https://www.bls.gov/"}),
    bls("2026-12-18", "22:30", {source_at:"2026-12-18T13:30Z",source_timezone:"Europe/London"}),
  ]) assert.equal(eventLocalClock(x), null);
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
