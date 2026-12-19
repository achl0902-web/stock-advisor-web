import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { marketWires } from "../test/fixtures/market-heatmap.mjs";
import { palettes } from "../test/fixtures/palettes.mjs";

const NOW = "2026-12-17T01:00:00Z";
const DATA = "/repos/achl0902-web/stock-advisor-data";
const onRead = "https://api.github.com/repos/achl0902-web/stock-advisor/contents/config/price_alerts.json?ref=main";
const dispatch = "**/stock-advisor-runner/actions/workflows/publish.yml/dispatches";
const requestBody = {ref:"main", inputs:{target:"refresh"}};
const makeGate = () => {
  let open; const pending = new Promise(resolve => { open = resolve; });
  return {open,pending};
};

async function stage({width, reducedMotion, complete}, body) {
  const server = await serveDemo(), origin = new URL(server.url).origin, browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport:{width,height:844}, isMobile:true, hasTouch:true, reducedMotion });
    const old = marketWires({kr:{tradeDate:"2026-12-17",session:"open",collectedAt:"2026-12-17T00:59:14Z"}});
    const io = await mockProduction(ctx, origin, { expanded:true, fullRoutes:true, f3Orders:true, f3History:true, fixedTime:NOW,
      marketHeatmap:complete ? old : {},
      onPublish:snap => {
        snap.watch[0].last = 171;
        snap.macro[0].last = 1321;
        if (complete) snap.plan_lines = {"SYN-A":[]}; // Gate the source read before the new view paints.
      },
    });
    const p = await ctx.newPage(), errors = [];
    p.on("pageerror", e=>errors.push(e.message));
    p.setDefaultTimeout(10_000);
    await p.clock.setFixedTime(new Date(NOW));
    await p.goto(origin+"/log.html#/market");
    await p.locator(".selected-price").waitFor();
    await p.locator(".w-row").filter({hasText:"Synthetic A"}).click();
    await p.evaluate(()=>document.fonts.ready);
    await body({p,ctx,io,origin});
    assert.deepEqual(io.unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); await server.close(); }
}

function installUpdatedHeat(ctx, origin, published) {
  const sha = value => createHash("sha1").update(value).digest("hex"), blobs = new Map();
  const head = sha("new-hm-tree");
  const wires = marketWires({
    kr:{tradeDate:"2026-12-17",session:"open",collectedAt:"2026-12-17T01:01:14Z", missing:["9SYN01"]},
    us:{tradeDate:"2026-12-16",session:"closed",collectedAt:"2026-12-17T01:01:18Z", missing:["SIM01"]},
  });
  const tree = Object.entries(wires).map(([market,wire])=>{
    const text = JSON.stringify(wire), key = sha(text);
    blobs.set(key,wire);
    return {path:`heatmap-${market.toLowerCase()}.json`, type:"blob", sha:key};
  });
  return ctx.route("https://api.github.com"+DATA+"/**", route=>{
    if (!published() || route.request().method() !== "GET") return route.fallback();
    const path = new URL(route.request().url()).pathname.slice(DATA.length);
    const reply = json=>route.fulfill({status:200,json,headers:{"access-control-allow-origin":origin}});
    if (path === "/branches/market-heatmap") return reply({commit:{sha:head}});
    if (path === `/git/trees/${head}`) return reply({tree});
    if (path.startsWith("/git/blobs/") && blobs.has(path.slice(11))) return reply(blobs.get(path.slice(11)));
    return route.fallback();
  });
}

