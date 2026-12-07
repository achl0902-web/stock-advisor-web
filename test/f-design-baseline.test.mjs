// Phase 0: synthetic input only. No GitHub credentials or network.
// Exercise the same model entry points as the production asset and log routes.
import test from "node:test";
import assert from "node:assert/strict";
import { loadAssetModel, loadModel, state, viewOn, worthSeries } from "../assets/store.js";

import { dates, fixtureFiles } from "./fixtures/f-design.mjs";
function fixture(options) {
  const { raw, board } = fixtureFiles(options);
  const read = (files, path, pick) => {
    assert.ok(Object.hasOwn(files, path), "unexpected fixture read: " + path);
    const data = structuredClone(files[path]);
    return typeof pick === "function" ? pick(data) : data;
  };
  return {
    headOnly: async () => "synthetic-head", index: async () => "synthetic-head",
    list: () => [], has: () => false,
    raw: async path => read(raw, path), json: async path => read(raw, path),
    board: async (path, pick) => read(board, path, pick),
  };
}

test("F baseline: both real loaders use the same complete fixture and scope", async () => {
  for (const load of [loadAssetModel, loadModel]) {
    const m = await load(fixture());
    assert.deepEqual(Object.keys(m.accounts), ["main", "pension"]);
    const { sum } = worthSeries(m.worth, ["main", "pension"], {}, null, dates[1]);
    assert.deepEqual([sum.base, sum.end, sum.flows, sum.pnl, sum.rate], [300, 330, 0, 30, 10]);
  }
});

// TODO is an explicit known release blocker, not a passing regression.
// Remove TODO in Phase 1, after the production contract is fixed.
test("RT01 P0: missing selected account must not produce an unlabeled total return", { todo: "Phase 1: selected scope completeness" }, async () => {
  const m = await loadAssetModel(fixture({ missing: true }));
  const series = worthSeries(m.worth, ["main", "pension"], {}, null, dates[1]);
  assert.equal(series.sum, null);
});

test("RT02 P0: carried price must expose its actual date", { todo: "Phase 1: historical price provenance" }, async () => {
  const previous = state.model;
  try {
    state.model = await loadAssetModel(fixture({ gap: true }));
    const v = viewOn("main", 1);
    assert.equal(v.on, dates[1]);
    assert.equal(v.rows[0].q.price, 100);
    assert.equal(v.rows[0].q.barDate, dates[0]);
  } finally {
    state.model = previous;
  }
});
