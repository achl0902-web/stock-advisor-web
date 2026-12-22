import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { fixtureFiles } from "../test/fixtures/f-design.mjs";

for (const reducedMotion of ["no-preference","reduce"]) {
  test(`종목 시트 환율 두 겹: 기준일·금융 값·초점 (${reducedMotion})`, {timeout:45000}, async () => {
    const server=await serveDemo(), browser=await launchBrowser(), origin=new URL(server.url).origin;
    try {
      const ctx=await browser.newContext({viewport:{width:reducedMotion === "reduce" ? 320 : 390,height:844},isMobile:true,hasTouch:true,reducedMotion});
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
      assert.deepEqual(await values.locator("b").allTextContents(),["+2.00%","−1.00%","−0.02%p","+0.98%"]);
      const bars=fx.locator(".pk-fx-bar");
      assert.equal(await bars.first().evaluate(el=>getComputedStyle(el).animationName),
        reducedMotion==="reduce"?"none":"fx-bar-reveal");
      assert.deepEqual(await bars.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).animationDelay)),
        reducedMotion==="reduce" ? ["0s","0s","0s","0s"] : ["0s","0.035s","0.07s","0.105s"]);
      const geometry=()=>bars.evaluateAll(nodes=>nodes.map(g=>{const r=g.querySelector("rect");return {
        id:g.dataset.fxBar,y:Number(r.getAttribute("y")),h:Number(r.getAttribute("height"))
      }}));
      const layerGeometry=await geometry(), [usd,rate,cross,krw]=layerGeometry;
      assert.deepEqual(layerGeometry.map(b=>b.id),["usd","fx","cross","krw"]);
      for(const {y,h} of [usd,krw]) assert.ok(Math.abs(y+h-72)<1e-9,"positive bars end at the common zero");
      for(const {y} of [rate,cross]) assert.equal(y,72,"negative bars start at the common zero");
      for(const [bar,ratio] of [[rate,.5],[cross,.01],[krw,.49]]) assert.ok(Math.abs(bar.h/usd.h-ratio)<1e-9);
      assert.equal(await fx.locator('[data-fx-bar="cross"] .pk-fx-end').count(),1);
      const dollar=fx.getByRole("button",{name:"달러",exact:true}), won=fx.getByRole("button",{name:"원화",exact:true});
      assert.ok((await dollar.boundingBox()).height>=44 && (await won.boundingBox()).height>=44);
      assert.equal(await dollar.getAttribute("aria-pressed"),"true");
      assert.equal(await fx.locator("[data-fx-value]").innerText(),"+2.00%");
      await won.focus(); await won.press("Enter");
      assert.equal(await won.getAttribute("aria-pressed"),"true");
      assert.equal(await dollar.getAttribute("aria-pressed"),"false");
      assert.equal(await fx.locator("[data-fx-base]").innerText(),"원화 기준");
      assert.equal(await fx.locator("[data-fx-value]").innerText(),"+0.98%");
      assert.deepEqual(await geometry(),layerGeometry,"toggle only emphasizes, never rescales the data");
      assert.equal(await fx.locator(".pk-fx-plot").evaluate(el=>getComputedStyle(el,"::before").transitionDuration),
        reducedMotion==="reduce"?"0s":"0.26s");
      // Keep the chosen basis and keyboard control on an existing on-page refresh.
      const draw=()=>p.evaluate(()=>document.querySelector(".asset-workspace").closest("#view").dispatchEvent(new CustomEvent("sa:assets-drawn")));
      await draw();
      assert.equal(await won.evaluate(el=>el===document.activeElement && el.getAttribute("aria-pressed")==="true"),true);
      assert.equal(await fx.locator("[data-fx-value]").innerText(),"+0.98%");
      await dollar.press("Space");
      assert.equal(await dollar.getAttribute("aria-pressed"),"true");
      assert.equal(await fx.locator("[data-fx-value]").innerText(),"+2.00%");
      assert.equal(await fx.locator(".pk-fx-plot").evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      for(const palette of ["editorial","folio","graphite","midnight","stone","porcelain","obsidian","silver"]){
        await p.evaluate(name=>{document.documentElement.dataset.palette=name;},palette);
        assert.equal(await fx.locator(".pk-fx-values").evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,palette);
      }
      // Match the audit's enlarged text, without replacing real font/layout inputs.
      const chart=fx.locator(".pk-fx-chart"), dense=fx.locator(".pk-fx-chart.is-dense");
      const notePositions=()=>values.locator("dd").evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).position));
      assert.deepEqual(await notePositions(),Array(4).fill("absolute"));
      const enlarged=await p.addStyleTag({content:".pk-fx-values dd,.pk-fx-values dt,.pk-fx-switch button{font-size:26px!important}"});
      await dense.waitFor();
      assert.deepEqual(await notePositions(),Array(4).fill("static"));
      const overlap=await chart.locator("[data-fx-part]").evaluateAll(cells=>cells.map(cell=>{
        const label=cell.querySelector("dt").getBoundingClientRect(), value=cell.querySelector("dd").getBoundingClientRect();
        return Math.max(0, Math.min(label.bottom,value.bottom)-Math.max(label.top,value.top));
      }));
      assert.deepEqual(overlap,[0,0,0,0]);
      assert.equal(await values.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      assert.deepEqual(await values.locator("b").allTextContents(),["+2.00%","−1.00%","−0.02%p","+0.98%"]);
      await enlarged.evaluate(el=>el.remove());
      await dense.waitFor({state:"detached"});
      assert.deepEqual(await notePositions(),Array(4).fill("absolute"),"reverts to tips when labels fit again");
      const fxText=await fx.innerText();
      assert.ok(fxText.includes(`${priceStart} → ${priceEnd} · 공통 관측일`));
      assert.ok(fxText.includes(`선택 기간 ${priceStart} → ${selectedEnd}`));
      assert.match(fxText,/보유 손익이나 계좌의 환율 노출이 아닙니다/);
      // Assets can redraw while a side sheet is open or an async background load
      // finishes. Preserve the explanation and keyboard position.
      await summary.focus();
      await draw();
      assert.equal(await fx.evaluate(el=>el.open && el.querySelector("summary")===document.activeElement),true);
      assert.deepEqual(await values.locator("b").allTextContents(),["+2.00%","−1.00%","−0.02%p","+0.98%"]);
      await p.getByRole("button",{name:"닫기",exact:true}).click();
      await p.locator('.holds [data-peek="SYN-C"]').first().click();
      assert.equal(await p.locator(".sheet [data-peek-fx]").count(),0);
      assert.deepEqual(errors,[]);
      await ctx.close();
    } finally { await browser.close(); await server.close(); }
  });
}

test("달러 종목의 공통 관측일이 부족하면 0이나 임의 막대를 채우지 않는다", {timeout:45000}, async () => {
  const server=await serveDemo(), browser=await launchBrowser(), origin=new URL(server.url).origin;
  try{
    const ctx=await browser.newContext({viewport:{width:320,height:844},isMobile:true,hasTouch:true});
    const { raw } = fixtureFiles({});
    raw["config/accounts.json"].main.holdings[0].currency="USD";
    await mockProduction(ctx,origin,{extraRaw:raw, configureBoard(board){
      const w=board["networth--history.json"];
      w.cur["SYN-A"]="USD";
      delete w.price_basis;
      board["market--snapshot.json"].watch[0].market="US";
    }});
    const p=await ctx.newPage();
    await p.goto(origin+"/log.html#/assets");
    await p.locator('.holds [data-peek="SYN-A"]').first().click();
    const fx=p.locator(".sheet [data-peek-fx]");
    await fx.locator("summary").click();
    assert.match(await fx.innerText(),/공통 관측일이 2개 이상 필요/);
    assert.equal(await fx.locator("svg, [data-fx-mode], [data-fx-value]").count(),0);
    await ctx.close();
  }finally{await browser.close();await server.close();}
});
