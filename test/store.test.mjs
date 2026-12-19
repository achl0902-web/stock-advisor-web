// store.js의 순수 계산 확인. 실행: node --test test/store.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mergeLevels, nearest, upcoming, valueAccount, levelLabel, levelNote } from "../assets/store.js";

const alerts = { items: [
  { code: "0168K0", name: "바이오", hold: 4540, keep: 1840, alerts: [
    { id: "bio-1", op: ">=", price: 5630, msg: "1차: 약 900주 매도 (매물대)" },
    { id: "bio-low", op: "<=", price: 4645, msg: "52주 최저 이탈: 재검토" },
    { id: "bio-time", date: "2027-02-01", msg: "시간 기준: 매달 축소" },
  ] },
  { code: "QLD", name: "QLD", market: "US", account: "주 계좌", until: "2027-05-07", alerts: [{ id: "dd-1", op: "<=", price: 68.87, msg: "1단계 $68.87: 매수" }] },
  { code: "QLD", name: "QLD", market: "US", account: "주 계좌", until: "2026-11-13", alerts: [
    { id: "p-2", op: "<=", price: 77.43, msg: "2차 관심 $77.43 도달: 확인" },
    { id: "p-dup", op: "<=", price: 68.87, msg: "같은 가격" },
  ] },
  { code: "OLD", name: "지난 것", account: "주 계좌", until: "2026-11-01", alerts: [{ id: "old", op: "<=", price: 1, msg: "x" }] },
] };
const keyOf = label => (label === "주 계좌" ? "main" : "bio");

test("mergeLevels: 같은 계좌·종목은 합치고, 같은 가격은 한 번만, 기한 지난 항목은 뺀다", () => {
  const items = mergeLevels(alerts, { "bio-low": "2026-11-04" }, keyOf, "2026-11-12");
  assert.deepEqual(items.map(i => `${i.account}|${i.code}`), ["pension|0168K0", "main|QLD"]);
  const [bio, qld] = items;
  assert.equal(bio.plan, true);
  assert.equal(bio.hold, 4540);
  assert.equal(bio.currency, "KRW");
  assert.equal(bio.prices.find(p => p.id === "bio-low").fired, "2026-11-04");
  assert.equal(bio.dates.length, 1);
  assert.equal(qld.currency, "USD");
  assert.deepEqual(qld.prices.map(p => p.price), [68.87, 77.43]);
});

test("nearest: 닿지 않은 선을 현재가에서 가까운 순으로, 이미 닿은 선은 뺀다", () => {
  const items = mergeLevels(alerts, { "bio-low": "2026-11-04" }, keyOf, "2026-11-12");
  const rows = nearest(items, { "0168K0": { price: 5000 }, QLD: { price: 80 } });
  assert.deepEqual(rows.map(r => r.level.id), ["p-2", "bio-1", "dd-1"]);
  assert.ok(rows[0].dist < 0 && !rows[0].reached);
  assert.equal(nearest(items, { QLD: { price: 77 } })[0].reached, true); // <= 조건을 이미 넘음
  assert.equal(nearest(items, {}).length, 0); // 시세가 없으면 거리를 못 잰다
  assert.equal(nearest(items, { QLD: { price: 77, invalid: true } }).length, 0); // 지연 종가로 도달 여부 판정 금지
});

test("upcoming: 알리지 않은 날짜를 이른 순으로", () => {
  const items = mergeLevels(alerts, {}, keyOf, "2026-11-12");
  assert.deepEqual(upcoming(items).map(d => d.id), ["bio-time"]);
  assert.equal(upcoming(mergeLevels(alerts, { "bio-time": "2027-02-01" }, keyOf, "2026-11-12")).length, 0);
});

test("valueAccount: 시세가 다 있으면 지금 시세로, 하나라도 없으면 분석 시점 값으로", () => {
  const a = { cash_krw: 100000, cash_usd: 100, holdings: [
    { symbol: "QLD", qty: 10, avg_price: 50, currency: "USD" },
    { symbol: "A", qty: 2, avg_price: 1000, currency: "KRW" },
  ] };
  const live = valueAccount(a, { QLD: { price: 100 }, A: { price: 1500 } }, 1000);
  assert.equal(live.live, true);
  assert.equal(live.total, 10 * 100 * 1000 + 2 * 1500 + 100000 + 100 * 1000);
  assert.equal(live.rows[0].pl, 100);
  assert.ok(Math.abs(live.rows.reduce((s, r) => s + r.weight, 0) + live.cashPct - 100) < 1e-9);
  const snap = valueAccount(a, { QLD: { price: 100 } }, 1000, { total_krw: 999, holdings: [{ symbol: "A", weight_pct: 7 }] });
  assert.equal(snap.live, false);
  assert.equal(snap.total, 999);
  assert.equal(snap.rows[1].weight, 7);
  assert.equal(valueAccount(a, { QLD: { price: 100 }, A: { price: 1500 } }, null).live, false); // 달러 종목인데 환율이 없음
});

