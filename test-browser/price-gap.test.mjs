import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

test("iPhone 가격선 간격: 날짜 있는 갱신과 동작 줄이기, 종목 변경", {timeout:60_000}, async () => {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width:390, height:844 }, isMobile:true, hasTouch:true });
    let refresh = 0;
    const io = await mockProduction(context, origin, {
      expanded:true, fullRoutes:true, f3Orders:true, f3History:true, connected:true,
      fixedTime:"2026-12-17T01:00:00Z",
      configureBoard: board => {
        const a = board["market--snapshot.json"].watch[0];
        a.date="2026-12-14"; a.last=9300;
        a.lines=[{price:10000,label:"합성 관심가",op:">="}];
        for (const file of ["barsrecent--SYN-A.json","bars--SYN-A.json"]) {
          const data=board[file].d; for(const key of ["o","h","l","c"]) data[key]=data[key].map(value=>9000+(value-100)*10); data.h[data.h.length-1]=12000; data.l[data.l.length-1]=8000;
        }
      },
      onPublish: snap => {
        const a = snap.watch[0];
        a.date = "2026-12-" + (15 + refresh); a.last = [10200, 10100][refresh++];
      },
    });
    await context.addInitScript(() => {
      window.gapAnimationCount = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function(...args) {
        if (this.classList.contains("price-gap-marker")) window.gapAnimationCount++;
        return animate.apply(this,args);
      };
    });
    const page = await context.newPage(), errors=[];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(10_000);
    await page.clock.setFixedTime(new Date("2026-12-17T01:00:00Z"));
    await page.goto(origin + "/log.html#/market");
    await page.locator(".w-row").filter({hasText:"Synthetic A"}).click();
    const levels=page.getByRole("tab",{name:"가격선",exact:true});
    await levels.focus(); await page.keyboard.press("Enter");
    const gap=page.locator(".price-gap"), reload=page.getByRole("button",{name:"새로 불러오기",exact:true});
    assert.match(await gap.innerText(), /합성 관심가 \+7\.53%/);
    assert.match(await gap.innerText(), /2026-12-14.*체결 여부와 별개/s);
    const geometry = () => page.locator(".rail").evaluate(rail => {
      const marker = rail.querySelector(".price-gap-marker");
      const bracket = rail.querySelector(".price-gap-bracket");
      const now = rail.querySelector(".rung-now");
      const other = [...rail.querySelectorAll(".rung-line")].find(el => el.dataset.priceLabel === "합성 관심가");
      return {cursor:parseFloat(marker.style.top), now:parseFloat(now.style.top), target:parseFloat(other.style.top),
        top:parseFloat(bracket.style.top), bottom:parseFloat(bracket.style.top)+parseFloat(bracket.style.height),
        color:getComputedStyle(bracket).borderLeftColor, border:getComputedStyle(bracket).borderLeftWidth};
    });
    await page.locator(".rung-hi").waitFor();
    const g0 = await geometry();
    assert.equal(g0.cursor,g0.now);
    assert.equal(g0.top,Math.min(g0.now,g0.target));
    assert.ok(Math.abs(g0.bottom-Math.max(g0.now,g0.target))<.01);
    assert.equal(g0.border,"1px");
    await page.evaluate(()=>document.documentElement.dataset.palette="folio");
    assert.notEqual((await geometry()).color,g0.color);
    assert.equal(await page.evaluate(()=>window.gapAnimationCount),0);
    await reload.click();
    await page.waitForFunction(()=>document.querySelector(".price-gap")?.textContent.includes("−1.96%"));
    assert.equal(await page.evaluate(()=>window.gapAnimationCount),1,JSON.stringify([g0,await geometry()]));
    const g1 = await geometry();
    assert.equal(g1.cursor,g1.now);
    assert.notEqual(g1.now,g0.now);
    assert.equal(g1.top,Math.min(g1.now,g1.target));
    assert.ok(Math.abs(g1.bottom-Math.max(g1.now,g1.target))<.01);
    await page.emulateMedia({reducedMotion:"reduce"});
    await reload.click();
    await page.waitForFunction(()=>document.querySelector(".price-gap")?.textContent.includes("−0.99%"));
    assert.equal(await page.evaluate(()=>window.gapAnimationCount),1);
    await page.getByRole("tab",{name:"관심종목",exact:true}).click();
    await page.locator(".w-row").filter({hasText:"Synthetic C"}).click();
    await levels.click();
    assert.equal(await gap.count(),0);
    assert.equal(await page.locator(".price-gap-bracket").count(),0);
    assert.equal(await page.evaluate(()=>window.gapAnimationCount),1);
    assert.deepEqual(errors,[]);
    assert.deepEqual(io.unexpected,[]);
  } finally {await browser.close();await server.close();}
});
