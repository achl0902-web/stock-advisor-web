import test from "node:test";
import assert from "node:assert/strict";
import { giftEvents, withoutGifts } from "../assets/gift-scenario.js";
import { inUsd, worthSeries } from "../assets/store.js";

const sample = () => ({
  t: ["2025-02-10", "2025-02-11", "2025-02-12", "2025-02-13"],
  v: { main: [1000, 850, 900, 960], bio: [100, 105, 110, 120] },
  f: { main: [0, -200, 0, 0], bio: [0, 0, 0, 0] },
  fx: [2, 2, 2, 2],
  px: { TEST: [0, [10, 10, 12, 13]] },
  cur: { TEST: "USD" },
  events: { main: [{ d: "2025-02-11", label: "증여 TEST 10주" }] },
});

test("이력 이벤트에서만 증여 수량을 읽고 없는 계좌에는 적용하지 않는다", () => {
  const w = sample();
  assert.deepEqual(giftEvents(w, ["main"]), [{ account: "main", d: "2025-02-11", sym: "TEST", qty: 10 }]);
  assert.deepEqual(giftEvents(w, ["bio"]), []);
  assert.equal(withoutGifts(w, ["bio"]).worth, null);
  assert.deepEqual(giftEvents({ events: { main: [{ d: "2025-02-11", label: "증여", gifts: [{ sym: "TEST", qty: 10 }] }] } }, ["main"]),
    [{ account: "main", d: "2025-02-11", sym: "TEST", qty: 10 }]);
});

test("증여하지 않았다면 증여일 순출금을 되돌리고 그 뒤 보유 주식의 시가변화를 반영한다", () => {
  const original = sample();
  const { worth: simulated } = withoutGifts(original, ["main"]);
  assert.deepEqual(simulated.v.main, [1000, 1050, 1140, 1220]);
  assert.deepEqual(simulated.f.main, [0, 0, 0, 0]);
  assert.deepEqual(simulated.v.bio, original.v.bio);
  assert.deepEqual(original.v.main, [1000, 850, 900, 960]);
  assert.deepEqual(original.f.main, [0, -200, 0, 0]);

  const actual = worthSeries(original, ["main", "bio"]).sum;
  const hypothetical = worthSeries(simulated, ["main", "bio"]).sum;
  assert.equal(actual.pnl, 960 + 120 - 1100 + 200);
  assert.equal(hypothetical.pnl, 1220 + 120 - 1100);
  assert.equal(hypothetical.pnl - actual.pnl, 60); // 증여일 이후 주가 상승분만 손익에 추가

  const after = worthSeries(simulated, "main", { from: "2025-02-13", to: "2025-02-13" }).sum;
  assert.equal(after.base, 1140);
  assert.equal(after.pnl, 80);
  const before = worthSeries(simulated, "main", { to: "2025-02-10" }).sum;
  assert.equal(before.pnl, worthSeries(original, "main", { to: "2025-02-10" }).sum.pnl);

  assert.equal(inUsd(simulated).v.main[3], 610);
  assert.equal(inUsd(simulated).f.main[1], 0);
});

test("가격이나 환율이 없으면 가상 성과를 일부만 계산하지 않는다", () => {
  const bad = sample();
  bad.px.TEST[1][2] = null;
  assert.match(withoutGifts(bad, ["main"]).reason, /종가/);
  bad.px.TEST[1][2] = 12;
  bad.fx = [2, 2, null, null];
  assert.equal(withoutGifts(bad, ["main"]).worth?.v.main[3], 1220); // 최근 알려진 환율 계승
  bad.fx = [null, null, null, null];
  assert.equal(withoutGifts(bad, ["main"]).worth, null);
});

test("증여가 여러 번이면 매번 수량과 해당 날짜 출금만 되돌린다", () => {
  const w = sample();
  w.events.main.push({ d: "2025-02-13", label: "증여 TEST 2주" });
  w.f.main[3] -= 2 * 13 * 2;
  const { worth } = withoutGifts(w, ["main"]);
  assert.equal(worth.v.main[3], 960 + 10 * 13 * 2 + 2 * 13 * 2);
  assert.equal(worth.f.main[3], 0);
});