test("levelLabel·levelNote: 알림 문구에서 이름과 설명을 나눈다", () => {
  assert.equal(levelLabel("2차 관심 $77.43 도달: 주문해 두었다면 확인"), "2차 관심");
  assert.equal(levelLabel("1차: 약 900주 매도"), "1차");
  assert.equal(levelNote("1차: 약 900주 매도"), "약 900주 매도");
  assert.equal(levelNote("설명 없음"), "");
});

import { worthSeries, livePositionsMatch } from "../assets/store.js";
test("worthSeries: 입출금을 뺀 투자손익·수익률, 기간 중 생긴 계좌는 입금으로", () => {
  const worth = { t: ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"],
    v: { a: [100, 120, 230, 220], c: [null, null, 50, 60] },
    f: { a: [0, 0, 100, 0], c: [0, 0, 0, 0] },
    events: { a: [{ d: "2026-11-03", label: "입금" }] } };
  const a = worthSeries(worth, "a", {}, null, "2026-11-04");
  assert.deepEqual(a.points.map(p => p.v), [100, 120, 230, 220]);
  assert.deepEqual(a.points.map(p => p.p), [100, 100, 200, 200]);  // 투자원금: 11/3에 100 입금
  assert.deepEqual(a.sum, { from: "2026-11-01", to: "2026-11-04", base: 100, end: 220, flows: 100, principal: 200, pnl: 20, rate: 10 });
  assert.deepEqual(a.marks, [{ t: "2026-11-03", label: "입금" }]);
  // 합계: c가 11/3에 생기면 그 50은 입금, 이후 +10은 손익
  const all = worthSeries(worth, ["a", "c"], {}, null, "2026-11-04");
  assert.deepEqual(all.points.map(p => p.v), [100, 120, 280, 280]);
  assert.equal(all.sum.flows, 150);
  assert.equal(all.sum.pnl, 30);
  // 기간 11/3~11/3: 기초는 전날(11/2) 마감 120, 11/3에 100 입금하고 230 → 손익 10
  assert.deepEqual(worthSeries(worth, "a", { from: "2026-11-03", to: "2026-11-03" }, null, "2026-11-04").sum,
    { from: "2026-11-02", to: "2026-11-03", base: 120, end: 230, flows: 100, principal: 220, pnl: 10, rate: 10 / 220 * 100 });
  const live = worthSeries(worth, "a", {}, { a: 250 }, "2026-11-05", { verifiedLive: true });
  assert.equal(live.liveEnd, true);
  const sameDate = worthSeries(worth, "a", {}, { a: 250 }, worth.t.at(-1), { verifiedLive: true });
  assert.equal(sameDate.liveEnd, true, "the live amount can replace the last dated slot");
  assert.equal(sameDate.sum.to, worth.t.at(-1));
  assert.equal(sameDate.sum.end, 250);
  const historical = worthSeries(worth, "a", {to:worth.t[1]}, {a:250}, "2026-11-05", {verifiedLive:true});
  assert.equal(historical.liveEnd, undefined);
  assert.equal(historical.sum.to, worth.t[1]);
  assert.equal(live.points.at(-1).t, "지금");
  assert.equal(live.sum.pnl, 50);
  // 그 계좌가 생기기 전 날은 앞에서 잘라 낸다
  assert.deepEqual(worthSeries(worth, "c", {}, null, "2026-11-04").points.map(p => p.t), ["2026-11-03", "2026-11-04"]);
  assert.equal(worthSeries(null, "all").sum, null);
  // 실현손익·배당은 기초 다음 날부터 기말까지만
  const rz = { ...worth, realized: { a: [["2026-11-01", "X", 999], ["2026-11-03", "QLD", 7]] }, income: { a: [["2026-11-04", "배당", 3]] } };
  const r = worthSeries(rz, "a", {}, null, "2026-11-04").sum;
  assert.deepEqual([r.realized, r.income, r.unrealized, r.sells.length, r.partial], [7, 3, 10, 1, false]);
  assert.equal(worthSeries(rz, ["a", "c"], {}, null, "2026-11-04").sum.partial, true);
  assert.equal(worthSeries(worth, "a", {}, null, "2026-11-04").sum.realized, undefined); // 거래내역이 없으면 칸을 안 그린다
});

