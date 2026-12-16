import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { indexPoint } from "../src/index-heat.js";
import { indexArea, industriesOf, nestedLayout } from "../src/index-nested.js";

const fraction = (box, extent) => box.w * box.h / (extent.w * extent.h);
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-10, actual + " ≠ " + expected);
}

test("reference area is additive without weighting returns or flooring tiny share classes", () => {
  const wire = JSON.parse(readFileSync(new URL("./fixtures/index-heat-wire.json", import.meta.url)));
  const kr = wire.indexes.kospi200;
  const [a, b] = kr.rows;
  a.weight = 90;
  b.weight = 10;
  kr.rows.push({ ...a, id: a.id + "-P", sym: "9SYN05", weight: .1, chg_pct: -8 });
  kr.eligible++; kr.counts.down++; kr.membership.instrument_count++;
  const { sectors } = indexPoint({ index_heatmap: wire }, "kospi200", Date.parse("2026-12-16T03:00Z"));
  for (const [w, h] of [[296, 365], [366, 445], [406, 490], [795, 610]]) {
    const { basis, boxes } = nestedLayout(sectors, w, h);
    assert.equal(basis, "cap");
    assert.equal(boxes.length, 2);
    const top = boxes.find(b => b.group.name === "반도체");
    assert.equal(top.group.change, 1); // (10 - 8) / 2, never a cap-weighted return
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

test("missing prices survive drill-down; a cap hole changes the entire index and its children to equal area", () => {
  const a = { id: "a", cap: 90, change: 3, sector: "공식", investment: { industry: "메모리" } };
  const b = { id: "b", cap: 10, change: 0, sector: "공식", investment: { industry: "메모리" } };
  const c = { id: "c", cap: null, change: null, sector: "공식", investment: { industry: "장비" } };
  const parent = { name: "반도체", total: 3, rows: [a, b], members: [a, b, c], change: null };
  const area = indexArea([parent], "reference_cap");
  assert.equal(area, "equal");
  const { boxes } = nestedLayout([parent], 300, 500, area);
  assert.equal(boxes[0].tiles.length, 3);
  assert.equal(boxes[0].group.change, null);
  const [chips, tools] = industriesOf(parent);
  assert.equal(chips.name, "메모리");
  assert.deepEqual(chips.counts, { up: 1, flat: 1, down: 0 });
  assert.equal(tools.total, 1);
  assert.equal(tools.rows.length, 0);
  assert.deepEqual(tools.counts, { up: 0, flat: 0, down: 0 });
  assert.ok(!Object.hasOwn(tools, "change"));
  const [zoom] = nestedLayout([chips], 300, 500, area).boxes;
  for (const tile of zoom.tiles) close(fraction(tile, zoom), .5);
  assert.equal(indexArea([chips], "equal_cell"), "equal");
});

test("degenerate viewports and extreme weights never emit invalid rectangles", () => {
  const groups = [{ name: "미분류", rows: [{ cap: Number.MIN_VALUE }, { cap: 1e14 }] }];
  assert.deepEqual(nestedLayout(groups, 0, 500).boxes, []);
  assert.deepEqual(nestedLayout(groups, 320, NaN).boxes, []);
  for (const parent of nestedLayout(groups, 320, 450).boxes) {
    for (const { x, y, w, h } of [parent, ...parent.tiles]) {
      assert.ok([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0);
    }
  }
});
