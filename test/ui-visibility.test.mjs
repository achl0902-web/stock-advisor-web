import { palettes as expectedPalettes } from "./fixtures/palettes.mjs";
import { JSDOM } from "jsdom";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const tokens = read("assets/tokens.css");
const css = read("assets/app.css");
const theme = read("assets/theme.js");
const assets = read("assets/view-assets.js");
const quotes = read("src/chart-app.jsx");
const heatmap = read("src/heatmap-panel.jsx");
const page = read("index.html") + read("assets/market.css");

function paletteTokens() {
  const palettes = new Map();
  let base = {};
  for (const match of tokens.matchAll(/:root(?:\[data-palette="([^"]+)"\])?\s*\{([^}]+)\}/g)) {
    const vars = Object.fromEntries(
      [...match[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
    );
    if (!match[1]) { base = { ...base, ...vars }; continue; }
    palettes.set(match[1], { ...base, ...vars });
  }
  return palettes;
}

function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i);
  const channels = hex.slice(1).match(/../g).map((v) => parseInt(v, 16) / 255);
  const linear = channels.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a, b) {
  const levels = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (levels[0] + 0.05) / (levels[1] + 0.05);
}

test("모든 화면 모양의 입력 경계 3:1 및 글자 4.5:1 대비를 유지한다", () => {
  const palettes = paletteTokens();
  for (const id of expectedPalettes) {
    assert.ok(palettes.has(id), "기존 사용자 선택 보존: " + id);
  }
  for (const [name, palette] of palettes) {
    for (const surface of ["--panel", "--raised"]) {
      assert.ok(contrast(palette["--line-strong"], palette[surface]) >= 3,
        name + ": " + surface + " controls need a 3:1 visible boundary");
    }
    for (const text of ["--ink", "--sub", "--dim", "--up-ink", "--down-ink", "--flat", "--warn", "--virtual"]) {
      for (const surface of ["--bg", "--panel", "--raised"]) {
        assert.ok(contrast(palette[text], palette[surface]) >= 4.5,
          name + ": " + text + " on " + surface + " needs a 4.5:1 contrast");
      }
    }
    assert.ok(contrast(palette["--accent-ink"], palette["--accent"]) >= 4.5, name + ": text on the accent needs 4.5:1");
    assert.notEqual(palette["--warn"], palette["--accent"],
      name + ": warnings must not use the primary action color");
    assert.notEqual(palette["--virtual"], palette["--up"], name + ": hypothetical values must not look like gains");
  }
});

test("브랜드 포인트는 테마 선택기와 실제 토큰이 일치한다", () => {
  const dom = new JSDOM("", { runScripts: "outside-only" });
  try {
    dom.window.eval(theme);
    const options = dom.window.saTheme.themes;
    const tokens = paletteTokens();
    assert.deepEqual(Array.from(options, t => t.id).sort(), [...tokens.keys()].sort());
    assert.deepEqual(Array.from(options, t => t.id), expectedPalettes);
    for (const { id, base, panel, accent } of options) {
      const values = tokens.get(id);
      assert.equal(base.toLowerCase(), values["--bg"].toLowerCase(), id);
      assert.equal(panel.toLowerCase(), values["--panel"].toLowerCase(), id);
      // 옵시디언의 선택 강조는 밝은 본문 잉크가 아닌 샴페인색이다.
      const mark = id === "obsidian" ? values["--gilt"] : values["--accent"];
      assert.equal(accent.toLowerCase(), mark.toLowerCase(), id);
      if (["obsidian", "silver", "swiss", "grain", "folio"].includes(id)) {
        for (const color of ["--up", "--down"]) {
          assert.ok(contrast(values[color], "#FFFFFF") >= 4.5, id + ": 캔들 현재가 흰 글자");
          assert.ok(contrast(values[color], values["--panel"]) >= 3, id + ": 캔들과 시세판 배경");
        }
      }
    }
  } finally { dom.window.close(); }
  assert.match(theme, /\.theme-btn\{width:44px;height:44px/);
  assert.match(theme, /focus-visible/);
});

test("완료 기록은 투명도 대신 명시적 보조색으로 표현한다", () => {
  assert.doesNotMatch(css, /\.dates \.done\s*\{[^}]*opacity\s*:/);
  assert.doesNotMatch(css, /\.rung\.done\s+:is\([^)]+\)\s*\{[^}]*opacity\s*:/);
  assert.match(css, /\.dates \.done \.dday\s*\{[^}]*color:\s*var\(--dim\)/);
});

test("자산 기간 조작은 하단 도크 하나로 단일화하고 기존 날짜·슬라이더를 보존한다", () => {
  assert.match(assets, /<div class="range-portable">/);
  assert.match(assets, /<details class="range-fine">/);
  assert.doesNotMatch(assets, /range-custom/);
  assert.doesNotMatch(assets, /range-float/);
  assert.match(assets, /\$\{datePicker\("from"/);
  assert.match(assets, /\$\{datePicker\("to"/);
  assert.match(assets, /\$\{sliderBox\(t, w\)\}/);
  assert.doesNotMatch(assets, /data-dock-dates/);
  assert.match(assets, /data-dock-more/);
  assert.match(assets, /periodDock\(\);/);
  assert.match(css, /\.period-dock-settings\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(css, /\.date-select\s*\{[^}]*border:\s*1px solid var\(--line-strong\)/);
});

test("시세와 차트 색상이 팔레트에 반응하고 작은 화면에서 정보가 줄바꿈된다", () => {
  assert.match(quotes, /UP_COLOR = "var\(--up\)"/);
  assert.match(quotes, /DOWN_COLOR = "var\(--down\)"/);
  assert.match(heatmap, /backgroundColor: missing \? "var\(--panel\)" : tileFill\(row.change\)/);
  assert.match(heatmap, /var\(--up\)/);
  assert.match(heatmap, /var\(--down\)/);
  assert.match(quotes, /up: e\("--up"\)/); // canvas용 실제 색상
  assert.match(quotes, /down: e\("--down"\)/);
  assert.match(page, /\.nested-title, \.nested-label \{[^}]*color: var\(--ink\);/);
  assert.match(page, /\.extended-note\s*\{[^}]*-webkit-line-clamp:\s*2/);
  assert.match(page, /max-width:\s*380px/);
});
