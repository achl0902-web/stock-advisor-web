import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

test("증여 가정은 접힌 상세에서만 전환되고 실제 잔고·공유 화면은 그대로 유지한다", async () => {
  const dom = new JSDOM("<!doctype html><header class='top'></header><main id='view'></main>", {
    url: "https://example.test/log.html#/assets", pretendToBeVisual: true,
  });
  const names = ["window", "document", "location", "addEventListener", "removeEventListener", "requestAnimationFrame", "cancelAnimationFrame"];
  const previous = Object.fromEntries(names.map(k => [k, globalThis[k]]));
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, location: dom.window.location,
    addEventListener: dom.window.addEventListener.bind(dom.window),
    removeEventListener: dom.window.removeEventListener.bind(dom.window),
    requestAnimationFrame: callback => { callback(); return 1; }, cancelAnimationFrame: () => {},
  });
  try {
    const { state } = await import("../assets/store.js");
    const { renderAccounts } = await import("../assets/view-assets.js");
    state.model = {
      accounts: {
        main: { label: "주 계좌", holdings: [{ symbol: "TEST", qty: 10, currency: "USD", avg_price: 8 }] },
        bio: { label: "바이오", holdings: [{ symbol: "BIO", qty: 1, currency: "KRW", avg_price: 10 }] },
      },
      names: {}, quotes: { TEST: { price: 12, verified: true }, BIO: { price: 20, verified: true } },
      fx: 2, boardAt: new Date(), boardErrors: [], runs: [],
      worth: {
        t: ["2025-02-10", "2025-02-11", "2025-02-12"],
        v: { main: [1000, 850, 900], bio: [100, 105, 110] },
        f: { main: [0, -200, 0], bio: [0, 0, 0] },
        fx: [2, 2, 2], px: { TEST: [0, [10, 10, 12]] }, cur: { TEST: "USD" },
        events: { main: [{ d: "2025-02-11", label: "증여 TEST 10주" }] },
      },
    };
    dom.window.saFamily = false;
    renderAccounts();
    const root = dom.window.document.getElementById("view");
    assert.equal(root.querySelector(".gift-settings").open, false, "증여 토글은 상세에서만 나타남");
    assert.equal(root.querySelector('[data-gift-mode="actual"]').getAttribute("aria-pressed"), "true");
    const realPnl = root.querySelector(".perf b").textContent;
    const accountValue = root.querySelector(".account").textContent;
    root.querySelector('[data-gift-mode="without"]').click();
    assert.notEqual(root.querySelector(".perf b").textContent, realPnl);
    assert.match(root.querySelector(".gift-scenario-label").textContent, /가상/);
    assert.match(root.querySelector(".gift-delta").textContent, /실제 증여 반영 대비/);
    assert.equal(root.querySelector(".account").textContent.includes("TEST"), accountValue.includes("TEST"));
    root.querySelector('[data-gift-mode="actual"]').click();
    assert.equal(root.querySelector(".perf b").textContent, realPnl);
    assert.equal(root.querySelector(".gift-scenario-label"), null);

    dom.window.saFamily = true;
    renderAccounts();
    assert.equal(root.querySelector(".gift-settings"), null);
    assert.doesNotMatch(root.textContent, /증여|자녀|가상 시나리오/);
  } finally {
    // details.toggle은 다음 태스크에서 전달된다. 리스너가 남아 있을 동안 DOM을 유지한다.
    await new Promise(resolve => setTimeout(resolve, 0));
    for (const k of names) globalThis[k] = previous[k];
    dom.window.close();
  }
});
