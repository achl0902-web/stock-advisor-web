import { demoPalettes } from "../test/fixtures/palettes.mjs";
import { assertSelection } from "./helpers/selection.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

import { launchBrowser, serveDemo, root } from "./helpers/browser.mjs";

async function inspectLayout(page) {
  return page.evaluate(async () => {
    // 도크 높이가 하단 여백 변수에 반영될 때까지 기다린다. 설정 안의
    // details(날짜·증여)를 열면 도크가 커지는데, 높이는 ResizeObserver가
    // 다음 프레임에 맞추므로 1프레임만 기다리면 부하 상황에서 동기화 전에
    // 측정해 마지막 콘텐츠가 가려진 것으로 나올 수 있다. 측정값 자체는
    // 바꾸지 않고 앱의 비동기 동기화가 끝난 뒤에 측정한다.
    const dockEl = document.querySelector(".period-dock");
    if (dockEl && document.documentElement.classList.contains("has-period-dock")) {
      for (let i = 0; i < 40; i++) {
        const h = Math.ceil(dockEl.getBoundingClientRect().height);
        const v = parseFloat(document.documentElement.style.getPropertyValue("--period-dock-h")) || 0;
        if (h === v) break;
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise(requestAnimationFrame);
    const rect = (element) => {
      const r = element.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const settings = document.querySelector(".period-dock-settings");
    const settingsRect = settings && !settings.hidden ? rect(settings) : null;
    const fields = [...document.querySelectorAll(".range-inputs .date-select")].map(rect);
    const visibleDates = [...document.querySelectorAll(".range-inputs .date-value")].map((el) => ({
      value: el.textContent.trim(),
      clipped: el.scrollWidth > el.clientWidth + 1,
    }));
    const targets = [...document.querySelectorAll(
      ".compare-pick, .range-handles button, .range-step-mode button, .range-step-pair button, .range-inputs .date-select, .period-dock-presets button, .period-dock-more, .tabbar a",
    )].filter((el) => el.getClientRects().length).map((el) => ({
      name: el.getAttribute("aria-label") || el.textContent.trim(),
      ...rect(el),
    }));
    const dock = rect(document.querySelector(".tabbar"));
    const periodDock = rect(document.querySelector(".period-dock"));
    const end = rect([...document.querySelectorAll("#view > *")].filter((el) => !el.classList.contains("period-dock")).at(-1));
    return {
      viewport: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      settings: settingsRect,
      fields,
      visibleDates,
      targets,
      dock,
      periodDock,
      end,
      sliderVisible: !!document.querySelector(".period-dock .slider")?.getClientRects().length,
    };
  });
}

test("자산 페이지는 실제 모바일 렌더링에서 날짜·카드·도크 넘침이 없다", { timeout: 120_000 }, async () => {
  const server = await serveDemo();
  let browser;
  const failures = [];
  try {
    browser = await launchBrowser();
    for (const width of [320, 375, 390, 430]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      try {
        const response = await page.goto(server.url, { waitUntil: "networkidle" });
        assert.equal(response?.status(), 200, "가상 데이터 미리보기 HTML 응답 오류");
        await page.locator(".period-dock .slider").waitFor({ timeout: 10_000 });
        await page.locator("[data-dock-more]").click();
        await page.locator(".range-fine > summary").click();
        const m = await inspectLayout(page);
        const problems = [];
        if (m.documentWidth > m.viewport + 1) {
          problems.push(`가로 넘침 ${m.documentWidth - m.viewport}px`);
        }
        if (!m.sliderVisible) problems.push("기간 슬라이더가 보이지 않음");
        if (!m.settings) problems.push("도크 설정이 열리지 않음");
        if (m.fields.length !== 2) problems.push("시작일·종료일 필드가 2개가 아님");
        if (m.settings && m.fields.some((r) => r.left < m.settings.left - 1 || r.right > m.settings.right + 1)) {
          problems.push("날짜 입력칸이 설정 패널 밖으로 나감");
        }
        if (m.fields.length === 2) {
          const [a, b] = m.fields;
          if (a.left < b.right - 1 && b.left < a.right - 1
              && a.top < b.bottom - 1 && b.top < a.bottom - 1) {
            problems.push("날짜 입력칸이 서로 겹침");
          }
        }
        if (m.visibleDates.some((x) => x.clipped)) {
          problems.push("연도가 포함된 날짜 값이 말줄임 처리됨");
        }
        for (const item of m.targets) {
          if (item.width < 44 || item.height < 44) {
            problems.push(`44px 조작 목표 미달: ${item.name} ${item.width}×${item.height}`);
          }
        }
        if (m.end.bottom > m.periodDock.top - 8) {
          problems.push("끝까지 스크롤해도 마지막 콘텐츠가 하단 도크에 가림");
        }
        if (problems.length) {
          await mkdir(resolve(root, "browser-artifacts"), { recursive: true });
          await page.screenshot({ path: resolve(root, `browser-artifacts/assets-${width}.png`), fullPage: true });
          failures.push({ width, problems });
        }
        // 설정을 닫은 뒤에도 마지막 콘텐츠가 도크에 가리지 않아야 한다.
        await page.locator("[data-dock-more]").click();
        const closed = await inspectLayout(page);
        if (closed.end.bottom > closed.periodDock.top - 8) {
          failures.push({ width, problems: ["설정을 닫은 뒤 마지막 콘텐츠가 하단 도크에 가림"] });
        }
      } finally {
        await context.close();
      }
    }
    assert.deepEqual(failures, [], JSON.stringify(failures, null, 2));
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("실제 DOM에서 계좌·기간 조작은 성과에 반영되고 슬라이더는 열린 채 유지된다", { timeout: 30_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const response = await page.goto(server.url, { waitUntil: "networkidle" });
    assert.equal(response?.status(), 200, "가상 데이터 미리보기 HTML 응답 오류");
    await page.locator(".period-dock .slider").waitFor({ timeout: 10_000 });
    const total = page.locator(".account [data-total]");
    const investmentReturn = page.locator(".account .perf > div").last().locator("b");
    const before = {
      total: await total.innerText(),
      investmentReturn: await investmentReturn.innerText(),
    };
    await page.locator("[data-dock-more]").click();
    await page.locator('[data-compare-key="pension"]').click();
    assert.equal(await page.locator('[data-compare-key="pension"]').getAttribute("aria-pressed"), "true");
    assert.notEqual(await total.innerText(), before.total, "계좌 토글에 평가액 합계가 연동되지 않음");
    assert.notEqual(await investmentReturn.innerText(), before.investmentReturn, "계좌 토글에 투자수익률이 연동되지 않음");
    assert.ok(await page.locator(".period-dock .slider").isVisible(), "계좌 토글 후에도 도크 슬라이더가 보임");
    const oldRange = await page.locator(".period-dock .slider input[data-end=from]").getAttribute("aria-valuetext");
    await page.locator(".period-dock-presets button").filter({ hasText: "1주" }).click();
    assert.notEqual(await page.locator(".period-dock .slider input[data-end=from]").getAttribute("aria-valuetext"), oldRange);
    assert.equal(await page.locator("[data-dock-dates]").count(), 0);
    assert.ok(await page.locator(".period-dock .slider").isVisible(), "프리셋 전환 후에도 도크 슬라이더가 보임");
    assert.equal(await page.getByText("선택 계좌 구성", { exact: true }).count(), 0);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("계좌 선택 시 도크 미니차트 없이 본문 평가액 차트가 갱신된다", { timeout: 30_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const response = await page.goto(server.url, { waitUntil: "networkidle" });
    assert.equal(response?.status(), 200, "가상 데이터 미리보기 HTML 응답 오류");
    await page.locator(".period-dock .slider").waitFor({ timeout: 10_000 });
    const chart = page.locator("[data-trend-chart] svg").first();
    const before = await chart.innerHTML();
    assert.ok(before, "본문 평가액 차트가 있다");
    assert.equal(await page.locator(".slider-overview").count(), 0);
    await page.locator("[data-dock-more]").click();
    await page.locator('[data-compare-key="pension"]').click();
    assert.notEqual(await chart.innerHTML(), before, "계좌 선택에 따라 본문 평가액 차트가 바뀐다");
    assert.equal(await page.locator(".slider-overview").count(), 0);
    await page.locator('[data-compare-key="pension"]').click();
    await page.locator(".line.is-moving").waitFor({ state: "detached" }); // 선이 옮겨 가는 짧은 움직임이 끝난 뒤의 최종 그림
    // WebKit은 지운 style을 빈 속성으로 남긴다. 그림에는 영향이 없어 비교에서만 뺀다.
    assert.equal((await chart.innerHTML()).replaceAll(' style=""', ""), before, "계좌 선택 복원 시 본문 차트도 복원");
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("가로 모드·짧은 화면·200% 확대에서 설정 개방·키보드·날짜 입력 시 가림과 포커스 손실이 없다", { timeout: 120_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const check = async (page, label, maxOverflow = 1, checkElements = true) => {
      const state = await page.evaluate(() => {
        const rect = el => { const r = el.getBoundingClientRect(); return {top: r.top, bottom: r.bottom, left: r.left, right: r.right}; };
        const dock = document.querySelector(".period-dock");
        const tabbar = document.querySelector(".tabbar");
        const input = document.querySelector('.period-dock-settings [data-date="from"]');
        const cw = document.documentElement.clientWidth;
        const overflowing = [...document.querySelectorAll("body *")]
          .filter(e => { const r = e.getBoundingClientRect(); return r.right > cw + 1 || r.left < -1; })
          .map(e => e.closest(".donut") ? "donut" : `${e.tagName}.${typeof e.className === "string" ? e.className.slice(0, 40) : ""}`);
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          overflowing,
          dock: dock ? rect(dock) : null,
          tabbar: tabbar ? rect(tabbar) : null,
          input: input ? rect(input) : null,
          inputFocused: document.activeElement === input,
          settingsOpen: !document.querySelector(".period-dock-settings").hidden,
        };
      });
      assert.ok(state.settingsOpen, `${label}: 설정 패널이 열려야 한다`);
      assert.ok(state.input, `${label}: 시작일 입력이 있어야 한다`);
      assert.ok(state.inputFocused, `${label}: 날짜 입력에 포커스가 있어야 한다`);
      assert.ok(state.overflow <= maxOverflow, `${label}: 가로 넘침 ${state.overflow}px`);
      // CSS zoom 아래서는 getBoundingClientRect 좌표계와 clientWidth가
      // 달라져 요소별 넘침 판별이 무의미하다. 요소별 검사는 zoom 없는
      // 경우에만 한다.
      if (checkElements) assert.ok(state.overflowing.every(x => x === "donut"), `${label}: 도넛 밖 가로 넘침 ${JSON.stringify(state.overflowing)}`);
      // 포커스된 입력이 탭바에 가려지면 안 된다. 입력에 포커스를 두면
      // 브라우저가 스크롤해 보이게 하므로, 포커스 유지 + 탭바 비중첩을 확인한다.
      assert.ok(!state.tabbar || state.input.bottom <= state.tabbar.top + 1, `${label}: 날짜 입력이 탭바에 가려진다`);
      return state;
    };
    // 가로 모드: 844x390. 설정을 열고 날짜 입력에 포커스를 둔 뒤 끝까지 스크롤한다.
    {
      const ctx = await browser.newContext({viewport:{width:844, height:390}, isMobile:true, hasTouch:true, reducedMotion:"reduce"});
      const page = await ctx.newPage();
      try {
        await page.goto(server.url, {waitUntil:"networkidle"});
        await page.locator(".period-dock .slider").waitFor({timeout:10_000});
        await page.locator("[data-dock-more]").click();
        await page.locator(".range-fine > summary").click();
        await page.locator('.period-dock-settings [data-date="from"]').focus();
        const s = await check(page, "가로 모드");
        // A native date control can receive focus before WebKit's auto-scroll.
        // Capture geometry during the actual focus event, not after the UA
        // has had a chance to reveal it for us. The app must move only the pane.
        const focusReveal = await page.evaluate(() => {
          const pane = document.querySelector(".period-dock-settings");
          const input = pane.querySelector('[data-date="from"]');
          pane.querySelector(".range-fine > summary").focus({ preventScroll: true });
          pane.scrollTop = 0;
          const measure = () => {
            const field = input.getBoundingClientRect();
            const settings = pane.getBoundingClientRect();
            return { fieldTop: field.top, fieldBottom: field.bottom, paneTop: settings.top,
              paneBottom: settings.top + pane.clientTop + pane.clientHeight,
              tabTop: document.querySelector(".tabbar").getBoundingClientRect().top, pageY: scrollY };
          };
          const before = measure();
          let focused;
          input.addEventListener("focus", () => { focused = measure(); }, { once: true });
          input.focus({ preventScroll: true });
          return { before, focused };
        });
        assert.ok(focusReveal.before.fieldBottom > focusReveal.before.paneBottom + 1,
          `가로 모드: 포커스 전 입력이 일부 가려진 상태를 재현해야 한다 (${JSON.stringify(focusReveal)})`);
        assert.ok(focusReveal.focused, "가로 모드: 날짜 입력이 실제 포커스 이벤트를 받아야 한다");
        assert.ok(focusReveal.focused.fieldTop >= focusReveal.focused.paneTop - 1 &&
          focusReveal.focused.fieldBottom <= Math.min(focusReveal.focused.paneBottom, focusReveal.focused.tabTop) + 1,
          `가로 모드: 기본 스크롤 전에 날짜 입력이 설정 안에서 모두 보여야 한다 (${JSON.stringify(focusReveal)})`);
        assert.equal(focusReveal.focused.pageY, focusReveal.before.pageY, "가로 모드: 포커스 보정이 본문 위치를 바꾸면 안 된다");
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        const after = await page.evaluate(() => {
          const dock = document.querySelector(".period-dock").getBoundingClientRect();
          const last = [...document.querySelectorAll("#view > *")].filter(el => !el.classList.contains("period-dock")).at(-1).getBoundingClientRect();
          return {lastBottom: last.bottom, dockTop: dock.top};
        });
        assert.ok(after.lastBottom <= after.dockTop + 1, `가로 모드: 설정 개방 시 마지막 콘텐츠가 도크에 가려진다 (${JSON.stringify(after)})`);
        // Escape은 설정을 닫고 ⚙ 버튼으로 포커스를 되돌린다.
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("[data-dock-more]").getAttribute("aria-expanded"), "false");
        assert.equal(await page.locator(".period-dock-settings").isHidden(), true);
        assert.equal(await page.evaluate(() => document.activeElement?.dataset.dockMore !== undefined), true, "가로 모드: Escape 뒤 포커스가 ⚙ 버튼으로 돌아가야 한다");
        void s;
      } finally { await ctx.close(); }
    }
    // 짧은 화면: 390x500. 설정을 연 채 마지막 콘텐츠가 도크에 가려지지 않는다.
    {
      const ctx = await browser.newContext({viewport:{width:390, height:500}, isMobile:true, hasTouch:true, reducedMotion:"reduce"});
      const page = await ctx.newPage();
      try {
        await page.goto(server.url, {waitUntil:"networkidle"});
        await page.locator(".period-dock .slider").waitFor({timeout:10_000});
        await page.locator("[data-dock-more]").click();
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        const s = await page.evaluate(() => {
          const dock = document.querySelector(".period-dock").getBoundingClientRect();
          const last = [...document.querySelectorAll("#view > *")].filter(el => !el.classList.contains("period-dock")).at(-1).getBoundingClientRect();
          return {lastBottom: last.bottom, dockTop: dock.top, dockHeight: dock.height};
        });
        assert.ok(s.lastBottom <= s.dockTop + 1, `짧은 화면: 설정 개방 시 마지막 콘텐츠가 도크에 가려진다 (${JSON.stringify(s)})`);
      } finally { await ctx.close(); }
    }
    // 200% 확대: CSS zoom 2배. 가로 넘침 없이 슬라이더·설정·날짜 입력이 동작한다.
    {
      const ctx = await browser.newContext({viewport:{width:390, height:844}, isMobile:true, hasTouch:true, reducedMotion:"reduce"});
      const page = await ctx.newPage();
      try {
        await page.goto(server.url, {waitUntil:"networkidle"});
        await page.locator(".period-dock .slider").waitFor({timeout:10_000});
        await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
        assert.ok(await page.locator(".period-dock .slider").isVisible(), "200% 확대: 도크 슬라이더가 보여야 한다");
        // CSS zoom은 레이아웃 뷰포트를 줄여 고정 도크가 시각 뷰포트 밖에
        // 놓일 수 있다(Playwright 클릭의 스크롤 전제와 맞지 않음). 확대
        // 상태의 레이아웃·포커스 자체를 검증하려고 DOM 클릭으로 조작한다.
        await page.evaluate(() => document.querySelector("[data-dock-more]").click());
        await page.evaluate(() => document.querySelector(".range-fine > summary").click());
        await page.evaluate(() => document.querySelector('.period-dock-settings [data-date="from"]').focus());
        // 200% 확대에서는 도넛 차트의 기존 2px 반올림 넘침이 있다(main에서도
        // 동일). 요소별 좌표 검사는 CSS zoom 좌표계에서 무의미하므로 생략한다.
        const s = await check(page, "200% 확대", 2, false);
        void s;
      } finally { await ctx.close(); }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("자산·ETF 비교 화면을 벗어나면 도크 여백과 상태가 복원된다", { timeout: 120_000 }, async () => {
  const {mockProduction} = await import("./helpers/mock-production.mjs");
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const origin = new URL(server.url).origin;
    const dockState = page => page.evaluate(() => {
      const root = document.documentElement;
      const wrap = document.querySelector("main.wrap");
      const settings = document.querySelector(".period-dock-settings");
      return {
        dock: !!document.querySelector(".period-dock"),
        hasClass: root.classList.contains("has-period-dock"),
        dockH: root.style.getPropertyValue("--period-dock-h"),
        paddingBottom: wrap ? getComputedStyle(wrap).paddingBottom : null,
        settingsOpen: settings ? !settings.hidden : false,
      };
    });
    // 자산 화면: 도크가 붙고 하단 여백이 실제 도크 높이를 따른다.
    const ctx = await browser.newContext({viewport:{width:390, height:844}, isMobile:true, hasTouch:true, reducedMotion:"reduce"});
    await mockProduction(ctx, origin, {expanded:true, gift:true, fullRoutes:true, fixedTime:"2026-12-07T03:00:00Z"});
    const page = await ctx.newPage();
    try {
      await page.goto(origin + "/log.html#/assets", {waitUntil:"networkidle"});
      await page.locator(".period-dock .slider").waitFor({timeout:10_000});
      const on = await dockState(page);
      assert.equal(on.dock, true, "자산 화면에 도크가 있어야 한다");
      assert.equal(on.hasClass, true, "자산 화면에 has-period-dock이 있어야 한다");
      assert.match(on.dockH, /^\d+px$/, `도크 높이를 실측해 CSS 변수에 둔다 (${on.dockH})`);
      assert.ok(parseFloat(on.paddingBottom) > 100, `도크 높이만큼 하단 여백이 있어야 한다 (${on.paddingBottom})`);
      // 설정 개방 시 도크가 커지고 여백도 함께 커진다(고정 210px이면 모자란다).
      await page.locator("[data-dock-more]").click();
      const open = await dockState(page);
      assert.equal(open.settingsOpen, true);
      assert.ok(parseFloat(open.paddingBottom) > parseFloat(on.paddingBottom), `설정 개방 시 여백이 커져야 한다 (${on.paddingBottom} → ${open.paddingBottom})`);
      // 오늘로 이동하면 클래스·높이 변수·여백이 복원되고, 돌아오면 설정은 닫혀 있다.
      await page.goto(origin + "/log.html#/today");
      await page.locator(".today-page").waitFor({timeout:10_000});
      const off = await dockState(page);
      assert.equal(off.dock, false, "오늘 화면에 도크가 남으면 안 된다");
      assert.equal(off.hasClass, false, "오늘 화면에 has-period-dock이 남으면 안 된다");
      assert.equal(off.dockH, "", "오늘 화면에 도크 높이 변수가 남으면 안 된다");
      assert.ok(parseFloat(off.paddingBottom) < parseFloat(open.paddingBottom), `오늘 화면 여백이 복원돼야 한다 (${open.paddingBottom} → ${off.paddingBottom})`);
      await page.goto(origin + "/log.html#/assets");
      await page.locator(".period-dock .slider").waitFor({timeout:10_000});
      const back = await dockState(page);
      assert.equal(back.settingsOpen, false, "자산 화면으로 돌아오면 설정은 닫혀 있어야 한다");
    } finally { await ctx.close(); }
    // ETF 비교 화면: 도크가 붙었다가 벗어나면 같은 방식으로 복원된다.
    const ctx2 = await browser.newContext({viewport:{width:390, height:844}, reducedMotion:"reduce"});
    const p2 = await ctx2.newPage();
    try {
      const perf = {schema:1,currency:"KRW",basis:"vendor_adjusted_market_close",active:"426020",passive:"360750",asof:"2026-12-09",rows:[["2026-01-02",100,100],["2026-11-02",100,100],["2026-12-08",120,110],["2026-12-09",130,115]]};
      const md = "# TIME 미국S&P500액티브 (426020) 구성 변경 이력\n- 데이터: 테스트\n## 리밸런싱 일지 (0회)\n";
      await mockProduction(ctx2, origin, {extraRaw:{"etfwatch/reports/426020.md":md,"etfwatch/reports/426020_performance.json":perf}});
      await p2.goto(origin + "/log.html#/market/etf");
      await p2.locator(".period-dock").waitFor({timeout:10_000});
      const etfOn = await dockState(p2);
      assert.equal(etfOn.hasClass, true, "ETF 비교 화면에 has-period-dock이 있어야 한다");
      assert.match(etfOn.dockH, /^\d+px$/, "ETF 비교 화면에서도 도크 높이를 실측한다");
      await p2.goto(origin + "/log.html#/today");
      await p2.locator(".today-page").waitFor({timeout:10_000});
      const etfOff = await dockState(p2);
      assert.equal(etfOff.dock, false, "ETF 비교에서 오늘로 이동하면 도크가 남으면 안 된다");
      assert.equal(etfOff.hasClass, false, "ETF 비교에서 오늘로 이동하면 has-period-dock이 남으면 안 된다");
      assert.equal(etfOff.dockH, "", "ETF 비교에서 오늘로 이동하면 도크 높이 변수가 남으면 안 된다");
    } finally { await ctx2.close(); }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("WCAG 2.2: 기간 손잡이를 키보드로 조작하고 모든 테마의 기본 텍스트 대비를 보장한다", { timeout: 30_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const response = await page.goto(server.url, { waitUntil: "networkidle" });
    assert.equal(response?.status(), 200);
    await page.locator(".period-dock .slider").waitFor({ timeout: 10_000 });
    const thumb = page.locator('.period-dock input[data-end="from"]');
    const before = await thumb.getAttribute("aria-valuetext");
    await thumb.focus();
    await page.keyboard.press("ArrowRight");
    assert.notEqual(await thumb.getAttribute("aria-valuetext"), before, "키보드 방향키가 시작일을 변경하지 못함");
    assert.ok(await page.locator(".period-dock .slider").isVisible(), "키보드 조작 후에도 도크 슬라이더가 보임");

    const scores = await page.evaluate((themes) => {
      const luminance = (hex) => {
        const rgb = hex.match(/[0-9a-f]{2}/gi).map((x) => parseInt(x, 16) / 255);
        const linear = rgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      };
      const contrast = (a, b) => {
        const x = luminance(a), y = luminance(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      };
      return themes.flatMap((palette) => {
        if (palette === "default") document.documentElement.removeAttribute("data-palette");
        else document.documentElement.dataset.palette = palette;
        const tokens = getComputedStyle(document.documentElement);
        const color = (name) => tokens.getPropertyValue(`--${name}`).trim();
        return ["ink", "sub", "dim"].flatMap((fg) => ["panel", "raised"].map((bg) => ({
          palette, fg, bg, contrast: contrast(color(fg), color(bg)),
        })));
      });
    }, demoPalettes);
    const insufficient = scores.filter((x) => x.contrast < 4.5);
    assert.deepEqual(insufficient, [], `일반 텍스트 WCAG AA 대비 미달: ${JSON.stringify(insufficient)}`);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("모바일 손잡이가 겹쳐도 선택·1일 조정·트랙 탭이 가능하고 날짜 입력 중 도크를 가린다", { timeout: 60_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    await page.goto(server.url, { waitUntil: "networkidle" });
    await page.locator(".period-dock .slider").waitFor();
    const from = page.locator('.period-dock .slider input[data-end="from"]');
    const to = page.locator('.period-dock .slider input[data-end="to"]');
    assert.equal(await page.locator('.period-dock .slider').count(), 1, "한 개의 슬라이더만 표시한다");
    // 손잡이 선택 버튼은 상세 설정의 정밀 조정 안에 있다. 기본 도크에서 누르지 않는다.
    await page.locator("[data-dock-more]").click();
    await page.locator(".range-fine > summary").click();
    await page.locator('[data-select-end="from"]').click();
    assert.equal(await page.locator('.period-dock .slider').getAttribute("data-active-end"), "from");
    await page.locator('[data-step-days="1"]').click();
    assert.equal(await page.locator('[data-step-end="from"][data-step="-1"]').innerText(), "−1일");
    const previousFrom = await from.getAttribute("aria-valuetext");
    // 기본 기간이 주 계좌 기록 시작일이라 시작일은 이력 최솟값에 있다.
    // −1일 조정을 검증하려면 먼저 +1일로 이동 가능한 위치로 옮긴다.
    await page.locator('[data-step-end="from"][data-step="1"]').click();
    const movedFrom = await from.getAttribute("aria-valuetext");
    assert.notEqual(movedFrom, previousFrom, "1일씩 이후 날짜로 조정되지 않음");
    await page.locator('[data-step-end="from"][data-step="-1"]').click();
    assert.equal(await from.getAttribute("aria-valuetext"), previousFrom, "1일씩 이전 날짜로 조정되지 않음");
    // 최솟값 경계: 다시 −1일을 눌러도 시작일은 그대로다.
    await page.locator('[data-step-end="from"][data-step="-1"]').click();
    assert.equal(await from.getAttribute("aria-valuetext"), previousFrom, "최솟값에서 1일 이전 조정이 값을 바꿈");

    // 날짜 직접 입력으로 손잡이 둘을 같은 날짜에 놓은 뒤 각각을 다시 이동한다.
    const last = await page.locator('[data-date="to"]').inputValue();
    const lastSpoken = await to.getAttribute("aria-valuetext");
    await page.locator('[data-date="from"]').fill(last);
    await page.locator('[data-date="from"]').dispatchEvent("change");
    assert.equal(await from.getAttribute("aria-valuetext"), lastSpoken);
    assert.equal(await to.getAttribute("aria-valuetext"), lastSpoken);
    await page.locator('[data-select-end="from"]').click();
    await from.focus();
    await page.keyboard.press("ArrowLeft");
    assert.notEqual(await from.getAttribute("aria-valuetext"), lastSpoken, "겹친 시작일을 따로 움직일 수 없음");
    assert.equal(await to.getAttribute("aria-valuetext"), lastSpoken, "시작일 조정 시 종료일이 바뀜");
    await page.locator('[data-select-end="to"]').click();
    assert.equal(await page.locator('.period-dock .slider').getAttribute("data-active-end"), "to");

    // 막대 빈 곳에서 시작일을 터치하여 탐색한다.
    await page.locator('[data-select-end="from"]').click();
    const track = await page.locator('.period-dock .slider-track').boundingBox();
    assert.ok(track?.width);
    await page.mouse.click(track.x + track.width * 0.25, track.y + track.height / 2);
    assert.notEqual(await from.getAttribute("aria-valuetext"), lastSpoken, "막대 빈 곳 탭으로 날짜를 이동할 수 없음");

    await page.locator('[data-date="from"]').focus();
    // iOS/WebKit은 native date 입력을 강제 focus()만으로 활성화하지 않는 경우가 있다.
    // 실제 손가락 터치 시작 시에도 도크를 감춰야 한다.
    await page.locator('[data-date="from"]').dispatchEvent("pointerdown", { pointerType: "touch" });
    assert.equal(await page.locator("html").evaluate(el => el.classList.contains("date-editing")), true);
    assert.equal(await page.locator(".tabbar").evaluate(el => getComputedStyle(el).visibility), "hidden");
    await page.locator('.account-filter-title').dispatchEvent("pointerdown", { pointerType: "touch" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("date-editing"));
    assert.notEqual(await page.locator(".tabbar").evaluate(el => getComputedStyle(el).visibility), "hidden");
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("슬라이더의 손잡이·선택 막대는 날짜가 같거나 반대쪽만 움직여도 실제 좌표가 일치한다", { timeout: 60_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    await page.goto(server.url, { waitUntil: "networkidle" });
    await page.locator(".period-dock .slider").waitFor();
    await page.locator("[data-dock-more]").click();
    await page.locator(".range-fine > summary").click();

    const firstDate = await page.locator('[data-date="from"]').getAttribute("min");
    const dateAt = i => new Date(Date.parse(`${firstDate}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    const setDate = async (end, value) => {
      const field = page.locator(`[data-date="${end}"]`);
      await field.fill(value);
      await field.dispatchEvent("change");
    };
    const geometry = () => page.evaluate(() => {
      const box = document.querySelector(".period-dock .slider");
      const from = box.querySelector('[data-end="from"]');
      const to = box.querySelector('[data-end="to"]');
      const ratio = input => (Number(input.value) - Number(input.min)) / Math.max(1, Number(input.max) - Number(input.min));
      const track = box.querySelector(".slider-track").getBoundingClientRect();
      return {
        fromIndex: Number(from.value), toIndex: Number(to.value),
        fromRatio: ratio(from), toRatio: ratio(to),
        fillFrom: parseFloat(box.style.getPropertyValue("--a")) / 100,
        fillTo: parseFloat(box.style.getPropertyValue("--b")) / 100,
        fromMin: Number(from.min), toMin: Number(to.min),
        fromMax: Number(from.max), toMax: Number(to.max),
        trackLeft: track.left, trackWidth: track.width,
      };
    });
    const check = async label => {
      const g = await geometry();
      assert.equal(g.fromMin, 0, `${label}: 시작 손잡이의 전체 날짜 범위가 축소됨`);
      assert.equal(g.toMin, 0, `${label}: 종료 손잡이의 전체 날짜 범위가 축소됨`);
      assert.equal(g.fromMax, g.toMax, `${label}: 두 손잡이의 전체 날짜 범위가 달라짐`);
      assert.ok(Math.abs(g.fromRatio - g.fillFrom) < 1e-6, `${label}: 시작 손잡이와 노란 영역 좌표 불일치 ${JSON.stringify(g)}`);
      assert.ok(Math.abs(g.toRatio - g.fillTo) < 1e-6, `${label}: 종료 손잡이와 노란 영역 좌표 불일치 ${JSON.stringify(g)}`);
      return g;
    };

    // 450일 이력에서 시작일을 고정하고 종료일만 변경: 시작 손잡이의 실제 좌표는 불변이어야 한다.
    await setDate("from", dateAt(80));
    await setDate("to", dateAt(400));
    const long = await check("긴 기간");
    await setDate("to", dateAt(160));
    const short = await check("짧은 기간");
    assert.equal(long.fromIndex, short.fromIndex);
    assert.ok(Math.abs(long.trackLeft + long.fromRatio * long.trackWidth
      - (short.trackLeft + short.fromRatio * short.trackWidth)) < 1,
    "종료일만 바뀌었는데 시작 손잡이가 이동함");

    // 이전 UI는 같은 날짜를 선택하면 양 끝에 손잡이가 벌어졌다.
    await setDate("to", dateAt(80));
    const equal = await check("시작일과 종료일 동일");
    assert.equal(equal.fromIndex, equal.toIndex);
    assert.ok(Math.abs(equal.fromRatio - equal.toRatio) < 1e-6, "같은 날짜인데 손잡이가 겹치지 않음");

    // 기간 프리셋과 손잡이 직접 조작 후에도 공통 좌표계를 유지한다.
    await page.locator('[data-dock-period="all"]').click();
    const all = await check("전체 기간");
    assert.equal(all.fromRatio, 0);
    assert.equal(all.toRatio, 1);
    await page.locator('[data-dock-period="30"]').click();
    await check("1개월 프리셋");

    await setDate("from", dateAt(80));
    await setDate("to", dateAt(400));
    await page.locator('[data-select-end="from"]').click();
    const beforeDrag = await check("손잡이 드래그 전");
    const dragY = (await page.locator(".period-dock .slider-track").boundingBox()).y + 2;
    const dragFromX = beforeDrag.trackLeft + beforeDrag.fromRatio * beforeDrag.trackWidth;
    const dragToX = beforeDrag.trackLeft + beforeDrag.trackWidth * (110 / beforeDrag.fromMax);
    await page.mouse.move(dragFromX, dragY);
    await page.mouse.down();
    await page.mouse.move(dragToX, dragY, { steps: 8 });
    await page.mouse.up();
    const afterDrag = await check("손잡이 직접 드래그 후");
    assert.ok(afterDrag.fromIndex > beforeDrag.fromIndex, "시작 손잡이를 실제로 드래그해도 날짜가 움직이지 않음");
    assert.equal(afterDrag.toIndex, beforeDrag.toIndex, "시작 손잡이 드래그가 종료일을 변경함");
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("스크롤 위치와 관계없이 하단 도크의 같은 슬라이더로 기간을 변경한다", { timeout: 60_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    for (const width of [320, 390, 430]) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      try {
        await page.goto(server.url, { waitUntil: "networkidle" });
        await page.locator(".period-dock .slider").waitFor();
        assert.equal(await page.locator(".range").count(), 0, "상단 기간 섹션은 없다");
        assert.equal(await page.locator(".range-float").count(), 0, "고정 조작 바를 만들지 않는다");
        assert.equal(await page.locator(".period-dock .slider").count(), 1);
        await page.locator(".slider").evaluate(el => { el.dataset.sameNode = "yes"; });

        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(100);
        assert.equal(await page.locator(".period-dock .slider").count(), 1, "스크롤해도 도크 슬라이더는 하나");
        assert.equal(await page.locator(".period-dock .slider").getAttribute("data-same-node"), "yes", "스크롤해도 같은 슬라이더 DOM");
        const geometry = await page.evaluate(() => {
          const dock = document.querySelector(".period-dock").getBoundingClientRect();
          const tabbar = document.querySelector(".tabbar").getBoundingClientRect();
          return { dockBottom: dock.bottom, tabbarTop: tabbar.top, scrollWidth: document.documentElement.scrollWidth, viewportWidth: document.documentElement.clientWidth };
        });
        assert.ok(geometry.dockBottom <= geometry.tabbarTop + 1, "도크가 하단 내비게이션과 겹치지 않음");
        assert.ok(geometry.scrollWidth <= geometry.viewportWidth + 1, "페이지 가로 넘침 없음");

        const thumb = page.locator('.period-dock .slider input[data-end="from"]');
        const oldDate = await thumb.getAttribute("aria-valuetext");
        // 손잡이 선택 버튼은 상세 설정의 정밀 조정 안에 있다.
        await page.locator("[data-dock-more]").click();
        await page.locator(".range-fine > summary").click();
        await page.locator('.period-dock [data-select-end="from"]').click();
        await thumb.focus();
        await page.keyboard.press("ArrowRight");
        assert.notEqual(await thumb.getAttribute("aria-valuetext"), oldDate, "도크에서 기간 변경 동작");

        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(100);
        assert.equal(await page.locator(".period-dock .slider").count(), 1, "상단 복귀 후에도 슬라이더 하나");
        assert.equal(await page.locator(".period-dock .slider").getAttribute("data-same-node"), "yes");
      } finally { await context.close(); }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test("공유 링크는 개인 기록·설정과 토큰 입력을 노출하지 않고 URL 전환을 거부한다", { timeout: 30_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const base = new URL(server.url);
    const requests=[];
    await page.route("https://api.github.com/**",route=>{requests.push(route.request().url());return route.abort();});
    await page.addInitScript(()=>{localStorage.setItem("sa:settings",JSON.stringify({owner:"fake",repo:"fake",token:"test-only"}));});
    await page.goto(`${base.origin}/log.html?view=family#/settings`, { waitUntil: "networkidle" });
    await page.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.", { exact: false }).waitFor();
    assert.equal(await page.locator('#settings-link').isVisible(), false);
    assert.equal(await page.locator('#setup-form').count(), 0);
    assert.equal(await page.locator('#tabbar a[data-tab="log"]').count(), 0);
    await page.goto(`${base.origin}/log.html?view=all#/log`, { waitUntil: "networkidle" });
    assert.equal(await page.evaluate(() => window.saFamily), true, "view=all로 공유 모드를 해제하면 안 된다");
    assert.equal(await page.locator('#setup-form').count(), 0);
    assert.equal(await page.locator('#settings-link').isVisible(), false);
    assert.equal(await page.locator('#view a[href*="view=all"]').count(), 0);
    await page.goto(`${base.origin}/index.html?view=family#market`, {waitUntil:"networkidle"});
    await page.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    assert.equal(requests.length,0,"no private API request from either family entry point");
    assert.equal(await page.evaluate(()=>localStorage.getItem("sa:settings")),null);
  } finally {
    await browser?.close();
    await server.close();
  }
});


test("QLD 전망은 320·375·390px에서 확률과 날짜를 읽을 수 있고 상세를 조작할 수 있다", { timeout: 90000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    for (const width of [320, 375, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
      try {
        // F안 P5: 전략 블록은 시장 화면으로 이동. 같은 strategyPanel을 미리보기의 #/strategy에서 그대로 검사한다.
        await page.goto(server.url.replace("#/assets", "#/strategy"), { waitUntil: "networkidle" });
        const card = page.locator(".st-fc");
        await card.waitFor();
        assert.equal(await card.locator(".fc-tile").count(), 3);
        assert.match(await card.locator(".fc-date-hero").innerText(), /12\/10[\s\S]*12\/8~12\/24/);
        assert.doesNotMatch(await card.innerText(), /기후값 대비/);
        assert.equal(await card.locator(".fc-bottleneck").isVisible(), false);
        assert.equal(await card.locator(".fc-tiles").isVisible(), false);
        assert.match(await card.locator(".fc-trade").first().innerText(), /예상 매매 실행일[\s\S]*12\/11 미국 종가/);
        assert.match(await card.locator(".fc-gate-list").innerText(), /위험 축 1개 이하[\s\S]*12\/7/);
        assert.deepEqual(await card.locator(".fc-gate-scenario strong").allTextContents(), ["40% → 64%","51% → 71%","59% → 75%","82% → 89%"]);
        const order = await card.evaluate(e => [".fc-date-hero", ".fc-gate-list", ".fc-threshold", ".fc-list"].map(s => e.querySelector(s).getBoundingClientRect().top));
        assert.ok(order.every((v, i) => i === 0 || v > order[i - 1]), JSON.stringify(order));
        const dates = await card.locator(":scope > .fc-list .fc-axis-date").allTextContents();
        const align = await card.evaluate(e => [...e.querySelectorAll(".fc-risk-list li")].map(li => ({cols:getComputedStyle(li).gridTemplateColumns.split(/\s+/).length, right:Math.abs(li.getBoundingClientRect().right-li.querySelector(".fc-axis-date").getBoundingClientRect().right), overflow:li.scrollWidth-li.clientWidth}))); 
        assert.ok(align.every(x=>x.cols===2&&x.right<=1&&x.overflow<=1),JSON.stringify({width,align}));
        assert.deepEqual(dates, ["12/4", "12/7", "12/22", "해소 불필요"]);
        assert.match(await card.locator(".fc-threshold").innerText(), /27,109[\s\S]*주봉 추세 해소/);
        assert.match(await card.innerText(), /인플레 과열 전망[\s\S]*해소 예상일/);
        assert.match(await card.innerText(), /예측 우위 미확인/);
        const summary = card.locator("summary");
        assert.ok((await summary.boundingBox()).height >= 44);
        assert.equal(await card.locator("details").evaluate(e => e.open), false);
        await summary.click();
        assert.equal(await card.locator("details").evaluate(e => e.open), true);
        assert.match(await card.locator(".fc-bottleneck").innerText(), /모형 진단[\s\S]*단기 변동성 진정[\s\S]*40% → 64%/);
        assert.match(await card.locator(".fc-tiles").innerText(), /51%[\s\S]*59%[\s\S]*82%/);
        assert.match(await card.innerText(), /예측 우위 확인 · 기본 모델/);
        assert.match(await card.locator(".fc-detail-body").innerText(), /검증 격자 수/);
        assert.match(await card.locator(".fc-detail-body").innerText(), /강화 기준 대비 검증/);
        assert.match(await card.locator(".fc-detail-body").innerText(), /61% \/ 39%/);
        const m = await card.evaluate(e => ({
          cardOverflow: e.scrollWidth - e.clientWidth,
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          tileOverflow: [...e.querySelectorAll(".fc-tile")].some(t => t.scrollWidth > t.clientWidth + 1)
        }));
        assert.ok(m.cardOverflow <= 1 && m.pageOverflow <= 1 && !m.tileOverflow, JSON.stringify({ width, ...m }));
        await summary.click();
        assert.equal(await card.locator("details").evaluate(e => e.open), false);
      } finally { await page.close(); }
    }
  } finally { if (browser) await browser.close(); await server.close(); }
});

// Phase 0 evidence: current production rendering modules with the existing synthetic preview.
// This is not a live authentication/market/record test. Never capture real accounts.
test("F baseline: capture synthetic Today and Assets at seven widths", { timeout: 120_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? "webkit" : "chromium";
    const dir = resolve(root, "browser-artifacts", "f-baseline", engine);
    await mkdir(dir, { recursive: true });
    for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 }, deviceScaleFactor: 1,
        isMobile: width <= 430, hasTouch: width <= 430, reducedMotion: "reduce",
      });
      try {
        const origin = new URL(server.url).origin;
        await context.route("**/*", route => new URL(route.request().url()).origin === origin
          ? route.continue() : route.abort());
        const page = await context.newPage();
        for (const tab of ["today", "assets"]) {
          const url = new URL(server.url);
          url.hash = "/" + tab;
          await page.goto(url.href, { waitUntil: "load" });
          await page.waitForFunction(() => document.querySelector("#view")?.children.length > 0);
          if (tab === "assets") await page.locator(".period-dock .slider").waitFor();
          await page.screenshot({ path: resolve(dir, tab + "-" + width + ".png"), fullPage: true });
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

// Real entry points, not preview-demo. This exercises auth, Repo, cache, loaders, routes and DOM.
test("F0B production API harness: J01/J07/J11/J12/J20, independent oracle", { timeout: 120_000 }, async () => {
  const { mockProduction } = await import("./helpers/mock-production.mjs");
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    for (const width of [320,375,390,430,768,1024,1440]) {
      const context = await browser.newContext({viewport:{width,height:844},isMobile:width<=430,hasTouch:width<=430,reducedMotion:"reduce"});
      try {
        const origin = new URL(server.url).origin;
        const mock = await mockProduction(context,origin);
        const page = await context.newPage();
        await page.goto(origin+"/log.html#/assets");
        await page.locator(".period-dock .slider").waitFor({timeout:10000});
        await page.locator("[data-dock-more]").click();
        await page.locator("[data-compare-key=pension]").click();
        const perf = page.locator(".perf");
        assert.match(await perf.innerText(), /10[.,]00\s*%/);
        assert.match(await perf.innerText(), /30원/);
        assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
        await page.locator("[data-unit=USD]").click();
        assert.match(await perf.innerText(), /10[.,]00\s*%/);
        const from = page.locator('.slider input[data-end=from]');
        await from.focus(); await page.keyboard.press("ArrowRight");
        assert.match(await from.getAttribute("aria-valuetext"),/2일/);
        assert.ok(mock.seen.some(x=>x.path==="contents/config/accounts.json"));
        assert.ok(mock.seen.some(x=>x.path==="git/trees/board-head"));
        assert.deepEqual(mock.unexpected,[]);
        const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? "webkit" : "chromium";
        const dir = resolve(root,"browser-artifacts","f-baseline",engine);
        await mkdir(dir,{recursive:true});
        await page.screenshot({path:resolve(dir,"production-assets-"+width+".png"),fullPage:true});
      } finally { await context.close(); }
    }
  } finally { await browser?.close(); await server.close(); }
});

test("F0B J19/R26: direct family URLs never use a private API or display token input", { timeout: 60000 }, async () => {
  const {mockProduction} = await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    const context=await browser.newContext();
    const origin=new URL(server.url).origin;
    const mock=await mockProduction(context,origin);
    const page=await context.newPage();
    for(const path of ["/log.html?view=family#/settings","/log.html?view=all#/log","/index.html?view=family#market","/log.html#/assets"]){
      await page.goto(origin+path);
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator('input[name=token]').count(),0);
      assert.equal(await page.evaluate(()=>localStorage.getItem("sa:settings")),null);
      assert.doesNotMatch(await page.locator("body").innerText(),/PRIVATE_CANARY_TOKEN|Synthetic A|Synthetic B/);
    }
    assert.deepEqual(mock.seen,[]);
    await context.close();
  } finally {await browser?.close();await server.close();}
});

test("F2: family lock revokes active personal tabs and cached data", { timeout: 60000 }, async () => {
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    const context=await browser.newContext();
    const origin=new URL(server.url).origin;
    const mock=await mockProduction(context,origin);
    const personal=await context.newPage();
    await personal.goto(origin+"/log.html#/assets");
    await personal.locator(".period-dock .slider").waitFor();
    await personal.evaluate(()=>{
      localStorage.setItem("sa:b3:synthetic-secret","PRIVATE_CANARY_BLOB");
      localStorage.setItem("board:last","PRIVATE_CANARY_SYMBOL");
      sessionStorage.setItem("sa:synthetic-private","PRIVATE_CANARY_SESSION");
    });
    const shared=await context.newPage();
    await shared.goto(origin+"/log.html?view=family#/assets");
    await shared.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    await personal.waitForURL("**/log.html?view=family#/assets");
    await personal.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    const before=mock.seen.length;
    for (const page of [personal,shared]) {
      await page.reload();
      await page.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
      assert.doesNotMatch(await page.locator("body").innerText(),/PRIVATE_CANARY|Synthetic A|Synthetic B/);
      const stored=await page.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]));
      assert.doesNotMatch(stored,/PRIVATE_CANARY/);
      assert.equal(await page.locator("#settings-link").isVisible(),false);
    }
    await personal.goto(origin+"/index.html?view=all#market");
    await personal.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    await personal.goBack();
    await personal.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    assert.equal(mock.seen.length,before,"no private API after family lock");
    await context.close();
  } finally {await browser?.close();await server.close();}
});

test("F3 J14/R23: actual market roundtrip preserves accounts, custom period, currency and gift; refresh resets scenario", { timeout: 60000 }, async () => {
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const origin=new URL(server.url).origin;
    await mockProduction(context,origin,{gift:true});
    const page=await context.newPage();
    await page.goto(origin+"/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    await page.locator("[data-dock-more]").click();
    await page.locator("[data-compare-key=pension]").click();
    await page.locator("[data-unit=USD]").click();
    await page.locator(".gift-settings > summary").click();
    await page.locator("[data-gift-mode=without]").click();
    const from=page.locator('.slider input[data-end=from]');
    await from.focus(); await page.keyboard.press("ArrowRight");
    const date=await from.getAttribute("aria-valuetext");
    await page.locator('#tabbar a[data-tab=sise]').click();
    await page.waitForURL("**/log.html#/market"); // 같은 문서 안의 시장
    await page.locator("#root .stage").waitFor();
    await page.locator('#tabbar a[data-tab=assets]').click();
    await page.waitForURL("**/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-unit=USD]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-gift-mode=without]").getAttribute("aria-pressed"),"true");
    assert.equal(await from.getAttribute("aria-valuetext"),date);
    await page.locator("#refresh").click();
    await page.waitForFunction(()=>document.querySelector("[data-gift-mode=actual]")?.getAttribute("aria-pressed")==="true");
    assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-unit=USD]").getAttribute("aria-pressed"),"true");
    assert.equal(await from.getAttribute("aria-valuetext"),date);
    await page.reload();
    await page.locator(".period-dock .slider").waitFor();
    assert.equal(await page.locator("[data-gift-mode=actual]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-unit=KRW]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"false");
    await context.close();
  } finally {await browser?.close();await server.close();}
});

test("F3 RT03/R22: same slider and account filter, focus retained in both directions, seven widths", { timeout: 120000 }, async () => {
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    for(const width of [320,375,390,430,768,1024,1440]){
      const context=await browser.newContext({viewport:{width,height:844},isMobile:width<=430,hasTouch:width<=430,reducedMotion:"reduce"});
      try {
        const page=await context.newPage();
        await page.goto(server.url);
        await page.locator(".period-dock .slider").waitFor();
        const thumb=page.locator('.period-dock input[data-end=from]');
        await thumb.focus();
        // 도크 슬라이더는 스크롤 위치와 관계없이 같은 노드라 포커스가 그대로 유지된다.
        await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
        assert.equal(await thumb.evaluate(el=>el===document.activeElement),true,"scroll down must preserve focus "+width);
        await page.evaluate(()=>scrollTo(0,0));
        assert.equal(await thumb.evaluate(el=>el===document.activeElement),true,"scroll up must preserve focus "+width);
        await page.locator("[data-dock-more]").click();
        await page.locator(".period-dock-settings").waitFor({state:"visible"});
        const account=page.locator(".period-dock-settings [data-compare-key=pension]");
        await account.click();
        assert.equal(await account.getAttribute("aria-pressed"),"true");
        for(let i=0;i<20;i++) await account.click();
        assert.equal(await account.getAttribute("aria-pressed"),"true");
        assert.equal(await page.locator(".account-filter").count(),1);
        assert.equal(await page.locator(".slider").count(),1);
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("[data-dock-more]").getAttribute("aria-expanded"),"false");
        assert.equal(await page.locator(".period-dock-settings").isHidden(),true);
        assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
      } finally {await context.close();}
    }
  } finally {await browser?.close();await server.close();}
});

// M07/M10: a text-size stress proxy, not a native browser zoom or VoiceOver certification.
test("F3 M07: short viewport and 200% text-size stress evidence", {timeout:60000},async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const {writeFile}=await import("node:fs/promises");
  const server=await serveDemo(); let browser;
  try{
    browser=await launchBrowser();
    const context=await browser.newContext({viewport:{width:320,height:390},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const origin=new URL(server.url).origin;
    await mockProduction(context,origin,{expanded:true,dense:true});
    const page=await context.newPage();
    await page.goto(origin+"/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    const geometry=await page.evaluate(()=>{
      const dock=document.querySelector(".period-dock").getBoundingClientRect();
      const tabbar=document.querySelector(".tabbar").getBoundingClientRect();
      const header=document.querySelector(".top").getBoundingClientRect();
      return {dockTop:dock.top,dockBottom:dock.bottom,tabbarTop:tabbar.top,headerBottom:header.bottom};
    });
    assert.ok(geometry.dockTop>=geometry.headerBottom-1);
    assert.ok(geometry.dockBottom<=geometry.tabbarTop+1);
    // Snapshot original computed sizes before mutation to avoid compounding descendants.
    await page.evaluate(()=>{
      const nodes=[...document.querySelectorAll("body *")].filter(e=>e instanceof HTMLElement &&
        (["INPUT","BUTTON","SUMMARY"].includes(e.tagName)||[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())));
      const sizes=nodes.map(el=>[el,parseFloat(getComputedStyle(el).fontSize)]);
      for(const [el,size] of sizes)if(Number.isFinite(size)&&size>0)el.style.fontSize=(2*size)+"px";
    });
    const result=await page.evaluate(()=>{
      const overflow=Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth);
      const clipped=[...document.querySelectorAll(".account [data-total], .perf b, .compare-pick, .range-handles button, .tabbar a")]
        .filter(e=>e.scrollWidth>e.clientWidth+1&&e.clientWidth>0)
        .map(e=>({className:e.className,width:e.clientWidth,scrollWidth:e.scrollWidth}));
      return {overflow,clipped,viewport:{width:innerWidth,height:innerHeight}};
    });
    const engine=process.env.PLAYWRIGHT_BROWSER==="webkit"?"webkit":"chromium";
    const dir=resolve(root,"browser-artifacts","f-baseline",engine,"text-stress");
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:resolve(dir,"320x390-200pct.png"),fullPage:true});
    await writeFile(resolve(dir,"result.json"),JSON.stringify({geometry,result,method:"computed text size x2 proxy; not native browser zoom"},null,2));
    assert.equal(result.overflow,0,"200% text-size proxy horizontal overflow");
    assert.deepEqual(result.clipped,[],"200% text-size proxy clipped primary controls/financial values");
    await context.close();
  }finally{await browser?.close();await server.close();}
});


test("source v1: production asset route distinguishes raw observation dates, legacy and account gaps", {timeout:60000}, async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin;
    for(const options of [{provenance:true},{},{lifecycleGap:true}]){
      const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
      try{
        await mockProduction(context,origin,options);
        const page=await context.newPage();await page.goto(origin+"/log.html#/assets");
        await page.locator(".period-dock .slider").waitFor();
        if(options.lifecycleGap){
          await page.locator("[data-dock-more]").click();
          await page.locator("[data-compare-key=pension]").click();
          await page.locator("[data-trend]").getByText("전체 투자성과 계산을 보류합니다.",{exact:false}).waitFor();
          assert.equal(await page.locator(".perf").count(),0);
        }else{
          await page.locator("[data-dock-more]").click();
          await page.locator('.range-fine > summary').click();
          const field=page.locator('[data-date=to]');
          await field.fill("2026-12-01");await field.dispatchEvent("change");
          if(options.provenance){
            await page.getByText("실제 종가 2026-11-30 · 이전 거래일",{exact:true}).waitFor();
            await page.getByText("실제 환율 관측일 2026-11-30.",{exact:false}).waitFor();
            await page.getByText("보유 출처: 계좌 설정 기록.",{exact:false}).waitFor();
          }else{
            await page.getByText("실제 종가일 미확인 · 평가 기록 2026-12-01",{exact:true}).waitFor();
            await page.getByText("실제 환율 관측일 미확인.",{exact:false}).waitFor();
          }
        }
      }finally{await context.close();}
    }
  }finally{await browser?.close();await server.close();}
});


test("F4: first-viewport hierarchy and optional actual comparison with equal endpoints", {timeout:90000}, async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin;
    for(const width of [320,390,768,1440]){
      const context=await browser.newContext({viewport:{width,height:844},isMobile:width<=430,hasTouch:width<=430,reducedMotion:"reduce"});
      try{
        await mockProduction(context,origin,{expanded:true,gift:true,provenance:true});
        const page=await context.newPage();await page.goto(origin+"/log.html#/assets");
        await page.locator(".perf").waitFor();
        const geometry=await page.evaluate(()=>{
          // F안(2026-12-07 사용자 승인): 숫자 → 기간 → 차트 → 시세 상태 → 계좌 비교 → 보유 → 상세.
          // 계좌·기간 조작부는 콘텐츠가 아니라 하단 기간 도크에 있어 별도로 확인한다.
          const selectors=[".asset-scope",".asset-basis","[data-total]",".perf",".asset-period-label","[data-trend-chart]",".price-status","[data-asset-compare]",".asset-holdings",".asset-detail"];
          return selectors.map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return {s,top:r.top,bottom:r.bottom};});
        });
        assert.ok(geometry.every((r,i)=>!i||r.top>=geometry[i-1].top),"document order matches visual hierarchy");
        assert.ok(geometry.slice(0,5).every(r=>r.bottom<=844),"scope, basis, amount, performance and period above fold");
        assert.ok(geometry[5].top<=844,"value chart starts in the first viewport");
        const dockGeometry=await page.evaluate(()=>{
          const dock=document.querySelector(".period-dock").getBoundingClientRect();
          const tabbar=document.querySelector(".tabbar").getBoundingClientRect();
          const overlap=!(dock.right<=tabbar.left||dock.left>=tabbar.right||dock.bottom<=tabbar.top||dock.top>=tabbar.bottom);
          return {dockTop:dock.top,overlap};
        });
        assert.ok(dockGeometry.dockTop>=0 && !dockGeometry.overlap,"period dock does not overlap the tab bar");
        const compare=page.locator("[data-asset-compare]");
        assert.equal(await compare.getAttribute("open"),null);
        await compare.locator("summary").click();
        const rows=compare.locator("tbody tr");
        await rows.nth(2).waitFor(); // details toggle is dispatched asynchronously by browsers
        assert.equal(await rows.count(),3);
        const actualRows=await rows.allTextContents();
        assert.match(actualRows[0],/50[.,]00%/);
        assert.match(actualRows[1],/20[.,]00%/);
        assert.match(actualRows[2],/5[.,]00%/);
        assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"false");
        await page.locator("[data-dock-more]").click();
        await page.locator(".gift-settings > summary").click();await page.locator("[data-gift-mode=without]").click();
        assert.deepEqual(await rows.allTextContents(),actualRows,"comparison must remain actual");
        await page.locator("[data-unit=USD]").click();
        assert.match(await compare.locator("[data-compare-body]").innerText(),/USD/);
        assert.equal(await page.locator(".slider").count(),1);
        assert.equal(await page.locator(".donut").count(),1);
        assert.equal(await page.locator(".account-filter").count(),1);
      }finally{await context.close();}
    }
  }finally{await browser?.close();await server.close();}
});

test("F4 design alternatives: three real renders on identical synthetic production DOM", {timeout:90000},async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const {writeFile}=await import("node:fs/promises");
  const server=await serveDemo();let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin, engine=process.env.PLAYWRIGHT_BROWSER==="webkit"?"webkit":"chromium";
    const dir=resolve(root,"browser-artifacts","f-baseline",engine,"phase4-design");
    await mkdir(dir,{recursive:true});
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    await mockProduction(context,origin,{expanded:true,provenance:true});
    const page=await context.newPage();await page.goto(origin+"/log.html#/assets");await page.locator(".perf").waitFor();
    const variants=[
      ["A-editorial",""],
      ["B-compact",".asset-workspace .asset-header>.total{font-size:30px}.asset-workspace .perf b,.asset-workspace .perf>div:last-child b{font-size:19px}.period-dock{padding-top:8px}.asset-workspace .asset-header{gap:2px}"],
      ["C-layered",".asset-workspace [data-trend-summary]{padding:12px;border-radius:12px;background:var(--raised)}.period-dock{padding:12px;border:1px solid var(--line);border-radius:12px}.asset-workspace .asset-header>.total{font-size:38px}"]
    ];
    const evidence=[];
    for(const [name,css] of variants){
      const sheet=await page.addStyleTag({content:css||"/* selected production variant */"});
      const metrics=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,summaryBottom:document.querySelector(".price-status").getBoundingClientRect().bottom,dockBottom:document.querySelector(".period-dock").getBoundingClientRect().bottom,chartTop:document.querySelector("[data-trend-chart]").getBoundingClientRect().top,scrollHeight:document.documentElement.scrollHeight}));
      await page.screenshot({path:resolve(dir,name+".png"),fullPage:true});
      evidence.push({name,...metrics});await sheet.evaluate(el=>el.remove());
    }
    for(const theme of demoPalettes.slice(1)){
      await page.evaluate(t=>document.documentElement.dataset.palette=t,theme);
      await page.screenshot({path:resolve(dir,"A-"+theme+".png"),fullPage:true});
    }
    await writeFile(resolve(dir,"variants.json"),JSON.stringify(evidence,null,2));
    await context.close();
  }finally{await browser?.close();await server.close();}
});

