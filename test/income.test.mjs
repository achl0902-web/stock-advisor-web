import test from "node:test";
import assert from "node:assert/strict";
import { monthlyIncome, expectedIncome, taxOf } from "../assets/income.js";

const today = "2026-12-29";
test("달별 배당: 거래내역이 끝난 뒤는 0이 아니라 모름이고, 가장 이른 끝 날을 쓴다", () => {
  const worth = { trades: { a: { through: "2026-12-04" }, b: { through: "2026-10-31" } },
    income: { a: [["2025-12-31", "배당", 7], ["2026-01-05", "배당", 100], ["2026-01-09", "이자", 5], ["2026-12-01", "배당", 9]], b: [["2026-10-02", "배당", 3]] } };
  const a = monthlyIncome(worth, ["a", "c"], today);
  assert.deepEqual([a.months.length, a.months[0].m, a.months[0].paid, a.months[1].paid, a.months[11].paid, a.months[11].partial], [12, "2026-01", 105, 0, 9, true]);
  assert.deepEqual([a.thisYear, a.lastYear, a.missing], [114, 7, ["c"]]);
  const both = monthlyIncome(worth, ["a", "b"], today);
  assert.equal(both.through, "2026-10-31");
  assert.deepEqual(both.months.slice(9).map(x => [x.paid, x.partial]), [[3, false], [null, false], [null, false]]);
  worth.income.a[1][2] = null;
  assert.equal(monthlyIncome(worth, ["a"], today).months[0].paid, null);
  assert.equal(monthlyIncome(worth, ["c"], today).through, null);
});

test("배당 추정: 지금 수량·계좌별 세금으로 여섯 달만, 자료나 환율이 없는 종목은 따로 적는다", () => {
  const accounts = { main: { holdings: [{ symbol: "U", qty: 10, currency: "USD" }, { symbol: "NO", qty: 1, currency: "KRW" }] },
    pension: { holdings: [{ symbol: "K", qty: 100, currency: "KRW" }] } };
  const worth = { div: { U: [["2025-12-20", 9], ["2026-01-10", 1], ["2026-06-10", 5]], K: [["2026-02-01", 50]] } };
  const e = expectedIncome(worth, accounts, ["main", "pension"], 1000, today);
  assert.deepEqual(e.months.map(x => [x.m, Math.round(x.amount)]), [["2026-12", 0], ["2027-01", 8500], ["2027-02", 5000], ["2027-03", 0], ["2027-04", 0], ["2027-05", 0]]);
  assert.deepEqual(e.unknown, ["NO"]);
  assert.deepEqual(expectedIncome(worth, accounts, ["main"], null, today).unknown, ["U", "NO"]);
  assert.equal(expectedIncome({}, accounts, ["main"], 1000, today), null);
});

test("세금: 화면 누계와 추정을 더하고, 모르는 매도가 있으면 합계를 말하지 않는다", () => {
  const year = (gains, brokers = [6_000_000, -10_000_000]) => ({ year: 2026, annual_deduction_krw: 2_500_000, combined_tax_rate: .22,
    brokers: brokers.map((g, i) => ({ id: i, name: "b", as_of: "2026-12-1" + i, realized_gain_krw: g })), estimated: gains.map(gain_krw => ({ gain_krw })) });
  let t = taxOf(year([5_000_000]));
  assert.deepEqual([t.net, t.room, t.tax], [1_000_000, 1_500_000, 0]);
  t = taxOf(year([10_000_000]));
  assert.deepEqual([t.net, t.room, t.tax], [6_000_000, 0, 770_000]);
  t = taxOf(year([5_000_000, null]));
  assert.deepEqual([t.net, t.room, t.tax, t.unknown], [null, null, null, 1]);
  assert.deepEqual([taxOf(year([], [])).net, taxOf(null)], [0, null]);
});
