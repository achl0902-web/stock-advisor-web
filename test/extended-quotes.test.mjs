import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Quote freshness/comparison is verified behaviorally in quote-detail.test.mjs
// and the mobile quote-trust browser regression, not by source regex.
const page = readFileSync(new URL("../index.html", import.meta.url), "utf8") + readFileSync(new URL("../assets/market.css", import.meta.url), "utf8");

test("좁은 모바일 시세 종목 행에서 연장장 가격이 가로폭을 넘지 않는다", () => {
  assert.match(page, /\.w-quote\s*\{[^}]*min-width:\s*0;[^}]*max-width:/);
  assert.match(page, /\.extended-note\s*\{[^}]*max-width:\s*100%;[^}]*text-overflow:\s*ellipsis;/);
});