test("desktop account filter avoids overlap and distinguishes editorial selection", { timeout: 90000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    for (const width of [768, 1024, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      try {
        await page.goto(server.url, { waitUntil: "networkidle" });
        await page.locator(".period-dock .slider").waitFor();
        // 계좌 선택은 도크 설정 안에 있다. 데스크톱에서도 설정 패널 안에서 한 줄로 보인다.
        await page.locator("[data-dock-more]").click();
        await page.locator(".period-dock-settings").waitFor({ state: "visible" });
        const metrics = await page.evaluate(async () => {
          document.documentElement.dataset.palette = "editorial";
          await document.fonts.ready;
          const filter = document.querySelector(".period-dock-settings .account-filter");
          const picks = [...filter.querySelectorAll(".compare-pick")];
          const units = filter.querySelector(".seg-unit");
          const rect = el => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, center: (r.top + r.bottom) / 2, height: r.height };
          };
          return {
            filter: rect(filter), picks: picks.map(rect), units: rect(units),
            viewport: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
          };
        });
        assert.ok(metrics.picks.length >= 3, "fixture must exercise three accounts");
        for (const item of metrics.picks) assert.ok(item.height >= 44, "account touch target");
        assert.ok(metrics.picks.at(-1).right <= metrics.units.left, "currency must follow accounts without overlap");
        await assertSelection(page.locator(".period-dock-settings .account-filter"), ".compare-pick");
        if (width >= 1024) {
          await page.locator("[data-dock-more]").click();
          const unobstructed = await page.locator("[data-line-step='1']").first().evaluate(button => {
            button.scrollIntoView({block: "nearest"});
            const r = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          });
          assert.ok(unobstructed, "닫힌 에디토리얼 도크가 차트의 다음 기록 버튼을 가리지 않는다");
        }
        assert.ok(metrics.scrollWidth <= metrics.viewport + 1, "no document overflow");
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