const status = p => p.locator(".refresh-announcement");
const stageIs = (p,s) => p.locator(`.refresh-capsule[data-refresh-stage="${s}"]`).waitFor();
const height = p => p.locator("#root .top").evaluate(e=>e.getBoundingClientRect().height);
const headerSizes = p => p.locator("#root .top").evaluate(header=>{
  const button = header.querySelector(".refresh-capsule"), copy = button.querySelector(".refresh-capsule-copy");
  const sizes = () => ({
    header:header.getBoundingClientRect().height,
    button:button.getBoundingClientRect().height,
    clock:header.querySelector(".fresh-times").getBoundingClientRect().height,
  });
  const normal = sizes(), previous = copy.style.letterSpacing;
  // Emulate wider Korean fallback metrics without a browser-specific font package.
  copy.style.letterSpacing = "1.75px";
  try { return {normal, wide:sizes()}; }
  finally { copy.style.letterSpacing = previous; }
});
async function preserveHeader(p, before) {
  const after = await headerSizes(p);
  for (const width of ["normal","wide"]) for (const part of ["header","button","clock"]) {
    assert.ok(Math.abs(after[width][part]-before[width][part])<=1,
      `${width} caption / ${part}: ${before[width][part]} → ${after[width][part]}px`);
  }
}
const counters = io => io.seen.filter(x=>x.method==="POST").length;

test("시장 버튼: 요청, 게시 대기, 실제 화면 반영, 완료와 시세·평가손익 동기화", {timeout:65_000}, () =>
  stage({width:390,reducedMotion:"no-preference",complete:true}, async ({p,ctx,io,origin})=>{
    const receipt = makeGate(), paint = makeGate();
    let accepted = false, requested = 0, reading = 0;
    await installUpdatedHeat(ctx, origin, ()=>accepted);
    await ctx.route(dispatch, async route=>{
      if (route.request().method() !== "POST") return route.fallback();
      requested++;
      await receipt.pending;
      accepted = true;
      await route.fallback();
    });
    await ctx.route(onRead, async route=>{
      if (accepted && route.request().method()==="GET") {
        reading++;
        await paint.pending;
      }
      await route.fallback();
    });
    const lastPrices = p.locator(".fresh-times"), price = p.locator(".selected-price b"), capsule = p.locator(".refresh-capsule");
    const oldTimes = await lastPrices.innerText(), oldPrice = await price.innerText();
    const width = () => capsule.evaluate(e=>e.getBoundingClientRect().width);
    const beforeWidth = await width(), beforeHeight = await height(p), beforeSizes = await headerSizes(p);
    try {
      await p.getByRole("button",{name:"새로 불러오기",exact:true}).click();
      await stageIs(p,"requesting");
      assert.equal(await p.getByRole("button",{name:"갱신 중",exact:true}).isDisabled(),true);
      assert.match(await status(p).textContent(),/수집을 요청/);
      assert.equal(await lastPrices.innerText(),oldTimes);
      assert.equal(await price.innerText(),oldPrice);
      assert.ok(Math.abs(await width()-beforeWidth)<=1);
      assert.ok(Math.abs(await height(p)-beforeHeight)<=1);
      await capsule.evaluate(el=>el.click()); // native disabled control does not dispatch a second request
      await p.waitForFunction(()=>document.querySelector(".refresh-capsule")?.dataset.refreshStage==="requesting");
      receipt.open();
      await stageIs(p,"waiting");
      await preserveHeader(p, beforeSizes);
      assert.match(await status(p).textContent(),/새 게시를 기다려요/);
      assert.doesNotMatch(await status(p).textContent(),/실행 중|\d+%|예상/);
      assert.equal(await lastPrices.innerText(),oldTimes);
      assert.equal(await price.innerText(),oldPrice);
      assert.ok(Math.abs(await height(p)-beforeHeight)<=1);
      if (process.env.REFRESH_CAPTURE_DIR) {
        await p.locator("#root .top").screenshot({path:resolve(process.env.REFRESH_CAPTURE_DIR,"market-waiting-390.png")});
      }
      await stageIs(p,"applying");
      assert.match(await status(p).textContent(),/화면에 반영하는 중/);
      assert.match(await p.locator(".refresh-publication").innerText(),/시세판·평가손익 게시 확인 · 화면 반영 중/);
      assert.equal(await lastPrices.innerText(),oldTimes);
      assert.equal(await price.innerText(),oldPrice);
      assert.ok(reading>0);
      paint.open();
      await stageIs(p,"done");
      assert.match(await price.innerText(),/171/);
      assert.match(await lastPrices.innerText(),/시세 수집 12\/17 10:01[\s\S]*자산 이력 12\/17 10:01/);
      assert.match(await p.locator(".refresh-publication").innerText(),/국내 히트맵 갱신 완료.*미국 히트맵 갱신 완료/);
      await preserveHeader(p, beforeSizes);
      assert.ok(Math.abs(await width()-beforeWidth)<=1);
      assert.ok(Math.abs(await height(p)-beforeHeight)<=1);
      assert.equal(requested,1);
      assert.equal(counters(io),1);
      assert.deepEqual(io.dispatched,[requestBody]);
      await p.locator("#tabbar [data-tab=assets]").click();
      assert.equal(await p.locator(".asset-header [data-actual-total] [data-krw]").getAttribute("data-krw"),"231");
      assert.equal(counters(io),1);
    } finally { receipt.open(); paint.open(); }
  }));

