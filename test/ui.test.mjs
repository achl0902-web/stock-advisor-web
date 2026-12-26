// 주문 티켓과 짧은 숫자 표기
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

const ui = await import("../assets/ui.js");

const plan = {
  currency: "KRW", qty_unit: "주", session: "다음 정규장 지정가",
  orders: [{ side: "buy", leg: "1차 매수", zone: { low: 100, high: 110 }, limit_price: 105, qty: 2, amount_local: 210 }],
  watch: [
    { leg: "2차 관심가", center: 120, odds: { days: 5, touch_pct: 30 } },
    { leg: "3차 관심가", center: 90 },
  ],
};

test("ticket: 주문과 참고 가격을 함께 보여 준다", () => {
  const html = ui.ticket(plan);
  assert.match(html, /1차 매수/);
  assert.match(html, /지정가/);
  assert.match(html, /2차 관심가/);
  assert.match(html, /3차 관심가/);
  assert.match(ui.ticket({ currency: "KRW", watch: [] }), /주문이 없습니다/);
  assert.match(ui.ticket({ ...plan, orders: [] }), /지금 넣을 주문은 없습니다/);
});

test("짧은 금액의 단위와 비율의 부호는 반올림한 값으로 고른다", () => {
  assert.deepEqual([99_994_000, 99_996_000, 123_450_000, 12_340_000].map(ui.krwShort), ["9,999만원", "1억원", "1.23억원", "1,234만원"]);
  assert.deepEqual([999_940, 999_960, -999_960, 12_340].map(ui.usdShort), ["$999.9K", "$1M", "−$1M", "$12.3K"]);
  assert.deepEqual([-0.04, 0.04, -0.05, 1.2].map(v => ui.pct(v)), ["0.0%", "0.0%", "−0.1%", "+1.2%"]);
  assert.deepEqual([-0.04, -1.2, 1.2].map(v => ui.pp(v)), ["0.0%p", "−1.2%p", "+1.2%p"]);
  assert.equal(ui.pct(1.2, 1, false), "1.2%");
});
