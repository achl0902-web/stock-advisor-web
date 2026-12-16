// No actual tokens, endpoints or user data. Exercise production HTML + bundle.
import test from "node:test";
import assert from "node:assert/strict";
import {serveDemo,launchBrowser} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {setup,now,iso,response,symbols,beforeTotal,afterTotal,published} from "../test/fixtures/quote-review.mjs";

const tab=(p,k)=>p.locator('#tabbar a[data-tab="'+k+'"]').click();
const refresh=p=>p.getByRole("button",{name:"새로 불러오기",exact:true});
const ready=p=>p.locator("#root button.btn:enabled").waitFor();
const amount=p=>p.locator(".asset-header [data-actual-total]").evaluate(el=>el.querySelector("[data-krw]")?.dataset.krw || null);
async function review(options,run) {
  const browser=await launchBrowser(), server=await serveDemo();
  const origin=new URL(server.url).origin;
  try {
    const c=await browser.newContext({viewport:{width:options.width||390,height:740},isMobile:true,hasTouch:true,locale:"ko-KR",timezoneId:"Asia/Seoul"});
    let board;
    const seen=[],errors=[];
    const mock=await mockProduction(c,origin,{
      expanded:true,fullRoutes:true,f3Orders:true,f3Records:true,
      prepare(fixture){setup(fixture);board=fixture.board;options.prepare?.(fixture);},
      onPublish(snap){
        published(snap);
        snap.history_source_asof=snap.asof;
        snap.history_asof=iso(now+8000);
        board["networth--history.json"].v.main[1]=171;
        options.onPublish?.(snap);
      }
    });
    const p=await c.newPage();
    p.on("pageerror",e=>errors.push(String(e)));
    await p.clock.setFixedTime(new Date(now));
    if(options.enabled!==false)await p.route(origin+"/log.html*",async route=>{
      const result=await route.fetch();
      const body=(await result.text()).replace("<head>",'<head><meta name="sa-quote-review" content="synthetic/synthetic">');
      await route.fulfill({response:result,body});
    });
    await p.route(origin+"/api/quotes/v1",async route=>{
      const r=route.request(), payload=r.postDataJSON();
      seen.push({method:r.method(),headers:await r.allHeaders(),payload});
      const json=response(payload.request_id);
      if(options.reply)await options.reply(json,seen.length);
      await route.fulfill({status:200,headers:{"cache-control":"private, no-store"},json}).catch(()=>{});
    });
    await p.goto(origin+"/log.html"+(options.family ? "?view=family":"")+"#/assets");
    if(!options.family){
      await p.locator(".asset-header .total").first().waitFor();
      await p.evaluate(()=>localStorage.setItem("board:last","000001.KS"));
      await p.evaluate(async()=>{window.reviewStore=(await import("/assets/store.js")).state;});
      await p.waitForFunction(()=>window.reviewStore.model.runs.length===20);
      await tab(p,"sise"); await ready(p);
      assert.equal(seen.length,0,"automatic load never sends quote POST");
    }
    await run(p,seen,mock);
    assert.deepEqual(errors,[]);
    assert.deepEqual(mock.unexpected,[]);
    for(const {method,headers,payload} of seen) {
      assert.equal(method,"POST");
      assert.ok(!headers.authorization && !headers.cookie && !headers.referer);
      assert.deepEqual(Object.keys(payload).sort(),["request_id","symbols"]);
      assert.match(payload.request_id,/^[a-f0-9]{32}$/);
      assert.deepEqual(payload.symbols,symbols);
    }
  } finally {await browser.close();await server.close();}
}

