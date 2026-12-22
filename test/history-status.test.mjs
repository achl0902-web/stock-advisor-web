import test from "node:test";
import { historyIsPrevious } from "../src/board-refresh-policy.js";
import assert from "node:assert/strict";
import { collectedRows, refreshStage } from "../assets/top-status.js";

test("시세 완료시각과 자산 이력 완료시각을 독립적으로 보여준다", () => {
  const asof = "2026-12-15T11:20:00+09:00";
  assert.deepEqual(collectedRows({ asof, history_asof: "2026-12-15T11:25:10+09:00", history_source_asof: asof }),
    ["시세 수집 12/15 11:20", "자산 이력 12/15 11:25"]);
  assert.deepEqual(collectedRows({ asof, history_asof: "2026-12-15T10:20:10+09:00", history_source_asof: "2026-12-15T10:20:00+09:00" }),
    ["시세 수집 12/15 11:20", "자산 이력 12/15 10:20 · 이전 수집분"]);
  assert.deepEqual(collectedRows({ asof }), ["시세 수집 12/15 11:20", "자산 이력 갱신 대기"]);
  assert.deepEqual(collectedRows(null), []);
});

test("머리글의 단계는 확인된 것만 말한다: 요청·게시 대기·화면 반영·완료·일부·유지", () => {
  const board = { snapshot: { asof: "2026-12-15T11:20:00+09:00" } }, s = (board, KR = board, US = board) => ({ board: { state: board }, KR: { state: KR }, US: { state: US } });
  assert.equal(refreshStage([]), "idle");
  assert.equal(refreshStage([s("pending"), {}, "requesting"]), "requesting");
  assert.equal(refreshStage([s("done", "pending"), { board }, "waiting"], board.snapshot.asof), "waiting");
  assert.equal(refreshStage([s("done"), { board }, "waiting"], "2026-12-15T11:10:00+09:00"), "applying", "화면이 아직 이전 시세면 완료가 아니다");
  assert.equal(refreshStage([s("done"), { board }, "waiting"], board.snapshot.asof), "done");
  assert.equal(refreshStage([s("done", "failed"), { board }, "waiting"], board.snapshot.asof), "partial");
  assert.equal(refreshStage([s("failed"), {}, "requesting"], board.snapshot.asof), "unchanged");
});

test("이력 완료 시각보다 시세 원본 우선: 늦게 게시한 과거 이력·동일 시각·구 버전", () => {
  const doc={asof:"2026-12-15T11:20:00+09:00",history_asof:"2026-12-15T11:20:10+09:00"};
  assert.equal(historyIsPrevious(doc),false);
  assert.equal(historyIsPrevious({...doc,history_asof:"2026-12-15T11:19:59+09:00"}),true);
  assert.equal(historyIsPrevious({...doc,history_source_asof:"2026-12-15T02:19:00Z"}),true);
  assert.equal(historyIsPrevious({...doc,history_source_asof:"2026-12-15T02:20:00Z"}),false);
  assert.equal(historyIsPrevious({...doc,history_source_asof:"invalid"}),true);
});
