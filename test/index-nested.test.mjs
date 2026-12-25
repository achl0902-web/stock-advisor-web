import test from "node:test";
import assert from "node:assert/strict";
import { industriesOf, nestedLayout } from "../src/index-nested.js";

const fraction = (box, extent) => box.w * box.h / (extent.w * extent.h);
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-10, actual + " ≠ " + expected);
}

test("reference area is additive without flooring tiny share classes", () => {
  const rows = (...caps) => caps.map(cap => ({ cap }));
  const sectors = [{ name: "반도체", rows: rows(90, .1) }, { name: "소재", rows: rows(10) }];
  for (const [w, h] of [[296, 365], [366, 445], [406, 490], [795, 610]]) {
    const boxes = nestedLayout(sectors, w, h);
    assert.equal(boxes.length, 2);
    const top = boxes.find(b => b.group.name === "반도체");
    close(fraction(top, { w, h }), 90.1 / 100.1);
    assert.equal(top.tiles.length, 2);
    for (const box of boxes) for (const tile of box.tiles) {
      close(fraction(tile, box), tile.row.cap / box.weight);
      close(fraction(tile, { w, h }), tile.row.cap / 100.1);
      assert.ok(tile.x >= -1e-8 && tile.y >= -1e-8);
      assert.ok(tile.x + tile.w <= box.w + 1e-8 && tile.y + tile.h <= box.h + 1e-8);
    }
  }
});

test("missing prices survive the drill-down into industries", () => {
  const a = { id: "a", cap: 90, change: 3, sector: "공식", investment: { industry: "메모리" } };
  const b = { id: "b", cap: 10, change: 0, sector: "공식", investment: { industry: "메모리" } };
  const c = { id: "c", cap: null, change: null, sector: "공식", investment: { industry: "장비" } };
  const parent = { name: "반도체", total: 3, rows: [a, b], members: [a, b, c], change: null };
  const [chips, tools] = industriesOf(parent);
  assert.equal(chips.name, "메모리");
  assert.deepEqual(chips.counts, { up: 1, flat: 1, down: 0 });
  assert.equal(tools.total, 1);
  assert.equal(tools.rows.length, 0);
  assert.deepEqual(tools.counts, { up: 0, flat: 0, down: 0 });
  assert.ok(!Object.hasOwn(tools, "change"));
});

test("degenerate viewports and extreme weights never emit invalid rectangles", () => {
  const groups = [{ name: "미분류", rows: [{ cap: Number.MIN_VALUE }, { cap: 1e14 }] }];
  assert.deepEqual(nestedLayout(groups, 0, 500), []);
  assert.deepEqual(nestedLayout(groups, 320, NaN), []);
  for (const parent of nestedLayout(groups, 320, 450)) {
    for (const { x, y, w, h } of [parent, ...parent.tiles]) {
      assert.ok([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0);
    }
  }
});
