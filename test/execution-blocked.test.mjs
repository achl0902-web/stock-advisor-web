// 실행 차단 표시: 배지는 일반 투자 판단(매수/매도/관망)과 분리되고,
// 차단 회차의 주문 표시는 나가지 않는다. 새 CSS·새 토큰을 쓰지 않는다.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><header class='top'></header><main id='view'></main>", {
  url: "https://example.test/log.html#/log", pretendToBeVisual: true,
});
for (const k of ["window", "document", "location"]) globalThis[k] = dom.window[k];
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
globalThis.removeEventListener = dom.window.removeEventListener.bind(dom.window);
globalThis.requestAnimationFrame = callback => { callback(); return 1; };
globalThis.cancelAnimationFrame = () => {};
globalThis.localStorage = dom.window.localStorage;

const { executionBlockedBadge, executionBlockedMark, runRow } = await import("../assets/ui.js");
const { state } = await import("../assets/store.js");

const FX = { reason: "fx_missing", status: "missing", detail: "환율을 받지 못해 주문을 만들지 않음 (환율 기준일 없음)" };

test("executionBlockedBadge: 환율 차단 배지는 판단 문구와 분리된 경고 줄이다", () => {
  const html = executionBlockedBadge(FX);
  assert.match(html, /환율 차단/);
  assert.match(html, /tone-warn/);
  assert.match(html, /환율 기준일 없음/);
  assert.match(html, /이 판단으로는 주문이 나가지 않았습니다/);
  // 판단(매수)이라는 말은 배지 안에 없다: 차단 표시가 판단을 대신하지 않는다
  assert.doesNotMatch(html, /매수|매도|관망/);
  assert.equal(executionBlockedBadge(null), "");
  assert.equal(executionBlockedBadge({}), "");
  const stop = executionBlockedBadge({ reason: "gate_stop", detail: "게이트 정지" });
  assert.match(stop, /게이트 정지/);
  assert.doesNotMatch(stop, /환율 차단/);
});

test("executionBlockedMark: 목록용 짧은 표시는 차단 이유만 말한다", () => {
  assert.match(executionBlockedMark(FX), /환율 차단/);
  assert.match(executionBlockedMark(FX), /tone-warn/);
  assert.equal(executionBlockedMark(null), "");
});

test("runRow: 차단 회차는 목록에서도 환율 차단 표시가 붙는다", () => {
  state.model = { byRun: {} };
  const r = { id: "20261210-1000-TEST", name: "테스트", accountKey: "main",
    at: new Date("2026-12-10T10:00:00+09:00"), price: 100, currency: "USD",
    dec: { decision: "buy" }, executionBlocked: FX };
  const html = runRow(r);
  assert.match(html, /환율 차단/);
  assert.match(html, /매수/);
  const ok = runRow({ ...r, executionBlocked: null });
  assert.doesNotMatch(ok, /환율 차단/);
});
