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

const { executionBlockedBadge, executionBlockedMark, runRow, ticket, ticketWatch } = await import("../assets/ui.js");
const ui = await import("../assets/ui.js");
const { state } = await import("../assets/store.js");
const { logTop } = await import("../assets/view-home.js");

const FX = { reason: "fx_missing", status: "missing", detail: "환율을 받지 못해 주문을 만들지 않음 (환율 기준일 없음)" };

// 차단 회차의 plan: 주문 1건 + 참고 가격 2건 + 비중 축소 구간
const blockedPlan = () => ({
  currency: "KRW", qty_unit: "주", session: "다음 정규장 지정가",
  orders: [{ side: "buy", leg: "1차 매수", zone: { low: 100, high: 110 }, limit_price: 105, qty: 2, amount_local: 210 }],
  watch: [
    { leg: "2차 관심가", center: 120, odds: { days: 5, touch_pct: 30 } },
    { leg: "3차 관심가", center: 90 },
  ],
  trim_zone: { price: 150 },
});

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

test("ticketWatch: 차단 상태의 참고 가격만 보여 주고 주문은 내지 않는다", () => {
  const html = ticketWatch(blockedPlan());
  assert.match(html, /참고 가격/);
  assert.match(html, /주문이 아닙니다/);
  assert.match(html, /2차 관심가/);
  assert.match(html, /3차 관심가/);
  assert.doesNotMatch(html, /1차 매수/);
  assert.doesNotMatch(html, /지정가/);
  assert.doesNotMatch(html, /매수|매도/);
  assert.equal(ticketWatch({ currency: "KRW", orders: [], watch: [] }), "");
  assert.equal(ticketWatch({ currency: "KRW" }), "");
});

test("ticket: 차단이 아니면 주문과 참고 가격을 함께 보여 준다", () => {
  const html = ticket(blockedPlan());
  assert.match(html, /1차 매수/);
  assert.match(html, /지정가/);
  assert.match(html, /2차 관심가/);
  assert.match(html, /3차 관심가/);
});

test("logTop: 차단 회차의 홈 히어로는 주문을 숨기고 참고 가격을 유지한다", () => {
  const id = "20261210-1000-TEST";
  const r = { id, name: "테스트", accountKey: "main",
    at: new Date("2026-12-10T10:00:00+09:00"), price: 100, currency: "KRW",
    dec: { decision: "buy", confidence: 4 }, plan: blockedPlan(), executionBlocked: FX };
  state.model = { doneIds: [id], shown: 1, byId: new Map([[id, r]]),
    accounts: { main: { label: "주 계좌", holdings: [] } }, alerts: [], alertState: { fired: {} },
    names: {}, openOrders: [], quotes: {}, scorecard: [] };
  const html = logTop();
  assert.match(html, /환율 차단/);
  assert.match(html, /2차 관심가/);
  assert.match(html, /3차 관심가/);
  assert.match(html, /참고 가격/);
  assert.doesNotMatch(html, /1차 매수/);
  assert.doesNotMatch(html, /지정가/);
  state.model.byId.set(id, { ...r, executionBlocked: null });
  const htmlOk = logTop();
  assert.match(htmlOk, /1차 매수/);
  assert.match(htmlOk, /2차 관심가/);
  assert.doesNotMatch(htmlOk, /환율 차단/);
});

test("짧은 금액의 단위와 비율의 부호는 반올림한 값으로 고른다", () => {
  assert.deepEqual([99_994_000, 99_996_000, 123_450_000, 12_340_000].map(ui.krwShort), ["9,999만원", "1억원", "1.23억원", "1,234만원"]);
  assert.deepEqual([999_940, 999_960, -999_960, 12_340].map(ui.usdShort), ["$999.9K", "$1M", "−$1M", "$12.3K"]);
  assert.deepEqual([-0.04, 0.04, -0.05, 1.2].map(v => ui.pct(v)), ["0.0%", "0.0%", "−0.1%", "+1.2%"]);
  assert.deepEqual([-0.04, -1.2, 1.2].map(v => ui.pp(v)), ["0.0%p", "−1.2%p", "+1.2%p"]);
  assert.equal(ui.pct(1.2, 1, false), "1.2%");
});
