import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("모바일 차트 전체 화면 단추와 가로 모드 크기 보정 스타일이 존재한다", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8") + readFileSync(new URL("../assets/market.css", import.meta.url), "utf8");
  assert.match(html, /#root \.fnc-btn-fullscreen\s*\{[^}]*44px/);
  assert.match(html, /orientation:\s*landscape/);
});

test("320·375·390px 자산 조작부는 한 줄 강제 없이 배치하고 주요 터치 대상으로 44px을 확보한다", () => {
  const css = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
  assert.match(css, /\.compare-picks\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /@media \(max-width: 390px\)\s*\{[^}]*\.account > \.panel-h\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.compare-pick:focus-visible\s*\{/);
  assert.match(css, /\.range-fine > summary\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.slider input::-webkit-slider-thumb\s*\{[^}]*width:\s*44px;\s*height:\s*44px/);
  assert.match(css, /\.purpose summary\s*\{[^}]*min-height:\s*44px/);
});

test("P2 모바일의 차트 정보와 조작은 분리하고, 320px에서 수치가 잘리지 않게 한다", () => {
  const css = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
  assert.match(css, /\.ln-inspect button\s*\{[^}]*min-width:\s*44px;\s*min-height:\s*48px/);
  assert.match(css, /@media \(pointer: coarse\)\s*\{\s*\.ln-tip\s*\{[^}]*display:\s*none/);
  assert.match(css, /@media \(max-width: 360px\)\s*\{\s*\.perf\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /@media \(max-width: 390px\)\s*\{\s*\.hold-top\s*\{[^}]*flex-wrap:\s*wrap/);
  const header = readFileSync(new URL("../assets/header.css", import.meta.url), "utf8");
  assert.match(header, /\.icon-btn\s*\{[^}]*width:\s*44px;\s*height:\s*44px/);
  assert.match(header, /\.sync-open\s*\{[^}]*min-width:\s*0;\s*min-height:\s*44px/);
  assert.match(css, /\.chip\s*\{[^}]*height:\s*44px/);
  assert.match(css, /@media \(max-width: 390px\)\s*\{[^}]*\.tiles dd\s*\{[^}]*white-space:\s*normal/);
  assert.match(css, /\.slider input\s*\{[^}]*touch-action:\s*none/);
});

test("P3 시장 차트는 모바일에서 44px 가로축 조작과 종목 빠른 선택을 제공한다", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8") + readFileSync(new URL("../assets/market.css", import.meta.url), "utf8");
  const chart = readFileSync(new URL("../src/chart-app.jsx", import.meta.url), "utf8");
  assert.match(html, /\.quick-pick\s*\{[^}]*min-height:\s*44px/);
  assert.match(html, /\.chart-mobile-nav button\s*\{[^}]*min-height:\s*44px/);
  assert.match(html, /#root \.fnc-chip\s*\{[^}]*min-height:\s*44px/);
  assert.match(html, /\.market-links a\s*\{[^}]*min-height:\s*44px/);
  assert.match(chart, /legendValues:\s*i\s*\?\s*"crosshair"\s*:\s*"always"/);
  assert.match(chart, /settings:\s*\{\s*navigationButtons:\s*!i\s*\}/);
  assert.match(chart, /chart\.scrollBars\(direction === "past" \? -page : page\)/);
  assert.match(chart, /chart\.scrollToRealtime\(\)/);
});