test("320px·여덟 테마: 실패·기존 유지와 부분 갱신을 구분하며 재시도는 한 번만 요청", {timeout:50_000}, () =>
  stage({width:320,reducedMotion:"reduce",complete:false}, async ({p,io})=>{
    const lastPrices = p.locator(".fresh-times"), price = p.locator(".selected-price b"), capsule = p.locator(".refresh-capsule");
    const oldTimes = await lastPrices.innerText(), oldPrice = await price.innerText();
    const width = () => capsule.evaluate(e=>e.getBoundingClientRect().width);
    const beforeWidth = await width(), beforeHeight = await height(p);
    io.failNext({path:"actions/workflows/publish.yml/dispatches",status:403});
    await capsule.tap();
    await stageIs(p,"unchanged");
    assert.match(await capsule.innerText(),/기존 유지/);
    assert.match(await status(p).textContent(),/기존 자료를 유지합니다/);
    assert.match(await p.locator(".refresh-publication").innerText(),/기존 데이터를 유지합니다/);
    assert.equal(await lastPrices.innerText(),oldTimes);
    assert.equal(await price.innerText(),oldPrice);
    assert.equal(counters(io),1);
    assert.equal(io.dispatched.length,0);
    assert.ok(Math.abs(await width()-beforeWidth)<=1);
    assert.ok(Math.abs(await height(p)-beforeHeight)<=1);
    for (const palette of palettes) {
      await p.evaluate(palette=>window.saTheme.set(palette),palette);
      const geometry = await capsule.evaluate(button=>{
        const label = button.querySelector(".refresh-capsule-stage"), c = button.getBoundingClientRect(), l=label.getBoundingClientRect();
        return {fit:c.left<=l.left && c.right>=l.right && c.top<=l.top && c.bottom>=l.bottom,
          animations:button.getAnimations({subtree:true}).length, w:c.width,h:c.height,
          overflow:document.documentElement.scrollWidth-innerWidth};
      });
      assert.ok(geometry.fit && geometry.w>=44 && geometry.h>=44 && geometry.overflow<=1,JSON.stringify({palette,geometry}));
      assert.equal(geometry.animations,0);
    }
    await capsule.tap();
    await stageIs(p,"partial");
    assert.match(await capsule.innerText(),/일부 갱신/);
    assert.match(await p.locator(".refresh-publication").innerText(),/시세판·평가손익 갱신 완료/);
    assert.match(await p.locator(".refresh-publication").innerText(),/히트맵.*기존 데이터를 유지합니다/);
    assert.match(await price.innerText(),/171/);
    assert.equal(counters(io),2);
    assert.deepEqual(io.dispatched,[requestBody]);
  }));
