import test from "node:test";
import assert from "node:assert/strict";
import { drawdownModel, currentEpisode } from "../assets/drawdown.js";

// 합성 일봉: 400일 상승 뒤 고점, 이후 하락
function bars() {
  const t = [], c = [];
  const d0 = Date.UTC(1990, 0, 1);
  for (let i = 0; i < 700; i++) { t.push(new Date(d0 + i * 864e5).toISOString().slice(0, 10)); c.push(i <= 400 ? 100 + i : 500 - (i - 400) * 0.5); }
  return { t, c };
}

test("지금 하락은 사상 최고 종가에서 시작한다", () => {
  const { t, c } = bars();
  const cur = currentEpisode(t, c);
  assert.equal(cur.peak, t[400]);
  assert.equal(cur.days, 299);
  assert.ok(Math.abs(cur.now - (350.5 / 500 - 1)) < 1e-12);
});

test("자료에 없는 과거 고점일은 빼고, 짧은 자료는 그리지 않는다", () => {
  const m = drawdownModel(bars());
  assert.equal(m.past.length, 0);
  assert.equal(drawdownModel({ t: ["2020-01-01"], c: [1] }), null);
  assert.equal(drawdownModel(null), null);
});

test("과거 사건의 n일째·60일 최저·200일 뒤를 같은 기준으로 잰다", () => {
  const t = [], c = [];
  const d0 = Date.UTC(2024, 0, 1);
  for (let i = 0; i < 900; i++) t.push(new Date(d0 + i * 864e5).toISOString().slice(0, 10));
  // 2025-02-19 고점 뒤 −20%까지 선형 하락 후 회복, 마지막에 새 고점 뒤 10일 하락
  const pk = t.indexOf("2025-02-19");
  for (let i = 0; i < 900; i++) c.push(i < pk ? 90 + i * 0.01 : i <= pk + 40 ? 100 - (i - pk) * 0.5 : i < 880 ? 80 + (i - pk - 40) * 0.2 : 0);
  for (let i = 880; i < 900; i++) c[i] = i <= 889 ? c[879] + (i - 879) : c[889] - (i - 889) * 2;
  const m = drawdownModel({ t, c });
  const e = m.past.find(x => x.peak === "2025-02-19");
  assert.ok(e);
  assert.equal(m.cur.days, 10);
  assert.ok(Math.abs(e.atN - (-0.05)) < 1e-9);
  assert.ok(Math.abs(e.low - (-0.2)) < 1e-9);
  assert.ok(Math.abs(e.end - ((80 + 160 * 0.2) / 100 - 1)) < 1e-9);
});
