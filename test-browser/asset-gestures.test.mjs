import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { fixtureFiles } from "../test/fixtures/f-design.mjs";

async function stage(reducedMotion, run) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion });
    const opts = { expanded: true, long: true };
    const {raw} = fixtureFiles(opts);
    const a = raw["config/accounts.json"].main;
    a.holdings[0].qty = 2;
    a.cash_krw = 10;
    a.holdings.push({symbol:"SYN-D",qty:1,currency:"KRW"});
    await mockProduction(ctx, origin, {...opts, extraRaw: raw, configureBoard(board) {
      const w = board["networth--history.json"], mark = w.v.main;
      const n = w.t.length, day = w.t.at(-1);
      const pa = Array.from({length:n}, (_, i) => 40 + i);
      w.px["SYN-A"] = [0,pa];
      w.px["SYN-D"] = [0,Array(n).fill(50)];
      w.cur["SYN-D"] = "KRW";
      w.pos.main = [[0,{"SYN-A":2,"SYN-D":1},10,0,{"SYN-A":80}]];
      for (let i = 0; i < n; i++) mark[i] = 2*pa[i] + 60;
      const rows = board["market--snapshot.json"].watch;
      Object.assign(rows[0],{last:40,prev:39,chg_pct:100/39,spark:[39,40]});
      rows.push({code:"SYN-D",yf:"SYN-D",name:"Synthetic D",last:50,prev:50,chg_pct:0,date:day,market:"KR",doc:"SYN-D",
        spark:[50,50],accounts:[],orders:[],fills:[],levels:[],lines:[]});
    }});
    const p = await ctx.newPage(), errors = [];
    p.on("pageerror", e => errors.push(String(e)));
    await p.addInitScript(() => {
      window.assetGestures = [];
      const native = Element.prototype.animate;
      Element.prototype.animate = function(...args) {
        if (this.matches(".ln-lens-halo")) window.assetGestures.push("lens");
        if (this.matches("[data-hold-index]")) window.assetGestures.push("rank:" + this.dataset.peek);
        return native.apply(this, args);
      };
    });
    await p.goto(origin + "/log.html#/assets");
    await run(p);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); await server.close(); }
}
for (const preference of ["no-preference","reduce"]) test("자산: 실제 거래일 렌즈·순위 변경·기간 인디케이터 ("+preference+")", {timeout:60000}, () => stage(preference, async p => {
  const reduced = preference === "reduce";
  const gestures = () => p.evaluate(() => window.assetGestures);
  const chart = p.locator(".asset-lens").first(), chosen = p.locator(".ln-selected").first();
  await chart.waitFor();
  await chart.scrollIntoViewIfNeeded();
  await chart.press("Home");
  assert.notEqual(await chosen.locator("span").first().getAttribute("aria-label"), "선택 날짜 2026-12-02");
  const box = await chart.boundingBox();
  await chart.dispatchEvent("pointerdown",{pointerType:"touch",clientX:box.x + box.width * ((8 + 584 * 11 / 12) / 600),clientY:box.y + 80,buttons:1});
  assert.equal(await chosen.locator("span").first().getAttribute("aria-label"), "선택 날짜 2026-12-02");
  assert.equal(await p.locator("[data-actual-total]").innerText(), await chosen.locator("b").innerText());
  await chart.dispatchEvent("pointerup",{pointerType:"touch"});
  assert.equal(await p.locator("[data-actual-total]").innerText(),"200원");
  assert.equal((await gestures()).includes("lens"), !reduced);

  const sort = p.getByLabel("보유 종목 정렬");
  await sort.evaluate(el => el.scrollIntoView({block:"center"}));
  assert.ok((await sort.boundingBox()).height >= 44);
  const rows = p.locator(".holds [data-hold-index]");
  const readRows = () => rows.evaluateAll(nodes=>nodes.map(n=>[n.dataset.peek,n.textContent.trim()]));
  const before = await readRows();
  assert.deepEqual(before.map(([code])=>code),["SYN-A","SYN-D","SYN-C"]);
  await sort.selectOption("return");
  const byReturn = await readRows();
  assert.deepEqual(byReturn.map(([code])=>code),["SYN-C","SYN-A","SYN-D"]);
  assert.deepEqual(byReturn.slice().sort(),before.slice().sort(),"수익률 정렬은 실제 숫자나 라벨을 바꾸지 않는다");
  assert.equal(await p.locator(".holds li").last().locator(".hold-top b").innerText(),"현금");
  assert.equal((await gestures()).some(x=>x.startsWith("rank:")), !reduced);
  await sort.selectOption("value");
  assert.deepEqual((await readRows()).map(([code])=>code),["SYN-A","SYN-C","SYN-D"]);

  const preset = p.locator(".asset-period-presets");
  await preset.locator("[data-dock-period=all]").click();
  assert.equal(await preset.locator("[data-dock-period=all]").getAttribute("aria-pressed"),"true");
  await preset.locator("[data-dock-period='7']").click();
  assert.equal(await preset.locator("[data-dock-period='7']").getAttribute("aria-pressed"),"true");
  assert.equal(await preset.locator("button[aria-pressed=true]").count(),1);
  const pill = () => preset.evaluate(el => {
    const css = getComputedStyle(el, "::after");
    return {opacity: css.opacity, translate: css.translate, time: css.transitionDuration};
  });
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".asset-period-presets"),"::after").opacity === "1");
  const css = await pill();
  assert.equal(css.opacity,"1");
  assert.equal(css.time === "0s",reduced,"움직임 줄이기는 선택 표시를 즉시 이동");
  assert.equal(await p.evaluate(()=> document.documentElement.scrollWidth <= innerWidth),true);
}));

test("OS 동작 줄이기를 켜면 진행 중인 롤링과 화면 아래 대기를 취소하고 실제 숫자를 유지한다", {timeout:30000}, () => stage("no-preference", async p => {
  const total=p.locator("[data-actual-total]");
  await total.waitFor();
  await p.waitForFunction(()=>document.querySelector(".asset-reels"));
  const original=await total.innerText();
  await p.evaluate(()=>{
    const mq=matchMedia("(prefers-reduced-motion: reduce)");
    window.reducedChange=new Promise(resolve=>mq.addEventListener("change",()=>resolve(),{once:true}));
  });
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.evaluate(()=>window.reducedChange);
  assert.equal(await p.locator(".asset-reels").count(),0,"already-running strips removed without touching the page");
  assert.equal(await total.innerText(),original);
  await p.locator(".holds li").last().scrollIntoViewIfNeeded();
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await p.locator(".asset-reels").count(),0,"pending offscreen rows must not start");
}));