test("시세·환율→동일 문서 자산/손익·주문·이력, 느린 응답·연타·가격일과 관측시각", {timeout:60000}, async()=>{
  await review({width:320, onPublish:s=>{s.watch[0].last=160;s.macro[0].last=1317;}},async(p,seen,mock)=>{
    await refresh(p).evaluate(button=>{button.click();button.click();});
    await p.waitForFunction(()=>window.reviewStore.model?.quoteReview);
    await ready(p);
    assert.equal(seen.length,1);
    assert.match(await p.locator(".fresh-times").innerText(),/시세·환율.*수신/);
    assert.match(await p.locator(".selected-identity").innerText(),/장중.*KST/);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await tab(p,"assets");assert.equal(await amount(p),String(afterTotal));
    await tab(p,"today");
    assert.match(await p.locator(".today-daily").innerText(),/\+3,008원 \+15\.33%/);
    await p.waitForFunction(()=>window.reviewStore.model?.worth?.v?.main.at(-1)===171);
    assert.equal(mock.seen.filter(r=>r.method==="POST").length,1);
    assert.deepEqual(await p.evaluate(()=>{
      const m=window.reviewStore.model;
      return [m.fx,m.quotes["SYN-A"].price,m.openOrders.length,m.runs.length,m.worth.v.main.at(-1)];
    }),[1321,171,4,20,171]);
    await p.clock.setFixedTime(new Date(now+61000));
    await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await p.waitForFunction(()=>window.reviewStore.model.dailyOnly);
    assert.match(await p.locator(".today-fresh").innerText(),/장중 시각 미확인/);
    assert.equal(await p.evaluate(()=>window.reviewStore.model.quoteReview),null);
  });
});

test("빠른 응답 품질 실패 → 이전 가격 유지, 전체 수집 한 번만 실행", {timeout:60000}, async()=>{
  await review({reply:d=>{d.quality="degraded";delete d.quotes["KRW=X"];}},async(p,seen,mock)=>{
    await refresh(p).click();
    await p.locator("#root .alert",{hasText:"빠른 시세 미확인"}).waitFor();
    await tab(p,"assets");
    assert.equal(await amount(p),String(beforeTotal));
    await p.waitForFunction(()=>window.reviewStore.model.fx===1321);
    assert.equal(await amount(p),String(afterTotal));
    assert.equal(await p.evaluate(()=>window.reviewStore.model.quoteReview),null);
    assert.equal(seen.length,1);
    assert.equal(mock.seen.filter(r=>r.method==="POST").length,1);
  });
});

test("기본 비활성·가족 잠금·보유 종목 누락: 빠른 시세 요청 없음", {timeout:90000},async()=>{
  for(const options of [{enabled:false},{family:true},{prepare:f=>{
    f.raw["config/accounts.json"].main.holdings.push({symbol:"ABSENT",qty:1,currency:"USD"});
  }}])await review(options,async(p,seen,mock)=>{
    if(options.family) {
      await p.locator("#share-form").waitFor();
      assert.equal(mock.seen.length,0);
    } else {
      await refresh(p).click();
      await p.waitForFunction(()=>window.reviewStore.model.fx===1321);
      assert.equal(mock.seen.filter(r=>r.method==="POST").length,1);
    }
    assert.equal(seen.length,0);
  });
});

test("시세 응답 중 개인 연결이 바뀌면 응답을 버린다", {timeout:60000},async()=>{
  let unblock, started;
  const requested=new Promise(r=>{started=r;});
  const pending=new Promise(r=>{unblock=r;});
  await review({reply:()=>{started();return pending;}},async(p,seen)=>{
    await Promise.all([requested,refresh(p).click()]);
    assert.equal(seen.length,1);
    const reply=p.waitForResponse(r=>r.url().includes("/api/quotes/v1"));
    await p.evaluate(()=>localStorage.removeItem("sa:settings"));
    unblock(); await reply;
    await p.waitForFunction(()=>!document.querySelector(".fresh-times")?.textContent.includes("시세·환율 확인 중"));
    assert.equal(await p.evaluate(()=>window.reviewStore.model.fx),1300);
    assert.equal(await p.evaluate(()=>window.reviewStore.model.quoteReview),null);
  });
});
