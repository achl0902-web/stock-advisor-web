import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { fixtureFiles } from "../test/fixtures/f-design.mjs";

for (const reducedMotion of ["no-preference","reduce"]) {
  test(`종목 시트 환율 두 겹: 기준일·금융 값·초점 (${reducedMotion})`, {timeout:45000}, async () => {
    const server=await serveDemo(), browser=await launchBrowser(), origin=new URL(server.url).origin;
    try {
      const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion});
      const opts={expanded:true,long:true};
      const { raw } = fixtureFiles(opts);
      let priceStart, priceEnd, selectedEnd;
      raw["config/accounts.json"].main.holdings[0].currency="USD";
      await mockProduction(ctx,origin,{...opts, extraRaw:raw, configureBoard(board) {
        const w=board["networth--history.json"], snap=board["market--snapshot.json"];
        priceStart=w.t[0]; priceEnd=w.t.at(-2); selectedEnd=w.t.at(-1);
        const prevDay=day=>new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
        w.cur["SYN-A"]="USD";
        w.px["SYN-A"]=[0,w.t.map(d=>d===selectedEnd?102:100)];
        w.fx=w.t.map(d=>d===priceEnd||d===selectedEnd?990:1000);
        w.v.main=w.t.map((d,i)=>w.fx[i]*w.px["SYN-A"][1][i]);
        w.price_basis={version:1,fx:[...w.t],px:{"SYN-A":[0,w.t.map(prevDay)]}};
        Object.assign(snap.watch[0],{market:"US",last:102,prev:100});
        Object.assign(snap.macro.find(r=>r.sym==="KRW=X"),{last:990,prev:1000});
      }});
      const p=await ctx.newPage(), errors=[];
      p.on("pageerror", e=>errors.push(String(e)));
      await p.goto(origin+"/log.html#/assets");
      const asset=p.locator('.holds [data-peek="SYN-A"]').first();
      await asset.click();
      const fx=p.locator(".sheet [data-part=보유] [data-peek-fx]");
      await fx.waitFor();
      const summary=fx.locator("summary"), values=fx.locator("dl");
      await p.waitForFunction(() => {
        const runs=document.querySelector(".sheet [data-runs]");
        const target=document.querySelector(".sheet [data-peek-fx] summary");
        return runs && !runs.textContent.includes("읽는 중") && target?.getBoundingClientRect().height >= 44;
      });
      assert.ok((await summary.boundingBox()).height>=44);
      assert.equal(await values.isVisible(),false);
      await summary.focus(); await summary.press("Enter");
      await values.waitFor();
      assert.deepEqual(await values.locator("b").allTextContents(),["+2.00%","−1.00%","+0.98%"]);
      assert.equal(await fx.locator("dl > div").first().evaluate(el=>getComputedStyle(el).animationName),
        reducedMotion==="reduce"?"none":"fx-price-reveal");
      const fxText=await fx.innerText();
      assert.ok(fxText.includes(`${priceStart} → ${priceEnd} · 공통 관측일`));
      assert.ok(fxText.includes(`선택 기간 ${priceStart} → ${selectedEnd}`));
      assert.match(fxText,/보유 손익이나 계좌의 환율 노출이 아닙니다/);
      // Assets can redraw while a side sheet is open or an async background load
      // finishes. Preserve the explanation and keyboard position.
      await p.evaluate(()=> document.querySelector(".asset-workspace").closest("#view").dispatchEvent(new CustomEvent("sa:assets-drawn")));
      assert.equal(await fx.evaluate(el=>el.open && el.querySelector("summary")===document.activeElement),true);
      assert.deepEqual(await values.locator("b").allTextContents(),["+2.00%","−1.00%","+0.98%"]);
      await p.getByRole("button",{name:"닫기",exact:true}).click();
      await p.locator('.holds [data-peek="SYN-C"]').first().click();
      assert.equal(await p.locator(".sheet [data-peek-fx]").count(),0);
      assert.deepEqual(errors,[]);
      await ctx.close();
    } finally { await browser.close(); await server.close(); }
  });
}
