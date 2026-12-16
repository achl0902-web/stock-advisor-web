import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {addIndexPreview,indexBoardFiles} from "../test/fixtures/index-preview.mjs";
import {palettes} from "../test/fixtures/palettes.mjs";
import {REGION,MOCK_HEAD,WHEN,krMarketFixture,markUndatedReferenceCapitalization,markAfterRegularClose,AFTER_VIEW_TIME} from "../test/fixtures/kr-market-feed.mjs";

import {usMarketFixture,US_WHEN} from "../test/fixtures/us-market-feed.mjs";
const review=JSON.parse(readFileSync(new URL("../test/fixtures/index-heat-wire.json",import.meta.url)));
const BRANCH=REGION+"/branches/market-index-kr", CONTENT=REGION+"/contents/index-heatmap-kr.json";
const US_BRANCH=REGION+"/branches/market-index-us", US_CONTENT=REGION+"/contents/index-heatmap-us.json";
const ORIGIN="https://api.github.com";
async function setup(options, run) {
  const srv=await serveDemo(), origin=new URL(srv.url).origin, browser=await launchBrowser();
  try {
    const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    if (!options.family) await c.addInitScript(()=>{
      localStorage.setItem("sa:settings",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",token:"PRIVATE_CANARY_TOKEN"}));
      localStorage.setItem("sa:index-heatmap:v1",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",enabled:true,cohort:true}));
    });
    const io=await mockProduction(c,origin,{expanded:true,f3History:true,fixedTime:options.us?US_WHEN:WHEN,connected:false,share:options.family,repoPath:REGION+"/",
      configureBoard(board){
        const snap=addIndexPreview(board,review); indexBoardFiles(board);
        if (!options.linkFallback) return;
        const initial=snap.heat_kr[0], bars=board["heatbars--"+initial.doc+".json"].items[initial.sym];
        for (const [sym,doc,published] of [
          ["700001.KS","existing-ks",true],
          ["700001.KQ","existing-kq",true],
          ["700002.KS","conflicting-ref",true],
          ["700003.KS","missing-on-tree",false],
          ["700004.KQ","other-venue",true],
        ]) {
          snap.heat_kr.push({...initial,sym,doc});
          if(published) board["heatbars--"+doc+".json"]={items:{[sym]:structuredClone(bars)}};
        }
      } });
    const p=await c.newPage(), errors=[], calls=[];
    p.on("pageerror",error=>errors.push(error.message));
    p.setDefaultTimeout(8000);
    if (options.expire) await p.clock.install({time:new Date(WHEN)});
    else await p.clock.setFixedTime(new Date(options.us ? US_WHEN : options.afterClose ? AFTER_VIEW_TIME : WHEN));
    await p.route("https://api.github.com/**",async route=>{
      const u=new URL(route.request().url());
      if (![REGION,BRANCH,CONTENT,US_BRANCH,US_CONTENT].includes(u.pathname)) return route.fallback();
      const headers={"access-control-allow-origin":origin,"access-control-allow-headers":"authorization,accept","access-control-allow-methods":"GET,OPTIONS"};
      if(route.request().method()==="OPTIONS") return route.fulfill({status:204,headers});
      assert.equal(u.origin,ORIGIN);
      assert.equal(route.request().method(),"GET");
      assert.equal(route.request().headers().authorization,options.family?"Bearer SHARE_CANARY_TOKEN":"Bearer PRIVATE_CANARY_TOKEN");
      calls.push(u.pathname+u.search);
      const json=(value,status=200)=>route.fulfill({status,json:value,headers});
      if(u.pathname===REGION) return json({private:!options.public,visibility:options.public?"public":"private",full_name:REGION.slice(7)});
      if(u.pathname===US_BRANCH) return options.us ? json({name:"market-index-us",commit:{sha:MOCK_HEAD}}) : json({message:"Not found"},404);
      if(u.pathname===US_CONTENT) { assert.equal(u.search,"?ref="+MOCK_HEAD); return json(usMarketFixture()); }
      if(u.pathname===BRANCH) return options.noBranch ? json({message:"Not found"},404) : json({name:"market-index-kr",commit:{sha:MOCK_HEAD}});
      assert.equal(u.search,"?ref="+MOCK_HEAD);
      assert.equal(route.request().headers().accept,"application/vnd.github.raw+json");
      if (options.failFirst && calls.filter(call=>call.startsWith(CONTENT)).length===1) return json({message:"Unavailable"},503);
      const w=options.unknownCap?markUndatedReferenceCapitalization(krMarketFixture()):krMarketFixture();
      if(options.afterClose) markAfterRegularClose(w);
      if(options.linkFallback) {
        for(const index of Object.values(w.indexes)) for(const row of index.rows) delete row.chart_ref;
        w.indexes.kospi200.rows[2].chart_ref="700002.KQ";
      }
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
      await heat.getByRole("heading",{name:"시장 히트맵",exact:true}).waitFor();
    };
    await run({p,origin,heat,enter,calls});
    assert.deepEqual(errors,[]);
    assert.deepEqual(io.unexpected,[]);
    assert.ok(io.seen.every(r=>["GET","OPTIONS"].includes(r.method)));
    assert.equal(io.seen.filter(r=>io.feedBlobs.includes(r.path.slice("git/blobs/".length))).length,0);
  } finally {await browser.close();await srv.close();}
}

const select = (heat, label) => heat.getByRole("button",{name:label,exact:true});
const status = (heat, phase) => heat.locator(`.heat-index-canvas[data-state="${phase}"]`).waitFor();
const whole = heat => heat.locator(".heat-breadth:not(.heat-scope-breadth) b").allTextContents();
async function info(heat) {
  const b=select(heat,"히트맵 정보");
  if (await b.getAttribute("aria-expanded")==="false") await b.click();
  return heat.locator(".heat-index-basis").innerText();
}
async function fixedPicker(heat) {
  assert.deepEqual(await heat.getByRole("group",{name:"지수 선택"}).locator("button").allTextContents(),
    ["코스피 200","코스닥 150","S&P 500","나스닥 100"]);
  assert.equal(await heat.getByRole("button",{name:/주요 종목|종목별|섹터별|^국내 지수$/}).count(),0);
}

test("개인·가족 동일 시장 경로: 국내 둘, 네 탭, 일곱 테마, 차트 복귀, 미국 소유자 전용 조회", {timeout:90_000}, async()=>{
  for(const family of [false,true]) await setup({family},async({p,heat,enter,calls})=>{
    await enter(); await status(heat,"ready");
    await fixedPicker(heat);
    assert.equal(await select(heat,"코스피 200").getAttribute("aria-pressed"),"true");
    assert.match(await info(heat),/구성증권 200개.*시세 집계 200개/s);
    assert.match(await info(heat),/수신 구간.*원천 시각 미확인/s);
    await select(heat,"히트맵 정보").click();
    assert.deepEqual(await whole(heat),["67","67","66"]);
    assert.deepEqual(calls,[REGION,BRANCH,CONTENT+"?ref="+MOCK_HEAD]);
    assert.equal(await heat.locator(".heat-nested .nested-stock").count(),200);
    assert.equal(await heat.locator(".heat-nested").getAttribute("data-area"),"cap");

    await heat.getByRole("searchbox").fill("9SYN01");
    const chart=heat.locator(".heat-index-list li button").first();
    await chart.focus(); await p.keyboard.press("Enter");
    await p.locator(".chart-host canvas").first().waitFor();
    assert.match(await p.locator(".stage .selected-quote").innerText(),/9SYN01\.KS/);
    await p.locator(".heat-return").click();
    assert.equal(await chart.evaluate(el=>el===document.activeElement),true);
    await select(heat,"코스닥 150").click();
    assert.match(await heat.locator(".market-heat-summary").innerText(),/수집 150\/150종목/);
    assert.equal(await heat.locator(".heat-nested .nested-stock").count(),150);

    for(const [width,height] of [[320,568],[390,844],[430,932],[844,390]]) {
      await p.setViewportSize({width,height});
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      for(const palette of palettes) {
        await p.evaluate(theme=>document.documentElement.dataset.palette=theme,palette);
        const box=await heat.evaluate(root=>({outer:document.documentElement.scrollWidth-document.documentElement.clientWidth,
          sizes:[...root.querySelectorAll("[data-benchmark],.market-heat-info")].map(b=>[b.scrollWidth-b.clientWidth,b.getBoundingClientRect().width,b.getBoundingClientRect().height]),
          overflow:[...root.querySelectorAll("*")].filter(el=>el.getBoundingClientRect().right>innerWidth+1)
            .slice(0,6).map(el=>[el.tagName,el.getAttribute("class"),Math.round(el.getBoundingClientRect().right)])}));
        assert.ok(box.outer<=1&&box.sizes.length===5&&box.sizes.every(([w,target,h])=>w<=1&&target>=44&&h>=44),JSON.stringify({family,palette,width,box}));
      }
    }
    await p.setViewportSize({width:390,height:844});
    for (const label of ["S&P 500","나스닥 100"]) {
      await select(heat,label).click(); await status(heat,family?"pending_verification":"unavailable");
      await fixedPicker(heat);
      assert.deepEqual(await whole(heat),["—","—","—"]);
      assert.equal(await heat.locator(".nested-stock").count(),0);
    }
    assert.deepEqual(calls,family?[REGION,BRANCH,CONTENT+"?ref="+MOCK_HEAD]:[REGION,BRANCH,CONTENT+"?ref="+MOCK_HEAD,REGION,US_BRANCH]);
  });
});

test("공개·누락·잘못된 시장 자료는 같은 제목과 네 탭을 유지하며 시세 표시를 보류한다",{timeout:90_000},async()=>{
  for(const options of [{public:true},{noBranch:true},{mixed:true},{privateField:true,family:true}]) await setup(options,async({heat,enter,calls})=>{
    await enter(); await status(heat,"unavailable");
    await fixedPicker(heat);
    assert.equal(await heat.locator(".market-heat-summary time, .nested-stock").count(),0);
    assert.deepEqual(await whole(heat),["—","—","—"]);
    assert.equal(calls.length,options.public?1:options.noBranch?2:3);
  });
});

test("일시 실패 후 같은 지수 버튼으로 복구, 레이아웃과 초점 유지",{timeout:45_000},()=>{
  return setup({failFirst:true},async({p,heat,enter,calls})=>{
    await enter(); await status(heat,"unavailable");
    // Persistent outer nodes, not two shells with identical CSS.
    await heat.evaluate(el=>{ window.markedMarketShell=el; });
    const selector=select(heat,"코스피 200");
    await selector.focus(); await p.keyboard.press("Enter");
    await status(heat,"ready");
    assert.equal(await heat.evaluate(el=>window.markedMarketShell===el),true);
    assert.equal(await selector.evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(await whole(heat),["67","67","66"]);
    assert.equal(calls.length,6);
  });
});

test("만료는 이전 수치를 숨기고, 숨은 자산에서는 조회하지 않는다",{timeout:75_000},async()=>{
  await setup({expire:true},async({p,heat,enter,calls})=>{
    await enter(); await status(heat,"ready");
    await p.clock.fastForward(61_000);
    await status(heat,"expired"); await fixedPicker(heat);
    assert.deepEqual(await whole(heat),["—","—","—"]);
    assert.equal(await heat.locator(".nested-stock").count(),0);
    assert.equal(calls.length,3);
  });
  await setup({},async({p,heat,enter,calls})=>{
    await enter(); await status(heat,"ready");
    await p.locator('#tabbar a[data-tab="assets"]').click();
    await p.locator(".period-dock .slider").waitFor();
    assert.equal(calls.length,3);
    assert.equal(await heat.isVisible(),false);
    await p.locator('#tabbar a[data-tab="sise"]').click();
    // The existing shell may reopen the selected panel, or show the
    // Watch view first; read only once the heatmap is visible.
    if (!await heat.isVisible()) await p.getByRole("tab",{name:"히트맵"}).click();
    await status(heat,"ready");
    assert.equal(calls.length,6);
  });
});

test("기준일 미확인 참고 시총, 원천 시각 미확인, 분류 근거는 정보에서 확인",{timeout:60_000},()=>
  setup({family:true,unknownCap:true},async({p,heat,enter,calls})=>{
    await p.setViewportSize({width:320,height:660});
    await enter(); await status(heat,"ready");
    const basis=await info(heat);
    assert.match(basis,/면적: 참고 시총 비례 \(기준일 미확인\)/);
    assert.match(basis,/참고 시총: KIS · 기준일 미확인/);
    assert.match(basis,/원천 시각 미확인.*비교 거래일 미확인/s);
    assert.doesNotMatch(basis,/정규장 마감 검증|정규장 마감 구분/);
    await select(heat,"히트맵 정보").click();
    await heat.locator(".nested-sector[data-sector='반도체 장비']").click();
    assert.equal(await heat.locator(".nested-stock").count(),100);
    assert.match(await info(heat),/면적: 참고 시총 비례 \(기준일 미확인\) · 색: 개별 등락률/);
    assert.equal(calls.length,3);
  }));

test("장 마감 후 조회를 소유자·가족에서 동일하게 표시하되 확정 종가로 승격하지 않는다",{timeout:60_000},async()=>{
  for(const family of [false,true]) await setup({family,afterClose:true,unknownCap:true},async({heat,enter,calls})=>{
    await enter(); await status(heat,"ready");
    assert.match(await heat.locator(".heat-caption").innerText(),/장 마감 후 조회 시세.*최신 시세 아님 · 확정 종가 미확인/);
    assert.match(await heat.locator(".market-heat-summary").innerText(),/조회 12.16 17:15:12 KST.*수집 200\/200종목/s);
    const basis=await info(heat);
    assert.match(basis,/17:15:00 ~ 17:15:12 KST/);
    assert.match(basis,/구성증권 200개.*시세 집계 200개/s);
    assert.match(basis,/원천 시각 미확인/);
    assert.doesNotMatch(basis,/정규장 마감 검증|정규장 마감 구분/);
    assert.equal(await heat.locator(".nested-stock").count(),200);
    await heat.locator(".nested-sector[data-sector='반도체 장비']").click();
    assert.equal(await heat.locator(".nested-stock").count(),100);
    await select(heat,"코스닥 150").click();
    assert.match(await heat.locator(".market-heat-summary").innerText(),/수집 150\/150종목/);
    assert.equal(await heat.locator(".nested-stock").count(),150);
    assert.match(await heat.locator(".heat-caption").innerText(),/장 마감 후 조회 시세/);
    assert.equal(calls.length,3);
  });
});


test("운영 국내 원본에 참조가 없어도 기존 허용 차트 문서만 정확한 시장·종목으로 연결한다",{timeout:90_000},async()=>{
  for(const family of [false,true]) await setup({family,linkFallback:true},async({p,heat,enter,calls})=>{
    await enter(); await status(heat,"ready");
    const search=heat.getByRole("searchbox");
    const match=()=>heat.locator(".heat-index-list li button").first();
    for(const code of ["700002","700003","700004"]) {
      await search.fill(code);
      assert.equal(await match().isDisabled(),true);
      assert.match(await match().innerText(),/차트 미확인/);
    }
    for(const [label,sym] of [["코스피 200","700001.KS"],["코스닥 150","700001.KQ"]]){
      await select(heat,label).click();
      await heat.getByRole("searchbox").fill("700001");
      const button=match();
      assert.equal(await button.getAttribute("data-chart"),sym);
      await button.focus(); await p.keyboard.press("Enter");
      await p.locator(".chart-host canvas").first().waitFor();
      assert.ok((await p.locator(".stage .selected-quote").innerText()).includes(sym));
      await p.locator(".heat-return").click();
      await p.waitForFunction(el=>el===document.activeElement,await button.elementHandle());
    }
    assert.equal(calls.length,3,"existing market-only brief, no repeat fixture read for chart navigation");
  });
});

test("미국 실제 운영 reader가 독립 US wire를 두 탭에 표시하고 가족 보기에서는 조회하지 않음",{timeout:60_000},async()=>{
  for(const family of [false,true]) await setup({family,us:true},async({heat,enter,calls})=>{
    await enter(); await status(heat,"unavailable");
    await select(heat,"S&P 500").click();
    await status(heat,family?"pending_verification":"ready");
    if(!family){
      assert.match(await heat.locator(".market-heat-summary").innerText(),/수집 503\/503종목/);
      assert.equal(await heat.locator(".nested-stock").count(),503);
      await select(heat,"나스닥 100").click(); await status(heat,"ready");
      assert.match(await heat.locator(".market-heat-summary").innerText(),/수집 101\/101종목/);
      assert.equal(await heat.locator(".nested-stock").count(),101);
      assert.ok(calls.includes(US_CONTENT+"?ref="+MOCK_HEAD));
    } else assert.ok(!calls.some(x=>x.includes("market-index-us")||x.includes("index-heatmap-us")));
  });
});
