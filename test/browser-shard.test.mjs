import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { shardFiles } from "../scripts/check-browser.mjs";

test("브라우저 검사 묶음: 모든 파일이 빠짐없이 정확히 한 묶음에만 들어간다", () => {
  const all = readdirSync(new URL("../test-browser/", import.meta.url)).filter((name) => name.endsWith(".test.mjs")).sort();
  for (const total of [1, 2, 3, 4, 5]) {
    const bins = Array.from({ length: total }, (_, i) => shardFiles(all, i + 1, total));
    assert.deepEqual(bins.flat().sort(), all);
    assert.ok(bins.every((bin) => bin.length));
  }
  for (const [shard, total] of [[0, 4], [5, 4], [NaN, 4], [1, undefined]]) assert.throws(() => shardFiles(all, shard, total));
});

test("팔레트 배치 검사는 여섯 조각 파일이 모두 있어야 전체를 덮는다", () => {
  const parts = readdirSync(new URL("../test-browser/", import.meta.url)).filter((name) => name.startsWith("f2-layout-"));
  assert.deepEqual(parts.sort(), [1, 2, 3, 4, 5, 6].map((n) => `f2-layout-${n}.test.mjs`));
});
