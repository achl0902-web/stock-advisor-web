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
    raw["etfwatch/reports/426020.md"] = "# TIME (426020) 구성 변경 이력\n- 데이터: 테스트\n## 리밸런싱 일지 (0회)\n";
    raw["etfwatch/reports/426020_performance.json"] = {schema:1,currency:"KRW",basis:"vendor_adjusted_market_close",active:"426020",passive:"360750",
      asof:"2026-12-09",rows:[["2026-11-02",100,100],["2026-12-08",120,110],["2026-12-09",130,115]]};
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
  assert.equal(await p.locator(".asset-reels").count(),0,"처음 열 때는 비교할 값이 없어 움직이지 않는다");
  await p.locator("[data-compare-key=pension]").evaluate(el=>el.click());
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

test("숫자는 자릿수·부호·단위가 바뀌어도 실제 값의 방향으로 굴러간다", {timeout:30000}, () => stage("no-preference", async p => {
  await p.locator("[data-actual-total]").waitFor();
  const seen = await p.evaluate(async () => {
    const m = await import("/assets/asset-motion.js"), out = [];
    const native = Element.prototype.animate;
    let frames = [];
    Element.prototype.animate = function(k, o) { if (this.dataset?.reel !== undefined) frames.push(k.transform); return native.call(this, k, o); };
    const box = document.createElement("div");
    box.className = "asset-workspace";
    document.body.append(box);
    const play = (before, after) => {
      frames = [];
      box.innerHTML = `<b><span data-asset-figure="t"><span>${after}</span></span></b>`;
      m.rollAmounts({ querySelectorAll: s => box.querySelectorAll(s), querySelector: () => null }, before == null ? new Map() : new Map([["t", before]]));
      const way = !frames.length ? "none" : frames.every(f => f[0] === "translateY(0)") ? "up" : frames.every(f => f[1] === "translateY(0)") ? "down" : "mixed";
      m.finishAmountRolls(document);
      return way;
    };
    for (const pair of [["1억원","9,950만원"],["9,950만원","1.01억원"],["1,234만원","1,221만원"],["+120만원","−35만원"],["−35만원","−80만원"],
      ["−80만원","−35만원"],["+9.80%","+10.20%"],["+10.20%","+9.80%"],["$1.01M","$998K"],["180원","$1"],["180원","180원"],[null,"180원"]]) out.push(play(...pair));
    Element.prototype.animate = native;
    box.remove();
    return out;
  });
  assert.deepEqual(seen, ["down","up","down","down","down","up","up","down","down","none","none","none"]);
}));

test("종목명과 아랫줄이 같은 세로선에서 시작하고 그 왼쪽 견본의 누르는 자리는 44px다", {timeout:30000}, () => stage("reduce", async p => {
  const row = p.locator(".holds .hold").first();
  await row.waitFor();
  const at = await row.evaluate(el => {
    const r = document.createRange(); r.selectNodeContents(el.querySelector(".hold-open"));
    const s = el.querySelector(".allocation-swatch").getBoundingClientRect();
    return { name: r.getBoundingClientRect().left, color: el.querySelector(".sw").getBoundingClientRect().left, sub: el.querySelector(".hold-sub").getBoundingClientRect().left, w: s.width, h: s.height };
  });
  assert.ok(Math.abs(at.name - at.sub) <= 1 && at.color < at.name - 8, JSON.stringify(at));
  assert.ok(at.w >= 44 && at.h >= 44, JSON.stringify(at));
}));

test("새로 읽는 도중 환율 이력이 잠깐 비어도 고른 달러 표시는 돌아온다", {timeout:30000}, () => stage("reduce", async p => {
  await p.locator("[data-unit=USD]").evaluate(el => el.click());
  const units = await p.evaluate(async () => {
    const { state } = await import("/assets/store.js"), { renderAccounts } = await import("/assets/view-assets.js");
    const read = () => document.querySelector("[data-unit=USD]")?.getAttribute("aria-pressed") ?? null, worth = state.model.worth, out = [read()];
    state.model.worth = { ...worth, fx: worth.fx.map(() => null) }; renderAccounts(); out.push(read());
    state.model.worth = worth; renderAccounts(); out.push(read());
    return out;
  });
  assert.deepEqual(units, ["true", null, "true"]);
}));

test("구간을 잰 뒤 같은 날을 다시 누르면 그날의 값이 나온다", {timeout:30000}, () => stage("reduce", async p => {
  const chart = p.locator(".asset-lens").first();
  await chart.waitFor();
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  const at = (type, f) => chart.dispatchEvent(type, {pointerType:"touch",isPrimary:true,clientX:box.x + box.width * f,clientY:box.y + 80,buttons:1});
  const tip = chart.locator(".ln-tip");
  await at("pointerdown", .3);
  await p.waitForFunction(() => document.querySelector(".asset-lens.is-measuring, .asset-lens .is-measuring"));
  await at("pointermove", .8);
  await at("pointerup", .8);
  assert.match(await tip.innerText(), /→/);
  await at("pointerdown", .8);
  assert.doesNotMatch(await tip.innerText(), /→/);
}));

test("ETF 화면에 다녀와도 기간 도크가 자산 화면을 바꾼다", {timeout:30000}, () => stage("reduce", async p => {
  const preset = key => p.locator(`.asset-period-presets [data-dock-period="${key}"]`);
  const from = () => p.locator("#view [data-date=from]").inputValue();
  await preset("7").click();
  const week = await from();
  await preset("all").click();
  await p.evaluate(() => { location.hash = "#/market/etf"; });
  await p.locator("[data-etf-comparison]").waitFor();
  await p.evaluate(() => { location.hash = "#/assets"; });
  await preset("7").click();
  assert.equal(await preset("7").getAttribute("aria-pressed"), "true");
  assert.equal(await from(), week, "자산 자료의 날짜로 움직인다");
}));
