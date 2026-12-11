// 기간 도크 회귀 CSS 가드 (node 단위 테스트, 레이아웃 없음):
// 아이콘 크기 규칙이 미니차트에 닿지 않고, 손잡이 기본 위젯 노출 방지 선언이
// 남아 있으며, 손잡이 선택 버튼이 정밀 조정 안에 있는지 소스 기준으로 고정한다.
// 실제 렌더링 수치는 test-browser/period-dock-regression.test.mjs가 잰다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
const js = readFileSync(new URL("../assets/view-assets.js", import.meta.url), "utf8");

test("도크 아이콘 크기 규칙이 미니차트 svg에 닿지 않는다", () => {
  assert.doesNotMatch(css, /\.period-dock svg \{/, ".period-dock svg 규칙이 .slider-overview까지 덮는다");
  assert.match(css, /\.period-dock-more svg \{/, "설정(⚙) 아이콘 규칙이 없다");
  assert.match(css, /\.slider-overview \{[^}]*width: calc\(100% - 44px\)/, "미니차트 너비 규칙이 없다");
});

test("손잡이에 기본 range 위젯 노출 방지 선언이 있다", () => {
  const thumb = css.match(/\.slider input::-webkit-slider-thumb \{[^}]*\}/)?.[0] ?? "";
  assert.match(thumb, /-webkit-appearance: none/, "webkit 손잡이에 -webkit-appearance:none이 없다");
  assert.match(thumb, /(?<!-webkit-)appearance: none/, "webkit 손잡이에 무접두사 appearance:none이 없다");
  assert.match(thumb, /background-clip: padding-box/, "손잡이 배경 클립이 padding-box가 아니다");
  assert.match(thumb, /box-shadow: none/, "손잡이 기본 그림자 제거가 없다");
  const track = css.match(/\.slider input::-webkit-slider-runnable-track \{[^}]*\}/)?.[0] ?? "";
  assert.match(track, /appearance: none/, "runnable-track에 appearance:none이 없다");
});

test("손잡이 선택 버튼은 정밀 조정 안에 있고 기본 도크 이동 단위에는 없다", () => {
  const portable = js.slice(js.indexOf('<div class="range-portable">'), js.indexOf('<details class="range-fine">'));
  assert.doesNotMatch(portable, /handlePicker/, "손잡이 선택 버튼이 기본 도크에 남아 있다");
  const fine = js.slice(js.indexOf('<div class="range-fine-controls">'), js.indexOf('<div class="range-inputs"'));
  assert.match(fine, /handlePicker\(\)/, "손잡이 선택 버튼이 정밀 조정 안에 없다");
});
