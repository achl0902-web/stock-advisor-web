import test from "node:test";
import assert from "node:assert/strict";
import { circuitModel, circuitHtml, chip, RULE } from "../assets/qld-circuit.js";

// 2026-12-07 종가 기준 실제 status.json 값(back-testing qld/data/status.json)
const out = { date: "2026-12-07", regime: "out", next: "out", axes: [1, 0, 1, 0], down20: 0.389, up20: 0.4379, r10: 0.0569, rsiw: 44.0,
  expand: 1.38, macro: 0.154, ndx: 26454.18, ma20: 27088.39, inflBlock: false };

test("축 켜짐 판정이 status.axes와 같다", () => {
  const m = circuitModel(out);
  assert.deepEqual(m.axes.map(a => a.on ? 1 : 0), out.axes);
});

test("이탈 중이면 복귀 조건 4개와 거리를 낸다", () => {
  const m = circuitModel(out);
  assert.equal(m.mode, "reentry");
  const by = Object.fromEntries(m.gates.map(g => [g.k, g]));
  assert.equal(by.votes.met, false);
  assert.match(by.votes.need, /추세 RSI \+1\.0/);
  assert.equal(by.votes.chip, "임박");
  assert.equal(by.ma20.need, "+2.4% 올라야 함");
  assert.equal(by.calm.chip, "여유");
  assert.equal(by.infl.met, true);
  assert.equal(m.open, 3);
});

test("보유 중이면 이탈 조건과 가장 가까운 축을 낸다", () => {
  const m = circuitModel({ ...out, regime: "in", next: "in", down20: 0.2, up20: 0.25, rsiw: 50, expand: 1.1 });
  assert.equal(m.mode, "exit");
  assert.equal(m.gates[0].met, false);
  assert.match(m.gates[0].need, /2개 더 켜지면/);
  assert.equal(m.gates.find(g => g.k === "macro").met, false);
});

test("값이 빠진 상태·불명 상태는 그리지 않는다", () => {
  assert.equal(circuitModel({ regime: "out", date: "2026-12-04" }), null);
  assert.equal(circuitModel({ unavailable: true }), null);
  assert.equal(circuitHtml(null), "");
});

test("칩 경계", () => {
  assert.equal(chip(0.03), "임박");
  assert.equal(chip(0.1), "근접");
  assert.equal(chip(0.11), "여유");
  assert.equal(chip(NaN), null);
  assert.equal(RULE.rsiW, 45);
});

test("HTML은 이스케이프된 문자열이고 축 4개와 결과를 담는다", () => {
  const h = circuitHtml(circuitModel(out));
  const axesList = h.match(/<ol class="qc-axes"[^>]*>([\s\S]*?)<\/ol>/)[1];
  assert.equal((axesList.match(/<li class="(is-on)?">/g) || []).length, 4);
  assert.match(h, /이탈 · SGOV 대기/);
  assert.match(h, /qc-chip qc-now/);
});