test("inUsd: 그날 환율로 평가액·입출금을 달러로", async () => {
  const { inUsd, worthSeries } = await import("../assets/store.js");
  const w = { t: ["2026-01-01", "2026-01-02", "2026-01-03"], v: { a: [1000, 2200, 2400] }, f: { a: [0, 1000, 0] }, fx: [1000, null, 1200] };
  const u = inUsd(w);
  assert.deepEqual(u.v.a, [1, 2.2, 2]); // 비는 날은 앞 날 환율
  const { sum } = worthSeries(u, "a", { from: "2026-01-02" });
  assert.equal(sum.base, 1); assert.equal(sum.flows, 1); assert.ok(Math.abs(sum.pnl - 0) < 1e-9); // 원화로는 +400원이지만 달러로는 0
  assert.equal(inUsd({ t: ["x"], v: {}, fx: [null] }), null);
});

test("viewOn: 지난 날의 보유·평단·수익률", async () => {
  const { viewOn, state } = await import("../assets/store.js");
  state.model = { accounts: { a: { label: "A", holdings: [{ symbol: "QLD", qty: 9, currency: "USD", leverage: 2 }] } },
    worth: { t: ["d0", "d1", "d2"], fx: [1000, null, 1200], v: { a: [null, null, null] }, cur: { QLD: "USD" },
      pos: { a: [[0, { QLD: 2 }, 500, 1, { QLD: 40 }], [2, { QLD: 3 }, 0, 0, { QLD: 50 }]] }, px: { QLD: [0, [50, null, 60]] } } };
  const v = viewOn("a", 1); // d1: 종가·환율이 없으면 앞 날 값
  assert.equal(v.rows[0].h.qty, 2); assert.equal(v.rows[0].h.avg_price, 40); assert.equal(v.rows[0].pl, 25);
  assert.equal(v.total, 2 * 50 * 1000 + 500 + 1000); assert.equal(v.on, "d1");
  assert.ok(Math.abs(viewOn("a", 2).rows[0].pl - 20) < 1e-9);
});

test("valueAccount: 현금 전용 계좌는 시세 없이 계산하고, 달러 현금은 환율 없을 때 보류", () => {
  const cashOnly = { holdings: [], cash_krw: 500000, cash_usd: 0 };
  assert.deepEqual([valueAccount(cashOnly, {}, null).total, valueAccount(cashOnly, {}, null).live], [500000, true]);
  assert.equal(valueAccount({ holdings: [], cash_krw: 0, cash_usd: 100 }, {}, null).live, false);
  assert.equal(valueAccount({ holdings: [], cash_krw: 0, cash_usd: 100 }, {}, 1350).total, 135000);
});

test("worthSeries: 일부 계좌만 현재가가 있으면 과거 금액을 섞어 현재 총액을 만들지 않는다", () => {
  const worth = { t: ["2026-11-25", "2026-11-26"],
    v: { a: [100, 110], b: [200, 210] }, f: { a: [0, 0], b: [0, 0] } };
  const partial = worthSeries(worth, ["a", "b"], {}, { a: 120 }, "2026-11-27");
  assert.equal(partial.points.at(-1).t, "2026-11-26");
  assert.equal(partial.sum.end, 320);
  const complete = worthSeries(worth, ["a", "b"], {}, { a: 120, b: 220 }, "2026-11-27", { verifiedLive: true });
  assert.equal(complete.points.at(-1).t, "지금");
  assert.equal(complete.sum.end, 340);
  const missing = worthSeries(worth, ["a", "b"], {}, { a: Number.NaN, b: 220 }, "2026-11-27");
  assert.equal(missing.points.at(-1).t, "2026-11-26");
});

