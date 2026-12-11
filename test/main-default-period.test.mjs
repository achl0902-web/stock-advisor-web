import test from "node:test";
import assert from "node:assert/strict";
import { mainHistoryWindow } from "../assets/date-range.js";
test("주 계좌 기록 시작일부터 최신 확보일까지 기본 기간", () => {
  const dates = ["2023-11-13","2024-07-09","2026-12-11"];
  assert.deepEqual(mainHistoryWindow(dates, [null,100,200]), {from:"2024-07-09",to:"2026-12-11"});
  assert.deepEqual(mainHistoryWindow(dates, [0,100,200],1), {from:"2024-07-09",to:"2026-12-11"});
  assert.deepEqual(mainHistoryWindow(dates, [null,null,null]), {from:dates[0],to:dates.at(-1)});
  assert.deepEqual(mainHistoryWindow([], []), {from:null,to:null});
});
