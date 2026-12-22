import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("자산 날짜 선택기는 고정 폭 카드와 투명한 native 입력을 사용하며 아주 좁을 때만 세로 배치한다", () => {
  const css = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
  const markup = readFileSync(new URL("../assets/view-assets.js", import.meta.url), "utf8");
  assert.match(css, /\.period-dock-settings\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.range-inputs\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.date-select\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.date-select input\s*\{[^}]*position:\s*absolute;[^}]*max-width:\s*100%;[^}]*opacity:\s*0/);
  assert.match(css, /@media \(max-width:\s*360px\)\s*\{\s*\.range-inputs\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(markup, /data-date-value="\$\{end\}"/);
  assert.match(markup, /data-date="\$\{end\}"/);
  assert.match(markup, /\[data-date-value="from"\]/);
  assert.match(markup, /\[data-date-value="to"\]/);
});

test("모바일 차트 전체 화면 단추와 가로 모드 크기 보정 스타일이 존재한다", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8") + readFileSync(new URL("../assets/market.css", import.meta.url), "utf8");
  assert.match(html, /#root \.fnc-btn-fullscreen\s*\{[^}]*44px/);
  assert.match(html, /orientation:\s*landscape/);
});

test("모바일 하단 도크가 기간 조작의 유일한 영역이고 range 입력은 복제하지 않는다", () => {
  const css = readFileSync(new URL("../assets/tokens.css", import.meta.url), "utf8");
  const appCss = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
  const assets = readFileSync(new URL("../assets/view-assets.js", import.meta.url), "utf8");
  // DS PR1: Gen1 모바일 도크 블록은 삭제됐다 — 모바일 정의는 F P2 유리 알약이 맡고,
  // 도크에서 살아남은 격자→플렉스 전환만 유리 알약 블록으로 이전했다.
  assert.match(css, /@media \(max-width: 1023px\)[\s\S]*?\.tabbar\s*\{[^}]*bottom:\s*calc\(12px \+ env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(css, /\.tabbar a\s*\{[^}]*display:\s*flex/);
  assert.doesNotMatch(assets, /\bonresize\s*=/);
  assert.doesNotMatch(assets, /range-float/);
  assert.doesNotMatch(appCss, /range-float/);
  // 스크롤에 따라 물러나는 것은 슬라이더 칸의 높이뿐이다. 노드를 옮기거나 새로 만들지 않는다(동작은 test-browser/continuity.test.mjs).
  assert.match(assets, /dock\.classList\.add\("is-tucked"\)/);
  assert.match(assets, /movePreservingFocus\(portable, dock\.querySelector\("\[data-dock-slider\]"\)\)/);
  assert.match(assets, /active\.focus\(\{ preventScroll: true \}\)/);
  assert.equal((assets.match(/\$\{sliderBox\(t, w\)\}/g) || []).length, 1);
  assert.match(assets, /view\.querySelectorAll\("\.range"\)\.forEach\(sec => \{ if \(!sec\.querySelector\("\*"\)\) sec\.remove\(\); \}\)/);
  assert.match(appCss, /\.period-dock\s*\{[^}]*position:\s*fixed/);
  assert.match(appCss, /\.period-dock-settings\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(appCss, /\.period-dock-presets\s*\{[^}]*display:\s*flex/);
});

test("320·375·390px 자산 조작부는 한 줄 강제 없이 배치하고 주요 터치 대상으로 44px을 확보한다", () => {
  const css = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
  const tokens = readFileSync(new URL("../assets/tokens.css", import.meta.url), "utf8");
  assert.match(css, /\.compare-picks\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.period-dock-presets\s*\{[^}]*display:\s*flex/);
  assert.match(css, /@media \(max-width: 390px\)\s*\{[^}]*\.account > \.panel-h\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.compare-pick\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.compare-pick:focus-visible\s*\{/);
  assert.match(css, /\.range-fine > summary\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.range-step-pair button\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.slider input::-webkit-slider-thumb\s*\{[^}]*width:\s*44px;\s*height:\s*44px/);
  assert.match(css, /\.purpose summary\s*\{[^}]*min-height:\s*44px/);
  // DS PR1: 모바일 탭 높이는 유리 알약 블록의 --tab-h: 62px이 정하고, 하단 여백이 safe-area를 먹는다.
  assert.match(tokens, /@media \(max-width: 1023px\)[\s\S]*?:root\s*\{\s*--tab-h:\s*62px/);
  assert.match(tokens, /\.tabbar\s*\{[^}]*bottom:\s*calc\(12px \+ env\(safe-area-inset-bottom, 0px\)\)/);
});

test("P2 모바일의 차트 정보와 조작은 분리하고, 320px에서 수치가 잘리지 않게 한다", () => {
  const css = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
  const assets = readFileSync(new URL("../assets/view-assets.js", import.meta.url), "utf8");
  const chart = readFileSync(new URL("../assets/chart.js", import.meta.url), "utf8");
  assert.match(css, /\.ln-inspect button\s*\{[^}]*min-width:\s*44px;\s*min-height:\s*48px/);
  assert.match(css, /@media \(pointer: coarse\)\s*\{\s*\.ln-tip\s*\{[^}]*display:\s*none/);
  assert.match(css, /@media \(max-width: 360px\)\s*\{\s*\.perf\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /@media \(max-width: 390px\)\s*\{\s*\.hold-top\s*\{[^}]*flex-wrap:\s*wrap/);
  const header = readFileSync(new URL("../assets/header.css", import.meta.url), "utf8");
  assert.match(header, /\.icon-btn\s*\{[^}]*width:\s*44px;\s*height:\s*44px/);
  assert.match(header, /\.sync-open\s*\{[^}]*min-width:\s*0;\s*min-height:\s*44px/);
  assert.match(css, /\.chip\s*\{[^}]*height:\s*44px/);
  assert.match(css, /@media \(max-width: 390px\)\s*\{[^}]*\.tiles dd\s*\{[^}]*white-space:\s*normal/);
  assert.match(assets, /aria-valuetext="\$\{esc\(spokenDate\(w.from\)\)\}"/);
  assert.match(assets, /setAttribute\("aria-valuetext", spokenDate\(t\[a\]\)\)/);
  assert.match(css, /\.slider input\s*\{[^}]*touch-action:\s*none/);
  assert.doesNotMatch(assets, /scrollTo\(0, dragY\)/, "슬라이더 제스처가 페이지 전체 스크롤을 강제 복구하지 않는다");
  assert.match(chart, /data-line-step="-1"/);
  assert.match(chart, /aria-live="polite"/);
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
  assert.match(chart, /className:\s*"quick-symbols"/);
});
