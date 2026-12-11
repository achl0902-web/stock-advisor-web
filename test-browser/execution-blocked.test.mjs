// 실행 차단 표시(R1·R2) 실제 브라우저 회귀 + 기간 프리셋 선택 문법(R3) 팔레트 검증.
// 합성 데이터만 쓴다. 실제 주문·알림은 만들지 않는다.
import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

const ID_A = "20261202-1200-SYN-A"; // brief 차단(fx_missing) + plan 주문/관심가/세션/축소 구간
const ID_B = "20261201-1200-SYN-B"; // brief 정상 + plan 차단(gate_stop) — 불일치 시 차단 우선
const ID_C = "20261130-1200-SYN-A"; // 구버전 fx_blocked만 있는 기록

function blockedRunFiles() {
  const base = (id, symbol, name) => ({
    [`runs/${id}/brief.json`]: { meta: { symbol, name, market: "KR", currency: "KRW", collected_at: "2026-12-02T12:00:00+09:00" }, quote: { price: 120 } },
    [`runs/${id}/final_decision.json`]: { decision: "buy", confidence: 4, rationale: "합성 판단 근거입니다." },
    [`runs/${id}/account.json`]: { id: "main", holdings: [{ symbol, qty: 1, currency: "KRW", avg_price: 80 }] },
    [`runs/${id}/report.md`]: "**결론**\n\n합성 판단 본문입니다.",
    [`runs/${id}/checks.json`]: [{ item: "합성 점검", ok: true }],
  });
  const plan = (extra) => ({
    session: "다음 정규장 지정가", price_now: 120, currency: "KRW", qty_unit: "주", planned_krw: 110,
    notes: ["합성 주문 참고사항"],
    orders: [{ side: "buy", leg: "1차 매수", zone: { low: 100, high: 110 }, limit_price: 105, qty: 2, amount_local: 210 }],
    watch: [
      { leg: "2차 관심가", center: 120, odds: { days: 5, touch_pct: 30 } },
      { leg: "3차 관심가", center: 90 },
    ],
    trim_zone: { price: 150 },
    ...extra,
  });
  return {
    ...base(ID_A, "SYN-A", "Synthetic A"),
    [`runs/${ID_A}/brief.json`]: { meta: { symbol: "SYN-A", name: "Synthetic A", market: "KR", currency: "KRW", collected_at: "2026-12-02T12:00:00+09:00" }, quote: { price: 120 },
      gate: { execution_blocked: { reason: "fx_missing", status: "missing", detail: "환율 기준일 없음" } } },
    [`runs/${ID_A}/plan.json`]: plan({}),
    ...base(ID_B, "SYN-B", "Synthetic B"),
    [`runs/${ID_B}/plan.json`]: plan({ execution_blocked: { reason: "gate_stop", detail: "게이트 정지" } }),
    ...base(ID_C, "SYN-A", "Synthetic A"),
    [`runs/${ID_C}/plan.json`]: plan({ fx_blocked: true }),
  };
}

async function withPage(run) {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const origin = new URL(server.url).origin;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    try {
      await mockProduction(context, origin, { expanded: true, fullRoutes: true, extraRaw: blockedRunFiles() });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e.message)));
      await run(page, origin);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  } finally { await browser?.close(); await server.close(); }
}

test("R1·R2: 차단 회차 상세에서 주문은 숨기고 참고 가격은 유지하며 주문 시점 안내는 없다", { timeout: 120000 }, async () => {
  await withPage(async (p, o) => {
    await p.goto(`${o}/log.html#/run/${ID_A}`);
    await p.getByText("환율 차단으로 주문이 없습니다.", { exact: true }).waitFor();
    // 차단 배지는 판단과 분리된 경고 줄이다
    assert.match(await p.locator(".hero").innerText(), /환율 차단/);
    // 참고 가격(2·3차 관심가)은 보이고, 주문 행은 보이지 않는다
    await p.locator(".tk-watch").first().waitFor();
    assert.equal(await p.locator(".tk-watch").count(), 2);
    assert.match(await p.locator(".run").innerText(), /2차 관심가/);
    assert.match(await p.locator(".run").innerText(), /3차 관심가/);
    assert.match(await p.locator(".run").innerText(), /참고 가격 · 주문이 아닙니다/);
    assert.doesNotMatch(await p.locator(".run").innerText(), /1차 매수/);
    assert.equal(await p.getByText("지정가", { exact: true }).count(), 0);
    // 주문 시점 안내(plan.session)는 차단 시 표시하지 않는다
    assert.equal(await p.getByText("다음 정규장 지정가", { exact: true }).count(), 0);
    // 참고 가격 구간(비중 축소 구간)은 사실(facts)로 유지된다
    assert.match(await p.locator(".run").innerText(), /비중 축소 구간/);
  });
});

