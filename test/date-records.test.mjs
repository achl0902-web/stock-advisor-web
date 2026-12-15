import test from "node:test";
import assert from "node:assert/strict";
import { isDay, kstDay, shiftDay, shiftMonth, monthDays, indexedDay, runsForDay, ledgerDay, eventsForDay, scheduleStatus, regimeForecast } from "../assets/date-records.js";

test("달력은 윤년·월말·자정에서 날짜를 바꾸고, 시간 없는 자료에는 임의 시차를 적용하지 않는다", () => {
  assert.equal(isDay("2026-02-29"), false);
  assert.equal(isDay("2028-02-29"), true);
  assert.equal(monthDays("2028-02-10").days.length, 29);
  assert.equal(monthDays("2026-12-01").inset, 2);
  assert.equal(shiftMonth("2026-12-31", 2), "2027-02-28");
  assert.equal(shiftMonth("2028-03-31", -1), "2028-02-29");
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(kstDay(new Date("2026-12-01T15:01:00Z")), "2026-12-02");
  assert.equal(indexedDay("20261201-2359-ALPHA"), "2026-12-01");
});
test("같은 날짜의 다수 발표, 여러 날 일정과 갱신 실패를 표시하며 시간 없는 일정·전망을 확정하지 않는다", () => {
  const scheduled = {date:"2026-12-02", title:"A", status:"scheduled", time:"14:30"};
  const tentative = {date:"2026-12-02", title:"B", status:"tentative"};
  const conference = {date:"2026-12-01", end_date:"2026-12-03", title:"C", stale:true, status:"scheduled"};
  const report = {items:[scheduled,tentative,conference,{date:"2026-12-04",title:"D"}]};
  assert.deepEqual(eventsForDay(report,"2026-12-02").map(x=>x.title), ["C","A","B"]);
  assert.deepEqual([scheduled,tentative,conference,{date_zone:"ET",source:"yfinance"}].map(scheduleStatus), ["확인된 일정","잠정 일정","이전 수집본","잠정 일정"]);
  const strategy = {regime:"out",next:"out",forecast:{v:2,items:[{k:"regime",date:"2026-12-02",now:false}]}};
  assert.equal(regimeForecast(strategy,"2026-12-02")?.title,"QLD 전략 복귀 예상");
  assert.equal(regimeForecast({...strategy, next:"in"},"2026-12-02"), null);
  assert.equal(regimeForecast({...strategy, stale:true},"2026-12-02"), null);
});
test("명시적 계좌만 선택 차트에 넣고, 거래내역 날짜를 다시 환산하거나 주문을 체결로 바꾸지 않는다", () => {
  const at = new Date("2026-12-01T16:20:00Z");
  const rows = [{id:"main",at,account:{id:"main"}},{id:"dc",at,account:{id:"pension"}},{id:"?",at}];
  assert.deepEqual(runsForDay(rows,"2026-12-02",["main"]).map(x=>x.id),["main"]);
  assert.deepEqual(runsForDay(rows,"2026-12-02").map(x=>x.id),["main","dc","?"]);
  const a = {d:"2026-12-02",sym:"ALPHA",side:"buy",qty:2,amt:0}, b={...a,side:"pending"}, c={...a,d:"2026-12-01"}, d={...a,side:"in"};
  assert.deepEqual(ledgerDay({trades:[a,b,c,d]},"2026-12-02"),[a,d]);
});