test("입출금이 반영되지 않은 지금 평가액을 투자수익으로 만들지 않는다", () => {
  const w = { t: ["2026-11-26", "2026-11-27"], v: { main: [100, 100] },
    f: { main: [0, 0] }, pos: { main: [[1, { QLD: 1 }, 0, 0]] } };
  const same = { main: { holdings: [{ symbol: "QLD", qty: 1 }], cash_krw: 0, cash_usd: 0 } };
  const deposited = { main: { ...same.main, cash_krw: 900 } };
  assert.equal(livePositionsMatch(w, same, ["main"]), true);
  assert.equal(livePositionsMatch(w, deposited, ["main"]), false);
  assert.equal(livePositionsMatch(w, { main: { ...same.main, holdings: [{ symbol: "NEW", qty: 1 }] } }, ["main"]), false);
  const unsafe = worthSeries(w, "main", {}, { main: 1000 }, "2026-11-28");
  assert.equal(unsafe.sum.pnl, 0);
  assert.equal(unsafe.points.at(-1).t, "2026-11-27");
});

/* ---------- 실행 차단 표시 (execution_blocked 계약) ---------- */
import { normalizeExecutionBlocked, loadRun } from "../assets/store.js";

test("normalizeExecutionBlocked: execution_blocked 객체는 reason·status·detail만 남긴다", () => {
  assert.deepEqual(
    normalizeExecutionBlocked({ reason: "fx_missing", status: "missing", detail: "환율 기준일 없음", extra: 1 }),
    { reason: "fx_missing", status: "missing", detail: "환율 기준일 없음" });
  assert.deepEqual(normalizeExecutionBlocked({ reason: "gate_stop" }), { reason: "gate_stop", status: null, detail: null });
  assert.equal(normalizeExecutionBlocked(null), null);
  assert.equal(normalizeExecutionBlocked("fx_missing"), null);
  assert.equal(normalizeExecutionBlocked({ status: "missing" }), null);
  assert.equal(normalizeExecutionBlocked(undefined, false), null);
  // 기존 fx_blocked만 있으면 환율 차단으로 본다(옛 plan.json 호환)
  assert.deepEqual(normalizeExecutionBlocked(null, true), { reason: "fx_missing", status: null, detail: null });
  assert.equal(normalizeExecutionBlocked(null, false), null);
});

const fakeRepo = files => ({
  has: p => p in files,
  json: async (p, tag, pick) => {
    const v = files[p];
    if (v === undefined) return null;
    return pick ? pick(v) : v;
  },
});
const runFiles = (brief, plan = {}) => ({
  "runs/20261210-1000-TEST/brief.json": brief,
  "runs/20261210-1000-TEST/final_decision.json": { decision: "buy", confidence: 4, rationale: "판단 근거다. 더 있다." },
  "runs/20261210-1000-TEST/plan.json": plan,
});
const baseBrief = gate => ({
  meta: { symbol: "TEST", name: "테스트", market: "US", currency: "USD", collected_at: "2026-12-10T10:00:00+09:00" },
  quote: { price: 100, asof: "2026-12-10T10:00:00+09:00" },
  fx: { usdkrw: null }, portfolio: { total_krw: null },
  ...(gate === undefined ? {} : { gate }),
});

test("loadRun: brief gate.execution_blocked가 1차, 없으면 plan을 본다", async () => {
  const fx = { reason: "fx_missing", status: "missing", detail: "환율 기준일 없음 (실운영)" };
  const r1 = await loadRun(fakeRepo(runFiles(baseBrief({ execution_blocked: fx }))), "20261210-1000-TEST");
  assert.deepEqual(r1.executionBlocked, fx);
  const r2 = await loadRun(fakeRepo(runFiles(baseBrief({}),
    { execution_blocked: { reason: "gate_stop", detail: "게이트 정지" } })), "20261210-1000-TEST");
  assert.deepEqual(r2.executionBlocked, { reason: "gate_stop", status: null, detail: "게이트 정지" });
  const r3 = await loadRun(fakeRepo(runFiles(baseBrief({}), { fx_blocked: true })), "20261210-1000-TEST");
  assert.deepEqual(r3.executionBlocked, { reason: "fx_missing", status: null, detail: null });
  const r4 = await loadRun(fakeRepo(runFiles(baseBrief({}), {})), "20261210-1000-TEST");
  assert.equal(r4.executionBlocked, null);
  // 모양이 아닌 차단 값은 차단으로 단정하지 않는다
  const r5 = await loadRun(fakeRepo(runFiles(baseBrief({ execution_blocked: "fx_missing" }), {})), "20261210-1000-TEST");
  assert.equal(r5.executionBlocked, null);
});
