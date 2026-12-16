import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {addIndexPreview,indexBoardFiles} from "../test/fixtures/index-preview.mjs";
import {palettes} from "../test/fixtures/palettes.mjs";
import {REGION,MOCK_HEAD,WHEN,krMarketFixture,markUndatedReferenceCapitalization,markAfterRegularClose,AFTER_VIEW_TIME} from "../test/fixtures/kr-market-feed.mjs";

const review=JSON.parse(readFileSync(new URL("../test/fixtures/index-heat-wire.json",import.meta.url)));
const BRANCH=REGION+"/branches/market-index-kr", CONTENT=REGION+"/contents/index-heatmap-kr.json";
const ORIGIN="https://api.github.com";
async function setup(options, run) {
  const srv=await serveDemo(), origin=new URL(srv.url).origin, browser=await launchBrowser();
  try {
    const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    if (!options.family) await c.addInitScript(()=>{
      localStorage.setItem("sa:settings",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",token:"PRIVATE_CANARY_TOKEN"}));
      localStorage.setItem("sa:index-heatmap:v1",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",enabled:true,cohort:true}));
    });
    const io=await mockProduction(c,origin,{expanded:true,f3History:true,fixedTime:WHEN,connected:false,share:options.family,repoPath:REGION+"/",
      configureBoard(board){addIndexPreview(board,review);indexBoardFiles(board);} });
    const p=await c.newPage(), errors=[], calls=[];
    p.on("pageerror",error=>errors.push(error.message));
    p.setDefaultTimeout(8000);
    if (options.expire) await p.clock.install({time:new Date(WHEN)});
    else await p.clock.setFixedTime(new Date(options.afterClose ? AFTER_VIEW_TIME : WHEN));
    await p.route("https://api.github.com/**",async route=>{
      const u=new URL(route.request().url());
      if (![REGION,BRANCH,CONTENT].includes(u.pathname)) return route.fallback();
      const headers={"access-control-allow-origin":origin,"access-control-allow-headers":"authorization,accept","access-control-allow-methods":"GET,OPTIONS"};
      if(route.request().method()==="OPTIONS") return route.fulfill({status:204,headers});
      assert.equal(u.origin,ORIGIN);
      assert.equal(route.request().method(),"GET");
      assert.equal(route.request().headers().authorization,options.family?"Bearer SHARE_CANARY_TOKEN":"Bearer PRIVATE_CANARY_TOKEN");
      calls.push(u.pathname+u.search);
      const json=(value,status=200)=>route.fulfill({status,json:value,headers});
      if(u.pathname===REGION) return json({private:!options.public,visibility:options.public?"public":"private",full_name:REGION.slice(7)});
      if(u.pathname===BRANCH) return options.noBranch ? json({message:"Not found"},404) : json({name:"market-index-kr",commit:{sha:MOCK_HEAD}});
      assert.equal(u.search,"?ref="+MOCK_HEAD);
      assert.equal(route.request().headers().accept,"application/vnd.github.raw+json");
      const w=options.unknownCap?markUndatedReferenceCapitalization(krMarketFixture()):krMarketFixture();
      if(options.afterClose) markAfterRegularClose(w);
      if(options.mixed) w.indexes.sp500={market:"US"};
      if(options.privateField) w.indexes.kospi200.rows[0].accounts={hedged:true};
      return json(w);
    });
    const heat=p.locator(".heat"), enter=async()=>{
      if(options.family) await p.goto(origin+"/index.html?view=family#market");
      else {
        await p.goto(origin+"/log.html#/assets");
        await p.locator(".period-dock .slider").waitFor();
        assert.deepEqual(calls,[]);
        await p.locator('#tabbar a[data-tab="sise"]').click();
      }
      await p.locator(".stage").waitFor();
      assert.deepEqual(calls,[]);
      await p.getByRole("tab",{name:"히트맵"}).click();
      await heat.getByRole("button",{name:"국내 지수",exact:true}).waitFor();
      assert.deepEqual(calls,[]);
    };
    await run({p,origin,heat,enter,calls});
    assert.deepEqual(errors,[]);
    assert.deepEqual(io.unexpected,[]);
    assert.ok(io.seen.every(r=>["GET","OPTIONS"].includes(r.method)));
    assert.equal(io.seen.filter(r=>io.feedBlobs.includes(r.path.slice("git/blobs/".length))).length,0);
  } finally {await browser.close();await srv.close();}
}

test("same KR-only feed is explicit, lazy and read-only in personal and family market views", {timeout:90_000}, async()=>{
  for(const family of [false,true]) await setup({family},async({p,heat,enter,calls})=>{
    await enter();
    const select=heat.getByRole("button",{name:"국내 지수",exact:true});
    await select.focus(); await p.keyboard.press("Enter");
    const kospi=heat.getByRole("button",{name:"코스피 200",exact:true});
    await kospi.waitFor();
    assert.equal(await kospi.evaluate(b=>b===document.activeElement),true);
    assert.match(await heat.locator(".heat-index-basis").innerText(),/구성증권 200개.*시세 집계 200개.*수신 구간.*원천 시각 미확인/s);
    assert.deepEqual(await heat.locator(".heat-counts:visible b").allTextContents(),["67","67","66"]);
    assert.deepEqual(calls,[REGION,BRANCH,CONTENT+"?ref="+MOCK_HEAD]);
    assert.equal(await heat.getByRole("button",{name:/나스닥 100|S&P 500/}).count(),0);
    assert.equal(await heat.locator(".heat-mode").count(),0);
    assert.equal(await heat.locator(".heat-nested .nested-stock").count(),200);
    assert.equal(await heat.locator(".heat-nested").getAttribute("data-area"),"cap");
    await heat.getByRole("searchbox").fill("9SYN01");
    const chart=heat.locator(".heat-index-list li button").first();
    await chart.focus(); await p.keyboard.press("Enter");
    await p.locator(".chart-host canvas").first().waitFor();
    assert.match(await p.locator(".stage .selected-quote").innerText(),/9SYN01\.KS/);
    await p.locator(".heat-return").click();
    assert.equal(await chart.evaluate(el=>el===document.activeElement),true);
    await heat.getByRole("button",{name:"코스닥 150",exact:true}).click();
    assert.match(await heat.locator(".heat-index-basis").innerText(),/구성증권 150개.*시세 집계 150개/s);
    assert.equal(await heat.locator(".heat-nested .nested-stock").count(),150);
    for(const [width,height] of [[320,568],[390,844],[430,932],[844,390]]) {
      await p.setViewportSize({width,height});
      // A visible chart above the heatmap resizes on the browser's next frame.
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      for(const palette of palettes) {
        await p.evaluate(theme=>document.documentElement.dataset.palette=theme,palette);
        const box=await heat.evaluate(root=>({outer:document.documentElement.scrollWidth-document.documentElement.clientWidth,
          sizes:[...root.querySelectorAll(".heat-kr-picker button")].map(b=>[b.scrollWidth-b.clientWidth,b.getBoundingClientRect().height]),
          overflow:[...document.querySelectorAll(".stage *, .heat *")].filter(el=>el.getBoundingClientRect().right>innerWidth+1)
            .slice(0,6).map(el=>[el.tagName,el.getAttribute("class"),Math.round(el.getBoundingClientRect().right)])}));
        assert.ok(box.outer<=1&&box.sizes.length===3&&box.sizes.every(([w,h])=>w<=1&&h>=44),JSON.stringify({family,palette,width,box}));
      }
    }
    await p.setViewportSize({width:390,height:844});
    await heat.getByRole("button",{name:"미국 주요 종목",exact:true}).click();
    await heat.getByRole("button",{name:"국내 지수",exact:true}).waitFor();
    assert.equal(await heat.locator(".heat-index-basis").count(),0);
    assert.equal(calls.length,3);
  });
});

test("public, missing, mixed, or non-market files fail closed to the original samples", {timeout:90_000}, async()=>{
  for(const options of [{public:true},{noBranch:true},{mixed:true},{privateField:true,family:true}]) await setup(options,async({heat,enter,calls})=>{
    await enter();
    await heat.getByRole("button",{name:"국내 지수",exact:true}).click();
    await heat.getByRole("status").filter({hasText:/국내 지수 시세를 확인하지 못해/}).waitFor();
    assert.equal(await heat.locator(".heat-index-basis").count(),0);
    assert.equal(await heat.getByRole("button",{name:"미국 주요 종목",exact:true}).count(),1);
    assert.equal(calls.length,options.public?1:options.noBranch?2:3);
  });
});

test("expiry and hiding market clear full-index state without scheduling a read", {timeout:75_000}, async()=>{
  await setup({expire:true},async({p,heat,enter,calls})=>{
    await enter(); await heat.getByRole("button",{name:"국내 지수",exact:true}).click();
    await heat.locator(".heat-index-basis").waitFor();
    await p.clock.fastForward(61_000);
    await heat.getByRole("status").filter({hasText:/유효 기간이 지나/}).waitFor();
    assert.equal(await heat.locator(".heat-index-basis").count(),0);
    assert.equal(calls.length,3);
  });
  await setup({},async({p,heat,enter,calls})=>{
    await enter(); await heat.getByRole("button",{name:"국내 지수",exact:true}).click();
    await heat.locator(".heat-index-basis").waitFor();
    await p.locator('#tabbar a[data-tab="assets"]').click();
    await p.locator(".period-dock .slider").waitFor();
    await p.locator('#tabbar a[data-tab="sise"]').click();
    await heat.getByRole("button",{name:"국내 지수",exact:true}).waitFor();
    assert.equal(await heat.locator(".heat-index-basis").count(),0);
    assert.equal(calls.length,3);
  });
});


test("KR reference capitalization with unknown date is labelled in sector and stock without promoting price finality", {timeout:60_000}, ()=>
  setup({family:true,unknownCap:true},async({p,heat,enter,calls})=>{
    await p.setViewportSize({width:320,height:660});
    await enter();
    await heat.getByRole("button",{name:"국내 지수",exact:true}).click();
    await heat.getByText(/면적: 참고 시총 비례 \(기준일 미확인\)/,{exact:false}).waitFor();
    await heat.getByText("원천 시각 미확인",{exact:true}).waitFor();
    assert.equal(await heat.getByText(/정규장 마감 검증|정규장 마감 구분/).count(),0);
    assert.match(await heat.locator(".heat-index-basis").innerText(),/비교 거래일 미확인/);
    await heat.getByText("구성·분류·시세 출처",{exact:true}).click();
    assert.match(await heat.locator(".heat-index-basis details").innerText(),/참고 시총: KIS · 기준일 미확인/);
    await heat.locator(".nested-sector[data-sector='반도체 장비']").click();
    assert.equal(await heat.locator(".nested-stock").count(),100);
    await heat.getByText(/면적: 참고 시총 비례 \(기준일 미확인\) · 색: 개별 등락률/).waitFor();
    assert.equal(calls.length,3);
  }));

test("after-close capture is visible from the existing family and personal entry after publish TTL, as nonfinal history", {timeout:60_000}, async()=>{
  for(const family of [false,true]) await setup({family,afterClose:true,unknownCap:true},async({heat,enter,calls})=>{
    await enter();
    await heat.getByRole("button",{name:"국내 지수",exact:true}).click();
    await heat.getByText("장 마감 후 조회 시세",{exact:true}).waitFor();
    await heat.getByText("최신 시세 아님 · 확정 종가 미확인",{exact:true}).waitFor();
    const basis=await heat.locator(".heat-index-basis").innerText();
    assert.match(basis,/조회 시각.*17:15:00 ~ 17:15:12 KST/s);
    assert.match(basis,/조회일 2026-12-16/);
    assert.doesNotMatch(basis,/조회 거래일/);
    assert.match(basis,/원천 시각 미확인/);
    assert.doesNotMatch(basis,/정규장 마감 검증|정규장 마감 구분/);
    assert.match(basis,/구성증권 200개.*시세 집계 200개/s);
    assert.equal(await heat.locator(".heat-nested .nested-stock").count(),200);
    assert.equal(await heat.locator(".heat-mode").count(),0);
    await heat.locator(".nested-sector[data-sector='반도체 장비']").click();
    assert.equal(await heat.locator(".nested-stock").count(),100);
    await heat.getByText("최신 시세 아님 · 확정 종가 미확인",{exact:true}).waitFor();
    await heat.getByRole("button",{name:"코스닥 150",exact:true}).click();
    assert.match(await heat.locator(".heat-index-basis").innerText(),/구성증권 150개.*시세 집계 150개/s);
    assert.equal(await heat.locator(".heat-nested .nested-stock").count(),150);
    await heat.getByText("장 마감 후 조회 시세",{exact:true}).waitFor();
    assert.equal(calls.length,3);
  });
});
