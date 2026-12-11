// 기간 도크 회귀: 미니차트·손잡이·선택 구간·날짜가 같은 좌표계를 쓰는지
// getBoundingClientRect 수치로 확인한다. DOM 존재나 path 데이터만으로는 부족하다.
// (실제 iPhone Safari는 이 파일로 검증하지 않는다 — WebKit headless와 구분해 기록한다.)
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { launchBrowser, serveDemo, root } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

const approx = (actual, expected, tol, label) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: 실제 ${actual}, 기대 ${expected} (허용 ±${tol})`);
const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? "webkit" : "chromium";
const shotDir = resolve(root, "browser-artifacts", "period-dock-regression", engine);

const geometry = (page) => page.evaluate(() => {
  const slider = document.querySelector(".period-dock .slider");
  const overview = document.querySelector(".period-dock .slider-overview");
  const track = document.querySelector(".period-dock .slider-track");
  const from = slider.querySelector('[data-end="from"]');
  const to = slider.querySelector('[data-end="to"]');
  const r = (el) => { const b = el.getBoundingClientRect(); return { left: +b.left.toFixed(1), width: +b.width.toFixed(1), height: +b.height.toFixed(1), right: +b.right.toFixed(1) }; };
  return {
    slider: r(slider), overview: r(overview), track: r(track),
    dockHeight: +document.querySelector(".period-dock").getBoundingClientRect().height.toFixed(1),
    fromValue: +from.value, toValue: +to.value, max: +from.max,
    fromText: from.getAttribute("aria-valuetext"), toText: to.getAttribute("aria-valuetext"),
    a: parseFloat(slider.style.getPropertyValue("--a")), b: parseFloat(slider.style.getPropertyValue("--b")),
    dates: document.querySelector("[data-dock-dates]")?.textContent,
    periodLabel: document.querySelector("[data-trend-summary] .asset-period-label")?.textContent || "",
  };
});
const yy = (spoken) => { const m = spoken.match(/(\d{4})년 (\d{1,2})월 (\d{1,2})일/); return `${m[1].slice(2)}.${m[2].padStart(2, "0")}.${m[3].padStart(2, "0")}`; };
// 손잡이의 실제 그려진 중심: 네이티브 thumb는 입력 너비 안에서
// [22px, 너비-22px]을 이동한다. 드래그로 이 좌표에 손잡이가 있는지 확인한다.
const thumbCenter = (g, end) => {
  const ratio = end === "from" ? g.fromValue / g.max : g.toValue / g.max;
  return g.track.left + ratio * g.track.width;
};

test("미니차트가 슬라이더 유효 가로축과 일치하고 전체 기간 선택 시 손잡이가 양 끝에 있다", { timeout: 120_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    await mkdir(shotDir, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(server.url, { waitUntil: "networkidle" });
    await page.locator(".period-dock .slider").waitFor();

    // 1. 미니차트·트랙이 슬라이더의 전체 유효 가로축과 일치한다.
    const g0 = await geometry(page);
    approx(g0.overview.width, g0.slider.width - 44, 1.5, "미니차트 너비가 슬라이더 유효 가로축과 다름");
    approx(g0.overview.left, g0.slider.left + 22, 1.5, "미니차트 왼쪽이 슬라이더 축 시작과 다름");
    approx(g0.overview.height, 22, 1, "미니차트 높이");
    approx(g0.track.left, g0.slider.left + 22, 1.5, "트랙 왼쪽이 슬라이더 축 시작과 다름");
    approx(g0.track.width, g0.slider.width - 44, 1.5, "트랙 너비가 슬라이더 유효 가로축과 다름");

    // 2. 기본 도크는 손잡이 버튼 없이 날짜 줄 하나로만 날짜를 표시한다.
    assert.equal(await page.locator(".period-dock [data-select-end]:visible").count(), 0, "기본 도크에 시작일·종료일 버튼이 보인다");
    assert.equal(await page.locator(".period-dock [data-handle-date]:visible").count(), 0, "기본 도크에 날짜가 중복 표시된다");
    assert.ok(await page.locator("[data-dock-dates]").isVisible(), "기본 도크에 간결한 날짜 표시가 없다");
    assert.equal(g0.dates, `${yy(g0.fromText)} ~ ${yy(g0.toText)}`, "도크 날짜 줄이 손잡이 날짜와 다름");
    // 손잡이 버튼이 빠진 도크는 이전(186.6px)보다 작아진다. 무너지지 않았는지도 함께 본다.
    assert.ok(g0.dockHeight < 160, `도크 높이가 줄지 않음: ${g0.dockHeight}px`);
    assert.ok(g0.dockHeight > 100, `도크가 무너짐: ${g0.dockHeight}px`);
    await page.locator(".period-dock").screenshot({ path: resolve(shotDir, "assets-dock-390.png") });

    // 3. 전체 기간 선택: 양쪽 손잡이가 각각 좌우 끝에 있고 날짜·막대가 일치한다.
    await page.locator('[data-dock-period="all"]').click();
    const g1 = await geometry(page);
    assert.equal(g1.fromValue, 0, "전체 기간인데 시작 손잡이가 왼쪽 끝이 아님");
    assert.equal(g1.toValue, g1.max, "전체 기간인데 종료 손잡이가 오른쪽 끝이 아님");
    approx(thumbCenter(g1, "from"), g1.track.left, 2, "전체 기간 시작 손잡이 중심이 트랙 왼쪽 끝이 아님");
    approx(thumbCenter(g1, "to"), g1.track.right, 2, "전체 기간 종료 손잡이 중심이 트랙 오른쪽 끝이 아님");
    assert.equal(g1.a, 0, "전체 기간 선택 막대 시작이 0%가 아님");
    assert.equal(g1.b, 100, "전체 기간 선택 막대 끝이 100%가 아님");
    assert.match(g1.periodLabel, /성과 기간/, "전체 기간 선택 후 성과 기간 표시가 없음");
    await page.locator(".period-dock .slider").screenshot({ path: resolve(shotDir, "assets-slider-all.png") });

    // 4. 실제 드래그: 시작 손잡이를 트랙 위에서 끌어 날짜가 움직이고 종료일은 그대로다.
    await page.locator('[data-dock-period="365"]').click();
    const before = await geometry(page);
    const dragY = (await page.locator(".period-dock .slider-track").boundingBox()).y + 2;
    const fromX = thumbCenter(before, "from");
    const toX = before.track.left + before.track.width * 0.6;
    await page.mouse.move(fromX, dragY);
    await page.mouse.down();
    await page.mouse.move(toX, dragY, { steps: 10 });
    await page.mouse.up();
    const after = await geometry(page);
    assert.ok(after.fromValue > before.fromValue, "시작 손잡이를 실제로 드래그해도 날짜가 움직이지 않음");
    assert.equal(after.toValue, before.toValue, "시작 손잡이 드래그가 종료일을 변경함");
    assert.notEqual(after.dates, before.dates, "드래그 후 도크 날짜 표시가 바뀌지 않음");
    assert.notEqual(after.fromText, before.fromText, "드래그 후 시작일 말풍선이 바뀌지 않음");

    // 5. 손잡이 선택은 상세 설정의 정밀 조정 안에 보존된다.
    await page.locator("[data-dock-more]").click();
    await page.locator(".range-fine > summary").click();
    assert.equal(await page.locator(".period-dock [data-select-end]:visible").count(), 2, "정밀 조정 안에 손잡이 선택 버튼이 없다");
    await page.locator('[data-select-end="from"]').click();
    assert.equal(await page.locator(".period-dock .slider").getAttribute("data-active-end"), "from");
    const fromThumb = page.locator('.period-dock .slider input[data-end="from"]');
    const spoken = await fromThumb.getAttribute("aria-valuetext");
    await fromThumb.focus();
    await page.keyboard.press("ArrowRight");
    assert.notEqual(await fromThumb.getAttribute("aria-valuetext"), spoken, "정밀 조정에서 손잡이 키보드 조작이 안 됨");

    // 6. 다섯 팔레트에서 프리셋 밑줄 선택 문법과 44px 터치 영역이 유지된다.
    await page.locator('[data-dock-period="all"]').click();
    for (const palette of ["default", "midnight", "stone", "porcelain", "editorial"]) {
      if (palette === "default") await page.evaluate(() => document.documentElement.removeAttribute("data-palette"));
      else await page.evaluate((p) => { document.documentElement.dataset.palette = p; }, palette);
      const pressed = page.locator('.period-dock-presets button[aria-pressed="true"]').first();
      const shadow = await pressed.evaluate((el) => getComputedStyle(el).boxShadow);
      assert.ok(/inset/.test(shadow) && /-2px/.test(shadow), `${palette}: 프리셋 선택 밑줄이 아님 (${shadow})`);
      const h = await pressed.evaluate((el) => el.getBoundingClientRect().height);
      assert.ok(h >= 44, `${palette}: 프리셋 터치 높이가 44px 미만 (${h})`);
      const more = await page.locator(".period-dock-more").evaluate((el) => { const b = el.getBoundingClientRect(); return [b.width, b.height]; });
      assert.ok(more[0] >= 44 && more[1] >= 44, `${palette}: 설정 진입점 터치 영역이 44px 미만`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("ETF 성과 비교가 자산과 동일한 기간 컴포넌트를 쓴다", { timeout: 90_000 }, async () => {
  const server = await serveDemo();
  let browser, ctx;
  try {
    browser = await launchBrowser();
    ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const origin = new URL(server.url).origin;
    const p = { schema: 1, currency: "KRW", basis: "vendor_adjusted_market_close", active: "426020", passive: "360750", asof: "2026-12-09", rows: [["2026-01-02", 100, 100], ["2026-11-02", 100, 100], ["2026-12-08", 120, 110], ["2026-12-09", 130, 115]] };
    const md = "# TIME 미국S&P500액티브 (426020) 구성 변경 이력\n- 데이터: 테스트\n## 리밸런싱 일지 (0회)\n";
    await mockProduction(ctx, origin, { extraRaw: { "etfwatch/reports/426020.md": md, "etfwatch/reports/426020_performance.json": p } });
    const page = await ctx.newPage();
    await page.goto(`${origin}/log.html#/market/etf`);
    await page.locator("[data-etf-comparison]").waitFor();
    await page.locator(".period-dock .slider").waitFor();

    const g0 = await geometry(page);
    approx(g0.overview.width, g0.slider.width - 44, 1.5, "ETF 미니차트 너비가 슬라이더 유효 가로축과 다름");
    approx(g0.overview.left, g0.slider.left + 22, 1.5, "ETF 미니차트 왼쪽이 슬라이더 축 시작과 다름");
    assert.equal(await page.locator(".period-dock [data-select-end]:visible").count(), 0, "ETF 기본 도크에 시작일·종료일 버튼이 보인다");
    assert.equal(await page.locator(".period-dock .slider").count(), 1, "ETF 도크 슬라이더가 하나가 아님");
    await page.locator(".period-dock").screenshot({ path: resolve(shotDir, "etf-dock-390.png") });

    await page.locator('.period-dock [data-dock-period="all"]').click();
    const g1 = await geometry(page);
    assert.equal(g1.fromValue, 0, "ETF 전체 기간인데 시작 손잡이가 왼쪽 끝이 아님");
    assert.equal(g1.toValue, g1.max, "ETF 전체 기간인데 종료 손잡이가 오른쪽 끝이 아님");
    assert.match(await page.locator("[data-etf-comparison]").innerText(), /\+15\.00%p/, "ETF 전체 기간 초과수익률이 바뀌지 않음");
    await page.locator('[data-dock-more]').click();
    await page.locator(".period-dock-settings .range-fine summary").click();
    await page.locator('.period-dock-settings [data-date="from"]').fill("2026-12-08");
    assert.match(await page.locator("[data-etf-comparison]").innerText(), /\+3\.79%p/, "ETF 날짜 직접 입력이 성과에 반영되지 않음");
  } finally {
    await ctx?.close();
    await browser?.close();
    await server.close();
  }
});
