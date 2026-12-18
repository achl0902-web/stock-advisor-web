import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { CLOCK, DATA, RUNNER, SOURCE, TOKEN, WORK, mockSplit } from "../test/fixtures/owner-publication.mjs";

async function setup({fromAsset=false, failUS=false, family=false}) {
  const browser=await launchBrowser(), server=await serveDemo(), origin=new URL(server.url).origin;
  try {
    const provider=mockSplit();
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const mock=await mockProduction(context,origin,{expanded:true,fullRoutes:true,f3History:true,connected:false,share:family,
      repoPath:SOURCE+"/",fixedTime:"2026-12-17T00:45:00Z",marketHeatmap:provider.older});
    await context.addInitScript(({origin}) => {
      if(location.origin===origin && localStorage.getItem("sa:view")!=="family")
        localStorage.setItem("sa:settings",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",token:"BROWSER_EXISTING_FIXTURE"}));
    },{origin});
    const calls=[],errors=[];
    let published=false, heatChecks=0;
    await context.route("https://api.github.com/**",async route=>{
      const req=route.request(),url=new URL(req.url()),p=url.pathname+url.search,m=req.method();
      if(p.startsWith(DATA) || p.startsWith(RUNNER)) {
        const headers={"access-control-allow-origin":origin,"access-control-allow-headers":"Authorization, Accept, Content-Type, X-GitHub-Api-Version","access-control-allow-methods":"GET, POST, OPTIONS"};
        if(m==="OPTIONS") return route.fulfill({status:204,headers});
        calls.push({p,m,auth:req.headers().authorization});
        if(p===WORK+"/dispatches") {
          assert.equal(m,"POST");
          assert.deepEqual(req.postDataJSON(),{ref:"main",inputs:{target:"refresh"}});
          published=true;
          provider.states.KR=1;
          provider.states.board=1;
          return route.fulfill({status:200,headers,json:{workflow_run_id:4321}});
        }
        if (published && p===DATA+"/branches/market-heatmap" && ++heatChecks>1 && !failUS) provider.states.US=1;
        if (p===RUNNER+"/actions/runs/4321")
          return route.fulfill({status:200,headers,json:{id:4321,path:".github/workflows/board.yml",head_branch:"main",
            event:"workflow_dispatch",status:failUS?"completed":"in_progress",conclusion:failUS?"failure":null}});
        const value=provider.value(p);
        if(value!==undefined) return route.fulfill({status:200,json:value,headers});
        return route.fulfill({status:404,headers});
      }
      return route.fallback();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on("pageerror",err=>errors.push(err.message));
    await page.clock.setFixedTime(new Date(CLOCK));
    await page.goto(origin+(family?"/log.html?view=family#/settings":"/log.html#/settings"));
    if (!family) await page.getByText("시세·자산·히트맵 별도 연결 (개인 보기)").click();
    else {
      await page.getByText("새 갱신 연결 없음 · 기존 공유 데이터만 읽습니다.").waitFor();
      assert.equal(await page.locator("#setup-form").count(),0);
    }
    const input=page.getByLabel("시세·자산·히트맵 전용 토큰");
    assert.equal(await input.getAttribute("type"),"password");
    await input.fill(TOKEN);
    await page.getByRole("button",{name:"읽기 권한 확인 후 저장"}).click();
    await page.getByText(family?/등록됨 · 시장이나 자산/:/저장됨 · 실행 권한/).waitFor();
    assert.equal(await input.inputValue(),"");
    assert.ok(!calls.some(x=>x.m==="POST"));
    await page.goto(origin+(family?"/log.html?view=family#/assets":"/log.html#/assets"));
    const amount=page.locator(".asset-header [data-actual-total] [data-krw]");
    await amount.waitFor();
    const original=await amount.getAttribute("data-krw");
    if (fromAsset) {
      await page.getByRole("button",{name:"시세판·평가손익·국내외 히트맵 갱신"}).click();
      await page.waitForFunction(old=>document.querySelector(".asset-header [data-actual-total] [data-krw]")?.dataset.krw!==old,original);
    }
    await page.locator("#tabbar a[data-tab=sise]").click();
    await page.locator(".w-row").filter({hasText:/Synthetic A/}).click();
    await page.getByRole("tab",{name:"히트맵"}).click();
    if (!fromAsset) {
      await page.locator(".heat").getByText("12.16 정규장 자료 · 오늘 장중 자료 미수신").waitFor();
      assert.ok(!calls.some(x=>x.m==="POST"));
      await page.getByRole("button",{name:"새로 불러오기"}).click();
    }
    await page.locator(".heat").getByText("장중 · 09:59 KST 수집").waitFor();
    await page.getByText(/시세판·평가손익 갱신 완료/).waitFor();
    assert.match(await page.locator(".selected-price b").innerText(),/171/);
    assert.match(await page.locator(".fresh-times").innerText(),/자산 이력 .*완료/);
    assert.equal(await page.getByText(/이전 수집분/).count(),0);
    await page.locator(".heat").getByRole("button",{name:"S&P 500",exact:true}).click();
    if(failUS) {
      await page.getByText(/미국 히트맵: 이 항목의 새 게시 없이 수집이 끝났어요/).waitFor();
      await page.locator(".heat").getByText("12.16 종가 기준 · 장 마감").waitFor();
    } else {
      await page.getByText(/미국 히트맵 갱신 완료/).waitFor();
      await page.locator('.heat time[datetime="2026-12-16T22:30:00.000Z"]').waitFor();
      await page.locator(".heat").getByText("12.16 종가 기준 · 장 마감").waitFor();
    }
    await page.locator("#tabbar a[data-tab=assets]").click();
    await amount.waitFor();
    assert.notEqual(await amount.getAttribute("data-krw"),original);
    assert.equal(calls.filter(r=>r.m==="POST").length,1);
    assert.ok(!mock.seen.some(r=>r.method==="POST"));
    assert.ok(calls.every(r=>r.auth==="Bearer "+TOKEN));
    assert.ok(!page.url().includes(TOKEN));

    if (family) {
      assert.equal(await amount.getAttribute("data-krw"),"171");
      assert.equal(await page.getByRole("link",{name:"기록",exact:true}).count(),0);
      const scope=await page.evaluate(async()=> {
        const {state}=await import("/assets/store.js");
        return [Object.keys(state.model.accounts),Object.keys(state.model.worth.v),Object.keys(state.model.planLines)];
      });
      assert.deepEqual(scope,[["main"],["main"],[]]);
      assert.deepEqual(errors,[]);
      return;
    }
    await page.evaluate(() => localStorage.setItem("sa:share",JSON.stringify({token:"BROWSER_FAMILY_FIXTURE"})));
    await page.goto(origin+"/index.html?view=family#market");
    await page.getByRole("tab",{name:"히트맵"}).click();
    await page.locator(".heat").getByText("장중 · 09:59 KST 수집").waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem("sa:settings")),null);
    assert.ok(await page.evaluate(()=>!!localStorage.getItem("sa:owner-publication-token")));
    assert.ok(await page.evaluate(()=>!!localStorage.getItem("sa:market-heatmap:family:v3:KR")));
    assert.equal(await page.evaluate(()=>localStorage.getItem("sa:market-heatmap:owner:v3:KR")),null);
    assert.equal(await page.evaluate(()=>localStorage.getItem("sa:market-heatmap:owner:v3:US")),null);
    assert.equal(await page.getByRole("button",{name:"새로 불러오기"}).count(),1);
    assert.equal(calls.filter(r=>r.m==="POST").length,1);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();await server.close();}
}
test("mobile market button shows the independently confirmed board, valuation, KR and US with one POST",{timeout:45_000},()=>setup({}));
test("mobile asset button performs the same refresh; missing US update does not hide successful assets or KR",{timeout:45_000},()=>setup({fromAsset:true,failUS:true}));

test("family phone can register the same publication PAT and dispatch once without showing private financial scope",{timeout:45_000},()=>setup({family:true}));
