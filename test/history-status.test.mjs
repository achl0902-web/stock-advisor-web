import test from "node:test";
import { historyIsPrevious } from "../src/board-refresh-policy.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bundle = readFileSync(new URL("../src/chart-app.jsx", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8") + readFileSync(new URL("../assets/market.css", import.meta.url), "utf8");

test("시세 완료시각과 자산 이력 완료시각을 독립적으로 보여준다", () => {
  assert.match(bundle, /시세 \$\{formatUpdateTime\(t\.asof\)\} 완료/);
  assert.match(bundle, /자산 이력 \$\{formatUpdateTime\(t\.history_asof\)\} 완료/);
  assert.match(bundle, /historyIsPrevious\(t\)/);
  assert.match(bundle, /자산 이력 갱신 대기/);
  assert.match(bundle, /className: "fresh-times"/);
});

test("좁은 화면에서 두 줄 표시가 가로 넘침을 만들지 않도록 제한한다", () => {
  assert.match(html, /\.fresh\s*\{[^}]*min-width:\s*0/);
  assert.match(html, /\.fresh-times\s*\{[^}]*display:\s*grid;[^}]*min-width:\s*0/);
});


test("이력 완료 시각보다 시세 원본 우선: 늦게 게시한 과거 이력·동일 시각·구 버전", () => {
  const doc={asof:"2026-12-15T11:20:00+09:00",history_asof:"2026-12-15T11:20:10+09:00"};
  assert.equal(historyIsPrevious(doc),false);
  assert.equal(historyIsPrevious({...doc,history_asof:"2026-12-15T11:19:59+09:00"}),true);
  assert.equal(historyIsPrevious({...doc,history_source_asof:"2026-12-15T02:19:00Z"}),true);
  assert.equal(historyIsPrevious({...doc,history_source_asof:"2026-12-15T02:20:00Z"}),false);
  assert.equal(historyIsPrevious({...doc,history_source_asof:"invalid"}),true);
});
