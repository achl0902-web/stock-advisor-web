import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { marketWires } from "../test/fixtures/market-heatmap.mjs";

const NOW="2026-12-17T01:00:00Z";
const SOURCE="/repos/achl0902-web/stock-advisor";
const DATA=SOURCE+"-data/contents/heatmap-kr.json";
const WORK=SOURCE+"-runner/actions/workflows/market-heatmap.yml";
const PAT="github_pat_"+"browser_fixture_".repeat(4);

async function setup(exercise, failure = false) {
  const browser=await launchBrowser(), server=await serveDemo(), origin=new URL(server.url).origin;
  try {
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const wires=marketWires();
    await mockProduction(context,origin,{expanded:true,connected:false,repoPath:SOURCE+"/",fixedTime:NOW,marketHeatmap:wires});
    await context.addInitScript(({origin}) => {
      if(location.origin===origin) localStorage.setItem("sa:settings",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",token:"BROWSER_OWNER_FIXTURE"}));
    },{origin});
    let posts=0;
    const calls=[],errors=[];
    const fresh={...wires.KR,session:"open",trade_date:"2026-12-17",collected_at:"2026-12-17T00:59:00Z"};
    await context.route("https://api.github.com/**",async route=>{
      const req=route.request(),url=new URL(req.url()),p=url.pathname,m=req.method();
      if(p.startsWith(SOURCE+"-data") || p.startsWith(SOURCE+"-runner")) {
        const headers={"access-control-allow-origin":origin,"access-control-allow-headers":"Authorization, Accept, Content-Type, X-GitHub-Api-Version","access-control-allow-methods":"GET, POST, OPTIONS"};
        if(m==="OPTIONS") return route.fulfill({status:204,headers});
        calls.push({p,m,auth:req.headers().authorization});
        if(p===DATA) return route.fulfill({status:200,json:posts && !failure ? fresh : wires.KR,headers});
        if(p===WORK) return route.fulfill({status:200,json:{path:".github/workflows/market-heatmap.yml",state:"active"},headers});
        if(p===WORK+"/dispatches") {
          assert.equal(m,"POST");
          assert.deepEqual(req.postDataJSON(),{ref:"main",inputs:{target:"kr"}});
          posts++;
          return route.fulfill({status:failure?403:204,headers});
        }
        return route.abort();
      }
      if(p===SOURCE+"/actions/workflows/board.yml/dispatches") {
        // A board failure must not affect the separate KR status.
        return route.fulfill({status:403,headers:{"access-control-allow-origin":origin}});
      }
      return route.fallback();
    });
    const page=await context.newPage();
    page.on("pageerror",err=>errors.push(err.message));
    await page.clock.setFixedTime(new Date(NOW));
    await page.goto(origin+"/log.html#/settings");
    await page.getByText("국내 히트맵 별도 연결 (개인 보기)").click();
    const input=page.getByLabel("국내 히트맵 전용 토큰");
    assert.equal(await input.getAttribute("type"),"password");
    await input.fill(PAT);
    await page.getByRole("button",{name:"읽기 권한 확인 후 저장"}).click();
    await page.getByText(/저장됨 · 실행 권한/).waitFor({timeout:10_000});
    assert.equal(await input.inputValue(),"");
    assert.equal(posts,0);
    await page.goto(origin+"/log.html#/market");
    await page.getByRole("tab",{name:"히트맵"}).click();
    await page.locator(".heat").getByText("12.16 종가 기준 · 장 마감").waitFor();
    assert.equal(posts,0);
    await page.getByRole("button",{name:"새로 불러오기"}).click();
    await exercise(page,()=>posts,calls);
    assert.deepEqual(errors,[]);
    assert.ok(calls.every(r=>r.auth==="Bearer "+PAT));
    assert.ok(!page.url().includes(PAT));
  } finally { await browser.close(); await server.close(); }
}

test("iPhone viewport: read-only setup, manual KR dispatch and separate published snapshot despite board failure",{timeout:60_000},()=>setup(async(page,posts)=>{
  await page.getByText("국내 히트맵 갱신 완료",{exact:true}).waitFor();
  await page.locator(".heat").getByText("장중 · 09:59 KST 수집").waitFor();
  assert.equal(posts(),1);
  await page.locator(".heat").getByRole("button",{name:"S&P 500",exact:true}).click();
  await page.locator(".heat").getByText("12.16 종가 기준 · 장 마감").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("sa:market-heatmap:v3:KR")),null);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("sa:market-heatmap:owner:v3:KR")).collected_at),"2026-12-17T00:59:00Z");
  await page.evaluate(() => localStorage.setItem("sa:share", JSON.stringify({token:"BROWSER_FAMILY_FIXTURE"})));
  await page.goto(new URL("/index.html?view=family#market",page.url()).href);
  await page.getByRole("tab",{name:"히트맵"}).click();
  await page.locator(".heat").getByText("12.16 종가 기준 · 장 마감").waitFor();
  assert.equal(await page.getByRole("button",{name:"새로 불러오기"}).count(),0);
  assert.equal(await page.evaluate(() => localStorage.getItem("sa:market-heatmap:owner:v3:KR")),null);
}));

test("iPhone viewport: authorization failure keeps old domestic snapshot and never dispatches twice",{timeout:60_000},()=>setup(async(page,posts)=>{
  await page.getByText(/Runner의 Actions 쓰기 권한/).waitFor();
  await page.locator(".heat").getByText("12.16 종가 기준 · 장 마감").waitFor();
  assert.equal(posts(),1);
},true));
