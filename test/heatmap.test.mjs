import assert from "node:assert/strict";
import test from "node:test";
import { heatChange } from "../src/heatmap.js";

test("미확인과 보합은 다르며 부호는 표시용 반올림 전 기준", () => {
  assert.equal(heatChange(null), "미확인");
  assert.equal(heatChange(-0), "0.00%");
});