test("R1·R2: brief·plan 차단 불일치 시 차단 쪽이 우선되고 구버전 fx_blocked도 차단으로 본다", { timeout: 120000 }, async () => {
  await withPage(async (p, o) => {
    // B: brief는 정상, plan만 gate_stop 차단 — 차단 표시가 나와야 한다
    await p.goto(`${o}/log.html#/run/${ID_B}`);
    await p.getByText("실행 차단으로 주문이 없습니다.", { exact: true }).waitFor();
    assert.match(await p.locator(".hero").innerText(), /게이트 정지/);
    await p.locator(".tk-watch").first().waitFor();
    assert.equal(await p.locator(".tk-watch").count(), 2);
    assert.doesNotMatch(await p.locator(".run").innerText(), /1차 매수/);
    assert.equal(await p.getByText("다음 정규장 지정가", { exact: true }).count(), 0);
    // C: 구버전 fx_blocked만 있는 기록 — 환율 차단으로 승격된다
    await p.goto(`${o}/log.html#/run/${ID_C}`);
    await p.getByText("환율 차단으로 주문이 없습니다.", { exact: true }).waitFor();
    assert.match(await p.locator(".hero").innerText(), /환율 차단/);
    assert.equal(await p.getByText("1차 매수", { exact: true }).count(), 0);
  });
});

const PALETTES = ["graphite", "midnight", "stone", "porcelain", "editorial"];

test("R3: 기간 프리셋 선택은 다섯 팔레트에서 밑줄 문법이다", { timeout: 180000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const origin = new URL(server.url).origin;
    for (const palette of PALETTES) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      try {
        await context.addInitScript((id) => localStorage.setItem("sa:theme", id), palette);
        await mockProduction(context, origin, { expanded: true, fullRoutes: true });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(String(e.message)));
        await page.goto(`${origin}/log.html#/assets`);
        await page.locator(".period-dock").waitFor();
        assert.equal(await page.locator("html").getAttribute("data-palette"), palette);
        const preset = page.locator('.period-dock-presets button', { hasText: "전체" });
        await preset.click();
        await page.locator('.period-dock-presets button[aria-pressed="true"]').waitFor();
        const style = await page.evaluate(() => {
          const pressed = document.querySelector('.period-dock-presets button[aria-pressed="true"]');
          const plain = document.querySelector('.period-dock-presets button:not([aria-pressed="true"])');
          if (!pressed?.isConnected || !plain?.isConnected) throw new Error("period dock preset is not attached");
          const s = getComputedStyle(pressed);
          const p = getComputedStyle(plain);
          return { boxShadow: s.boxShadow, backgroundColor: s.backgroundColor, color: s.color,
            plainColor: p.color, plainBackground: p.backgroundColor,
            height: pressed.getBoundingClientRect().height };
        });
        // 밑줄: inset -2px 그림자, 채움 배경 없음, 선택 글자색은 비선택과 다르다
        assert.match(style.boxShadow, /inset/);
        assert.match(style.boxShadow, /-2px/);
        assert.equal(style.backgroundColor, "rgba(0, 0, 0, 0)");
        assert.equal(style.backgroundColor, style.plainBackground);
        assert.notEqual(style.color, style.plainColor);
        assert.ok(style.height >= 44, `preset touch height ${style.height} < 44 (${palette})`);
        // 키보드 포커스: Tab 뒤 포커스한 프리셋에 포커스 링이 보인다
        await page.keyboard.press("Tab");
        await preset.focus();
        const outline = await page.evaluate(() => {
          const b = document.querySelector('.period-dock-presets button[aria-pressed="true"]');
          const s = getComputedStyle(b);
          return { style: s.outlineStyle, width: s.outlineWidth };
        });
        assert.notEqual(outline.style, "none");
        assert.notEqual(outline.width, "0px");
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
  } finally { await browser?.close(); await server.close(); }
});
