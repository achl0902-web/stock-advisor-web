import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { heatTime, addHeatmap } from "../test/fixtures/heatmap.mjs";

async function market(state, width, height, run) {
  const browser = await launchBrowser(), server = await serveDemo(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 761,
      hasTouch: width < 761, reducedMotion: "reduce" });
    const io = await mockProduction(context, origin, { expanded: true, f3History: true, fixedTime: heatTime,
      configureBoard: board => addHeatmap(board, state) });
    const p = await context.newPage(), errors = [];
    p.on("pageerror", e => errors.push(e.message));
    await p.clock.setFixedTime(new Date(heatTime));
    await p.goto(origin + "/log.html#/market");
    if (width < 761) await p.getByRole("tab", { name: "히트맵" }).click();
    const h = p.locator(".heat");
    await h.waitFor();
    await run(p, h);
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
    assert.ok(io.seen.every(r => ["GET", "OPTIONS"].includes(r.method)));
  } finally {
    await browser.close();
    await server.close();
  }
}
test("예전 표본이 있어도 네 지수의 구성·등락 데이터로 바꿔 표시하지 않는다", {timeout:90_000}, async()=>{
  for (const state of ["ok", "partial", "stale", "unavailable", "legacy"]) {
    await market(state, 390, 844, async (p,h) => {
      const picker = h.getByRole("group",{name:"지수 선택"});
      const tabs = ["코스피 200","코스닥 150","S&P 500","나스닥 100"];
      assert.deepEqual(await picker.locator("button").allTextContents(),tabs);
      for (const name of tabs) {
        await picker.getByRole("button",{name,exact:true}).click();
        assert.equal(await h.getByRole("heading",{name:"시장 히트맵",exact:true}).count(),1);
        assert.equal(await picker.getByRole("button",{name,exact:true}).getAttribute("aria-pressed"),"true");
        assert.equal(await h.getByRole("button",{name:/주요 종목|종목별|섹터별|^국내 지수$/}).count(),0);
        assert.deepEqual(await h.locator(".heat-counts b").allTextContents(),["—","—","—"]);
        assert.equal(await h.locator(".heat-rail i, .nested-stock, .heat-index-list li").count(),0);
        assert.ok((await h.locator(".heat-map-empty").innerText()).startsWith(name));
        assert.equal(await h.locator(".heat-index-canvas").evaluate(node =>
          !!(node.compareDocumentPosition(document.querySelector(".heat-breadth")) & Node.DOCUMENT_POSITION_PRECEDING)),true);
      }
      const trigger = h.getByRole("button",{name:"히트맵 정보"});
      await trigger.focus(); await p.keyboard.press("Enter");
      assert.match(await h.locator(".heat-index-basis").innerText(),/대표 종목으로 대체하지 않습니다/);
      await p.keyboard.press("Escape");
      assert.equal(await trigger.getAttribute("aria-expanded"),"false");
      assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
    });
  }
});
