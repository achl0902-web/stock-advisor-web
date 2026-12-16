import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {launchBrowser,serveDemo} from "./helpers/browser.mjs";
import {mockProduction} from "./helpers/mock-production.mjs";
import {addIndexPreview,indexBoardFiles} from "../test/fixtures/index-preview.mjs";
import {palettes} from "../test/fixtures/palettes.mjs";
import {DUE,HEAD,OWNER_BASE,OWNER_REPO,RUN_ID,WHEN,WORKFLOW,mockOwnerCapsule} from "../test/fixtures/kr-owner-release.mjs";

const wire=JSON.parse(readFileSync(new URL("../test/fixtures/index-heat-wire.json",import.meta.url)));
const ORIGIN="https://api.github.com";
const USER={login:"achl0902-web",id:1234};
const PATH=OWNER_BASE+"/actions/workflows/kr-owner-heatmap.yml";
const API=OWNER_BASE+"/actions/runs/"+RUN_ID;
const PIN=OWNER_BASE+"/contents/config/kr_owner_heatmap.json";
const SEALED=OWNER_BASE+"/contents/index-heatmap-kr.sealed.json";
async function setup(scenario, run) {
  const srv=await serveDemo(), origin=new URL(srv.url).origin, browser=await launchBrowser();
  try {
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    if (!scenario.family) await context.addInitScript(()=> {
      localStorage.setItem("sa:settings",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",token:"SYNTHETIC_OWNER_TOKEN"}));
      // Even a stale review opt-in must not reopen the old plaintext branch on this repo.
      localStorage.setItem("sa:index-heatmap:v1",JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",enabled:true,cohort:true}));
    });
    const io=await mockProduction(context,origin,{expanded:true,f3History:true,fixedTime:WHEN, connected:false,share:scenario.family,
      repoPath:OWNER_BASE+"/", configureBoard(board){addIndexPreview(board,wire);indexBoardFiles(board);} });
    const page=await context.newPage(), errors=[], calls=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.setDefaultTimeout(8000);
    if (scenario.earlyExpiry) await page.clock.install({time:new Date(WHEN)});
    else await page.clock.setFixedTime(new Date(WHEN));
    let enrolled=null, box=null;
    const endpoints=new Set(["/user",OWNER_BASE,OWNER_BASE+"/branches/main",PIN,PATH,PATH+"/dispatches",API,API+"/attempts/1/jobs",SEALED]);
    await page.route("https://api.github.com/**",async route=>{
      const u=new URL(route.request().url()), method=route.request().method();
      if (!endpoints.has(u.pathname)) return route.fallback();
      const headers={"access-control-allow-origin":origin,
        "access-control-allow-headers":"authorization,x-github-api-version,content-type,accept",
        "access-control-allow-methods":"GET,POST,OPTIONS"};
      if (method==="OPTIONS") return route.fulfill({status:204,headers});
      calls.push([method,u.pathname+u.search]);
      assert.equal(route.request().headers().authorization,"Bearer SYNTHETIC_OWNER_TOKEN");
      assert.equal(route.request().headers()["x-github-api-version"],"2026-03-10");
      const json=(value,status=200)=>route.fulfill({status,json:value,headers});
      if (u.pathname==="/user") return json(scenario.wrongActor ? {login:"other",id:17}:USER);
      if (u.pathname===OWNER_BASE) return json({full_name:OWNER_REPO,private:!scenario.public,visibility:scenario.public?"public":"private",owner:USER});
      if (u.pathname===OWNER_BASE+"/branches/main") return json({name:"main",commit:{sha:HEAD}});
      if (u.pathname===PIN) {
        assert.equal(u.search,"?ref="+HEAD);
        return json({schema:1,enabled:!scenario.disabled,device_public_jwk:enrolled?.publicJwk??null,
          device_key_sha256:scenario.mismatch?"b".repeat(64):enrolled?.pin??null,
          approved_input_trade_date:WHEN.slice(0,10),approved_input_sha256:"a".repeat(64)});
      }
      if (u.pathname===PATH) return json({id:781,path:WORKFLOW,state:"active"});
      if (u.pathname===PATH+"/dispatches") {
        assert.equal(method,"POST");
        const data=route.request().postDataJSON();
        assert.deepEqual(Object.keys(data.inputs).sort(),["device_key_id","issued_at","public_jwk","request_id","signature"]);
        assert.equal(data.ref,"main");
        if (scenario.earlyExpiry) assert.ok(Date.parse(data.inputs.issued_at)>=Date.parse(WHEN));
        else assert.equal(data.inputs.issued_at,WHEN);
        box=await mockOwnerCapsule(data.inputs,enrolled,scenario.earlyExpiry?"2026-12-16T03:00:30.000Z":DUE);
        if(scenario.noRunId) return route.fulfill({status:204,headers});
        return json({workflow_run_id:RUN_ID,run_url:ORIGIN+API});
      }
      if (u.pathname===API) return json({id:RUN_ID,workflow_id:781,path:WORKFLOW,
        repository:{full_name:OWNER_REPO,private:true,owner:USER},event:"workflow_dispatch",run_attempt:1,
        head_branch:"main",head_sha:scenario.badHead?"b".repeat(40):HEAD,actor:USER,triggering_actor:USER,
        status:"completed",conclusion:"success",display_title:"Owner KR "+box.request_id});
      if (u.pathname===API+"/attempts/1/jobs") return json({total_count:1,jobs:[
        {name:"kr-owner-capture-and-seal",run_id:RUN_ID,head_sha:HEAD,status:"completed",conclusion:"success",
         steps:[{name:"KR-CIPHERTEXT-V1 "+box.request_id+" "+box.digest,status:"completed",conclusion:"success"}]}]});
      if (u.pathname===SEALED) {
        assert.equal(u.search,"?ref=owner-index-kr-sealed");
        assert.equal(route.request().headers().accept,"application/vnd.github.raw+json");
        return route.fulfill({status:200,headers,body:box.envelope+(scenario.tamper?" ":"")});
      }
    });
    const controller=page.locator(".heat-owner"), open=async()=>{
      await page.getByRole("tab",{name:"히트맵"}).click();
      await page.locator(".heat").waitFor();
      if (!scenario.family) await controller.locator("summary").click();
    };
    const register=async()=>{
      await controller.getByRole("button",{name:"이 기기 등록 정보"}).click();
      const text=controller.getByRole("textbox",{name:"공개 등록 정보"});
      await text.waitFor();
      const {device_public_jwk,device_key_sha256}=JSON.parse(await text.inputValue());
      assert.deepEqual(Object.keys(device_public_jwk).sort(),["crv","kty","x","y"]);
      assert.match(device_key_sha256,/^[a-f0-9]{64}$/);
      enrolled={publicJwk:device_public_jwk,pin:device_key_sha256};
    };
    await run({page,origin,io,calls,controller,open,register});
    assert.deepEqual(errors,[]);
    assert.deepEqual(io.unexpected,[]);
    assert.equal(io.seen.filter(r=>io.feedBlobs.includes(r.path.slice("git/blobs/".length))).length,0,
      "an owner enrollment must never read the old plaintext index files, US or KR");
  } finally {await browser.close();await srv.close();}
}

test("owner iPhone entry: public enrollment, sealed KR 350, original chart, market hide destroys view", {timeout:60_000}, () =>
  setup({},async({page:p,origin,calls,controller,open,register})=>{
    await p.goto(origin+"/log.html#/assets");
    await p.locator(".period-dock .slider").waitFor();
    assert.deepEqual(calls,[]);
    await p.locator('#tabbar a[data-tab="sise"]').click();
    await p.locator(".stage").waitFor();
    assert.deepEqual(calls,[]);
    await open();
    assert.deepEqual(calls,[],"merely opening heatmap cannot request or collect");
    await register();
    assert.deepEqual(calls.map(x=>x[0]),["GET","GET"]);
    await p.reload();
    await p.locator(".stage").waitFor();
    await open();
    await controller.getByRole("button",{name:"국내 시세 확인"}).click();
    const heat=p.locator(".heat");
    await heat.getByRole("button",{name:"코스피 200",exact:true}).waitFor();
    assert.match(await heat.locator(".heat-index-basis").innerText(),/구성증권 200개.*시세 집계 200개.*수신 구간.*원천 시각 미확인/s);
    assert.deepEqual(await heat.locator(".heat-counts:visible b").allTextContents(),["67","67","66"]);
    assert.equal(calls.filter(x=>x[0]==="POST").length,1);
    assert.ok(calls.findIndex(x=>x[1]===API+"/attempts/1/jobs")<calls.findIndex(x=>x[1]===SEALED+"?ref=owner-index-kr-sealed"));
    assert.equal(await heat.getByRole("button",{name:/나스닥 100|S&P 500/}).count(),0);
    await heat.getByRole("button",{name:"종목별",exact:true}).click();
    await heat.getByRole("searchbox").fill("9SYN01");
    const chart=heat.locator(".heat-index-list li button").first();
    await chart.focus(); await p.keyboard.press("Enter");
    await p.locator(".chart-host canvas").first().waitFor();
    assert.match(await p.locator(".stage .selected-quote").innerText(),/9SYN01\.KS/);
    await p.locator(".heat-return").click();
    assert.equal(await chart.evaluate(el=>el===document.activeElement),true);
    await heat.getByRole("button",{name:"코스닥 150",exact:true}).click();
    assert.match(await heat.locator(".heat-index-basis").innerText(),/구성증권 150개/);
    for(const [width,height] of [[320,568],[390,844],[430,932],[844,390]]) {
      await p.setViewportSize({width,height});
      for(const name of palettes) {
        await p.evaluate(v=>document.documentElement.dataset.palette=v,name);
        const dims=await controller.evaluate(el=>({body:document.documentElement.scrollWidth-document.documentElement.clientWidth,
          controls:[...el.querySelectorAll("button")].every(b=>!b.getClientRects().length||b.getBoundingClientRect().height>=44)}));
        assert.ok(dims.body<=1&&dims.controls,JSON.stringify({width,name,dims}));
      }
    }
    await p.setViewportSize({width:390,height:844});
    await p.locator('#tabbar a[data-tab="assets"]').click();
    await p.locator(".period-dock .slider").waitFor();
    assert.equal(await heat.locator(".heat-index-basis").count(),0);
    await p.locator('#tabbar a[data-tab="sise"]').click();
    await p.locator(".heat").waitFor();
    assert.equal(await heat.locator(".heat-index-basis").count(),0);
    assert.equal(calls.filter(x=>x[0]==="POST").length,1);
    assert.ok(Date.parse(DUE)>Date.parse(WHEN));
  }));

test("unregistered, public/other actor, and family can't dispatch; family has no owner control", {timeout:90_000}, async()=>{
  for(const scenario of [{family:true},{public:true},{wrongActor:true},{mismatch:true},{disabled:true}]) await setup(scenario,async({page:p,origin,calls,controller,open,register})=>{
    await p.goto(origin+(scenario.family?"/index.html?view=family#market":"/log.html#/market"));
    await open();
    if(scenario.family) {assert.equal(await controller.count(),0);assert.deepEqual(calls,[]);return;}
    if(scenario.mismatch || scenario.disabled) await register();
    await controller.getByRole("button",{name:scenario.mismatch||scenario.disabled?"국내 시세 확인":"이 기기 등록 정보"}).click();
    await controller.getByRole("status").filter({hasText:scenario.mismatch?"아직 운영 설정에 등록되지":scenario.disabled?"아직 켜져 있지":"본인 GitHub 연결을 확인하지 못했습니다"}).waitFor();
    assert.ok(calls.every(x=>x[0]!=="POST"));
    assert.equal(await p.locator(".heat-index-basis").count(),0);
  });
});

test("no 200 run ID, wrong immutable main, and altered ciphertext fail closed with no automatic dispatch retry", {timeout:90_000}, async()=>{
  for(const scenario of [{noRunId:true},{badHead:true},{tamper:true}]) await setup(scenario,async({page:p,origin,calls,controller,open,register})=>{
    await p.goto(origin+"/log.html#/market");
    await open();
    await register();
    await controller.getByRole("button",{name:"국내 시세 확인"}).click();
    await controller.getByRole("status").filter({hasText:/확인하지 못했습니다/}).waitFor();
    assert.equal(await p.locator(".heat-index-basis").count(),0);
    assert.equal(calls.filter(x=>x[0]==="POST").length,1);
    assert.equal(calls.some(x=>x[1].includes(SEALED)),!!scenario.tamper);
  });
});

test("the authenticated sealed expiry earlier than wire TTL removes the displayed KR and does not fetch again", {timeout:60_000}, () =>
  setup({earlyExpiry:true},async({page:p,origin,calls,controller,open,register})=>{
    await p.goto(origin+"/log.html#/market");
    await open();
    await register();
    await controller.getByRole("button",{name:"국내 시세 확인"}).click();
    const basis=p.locator(".heat-index-basis");
    await basis.waitFor();
    const original=calls.length;
    await p.clock.fastForward(30_000);
    await basis.waitFor({state:"hidden"});
    await controller.getByText(/유효 기간이 지나 기존 화면/).waitFor();
    assert.equal(calls.length,original);
  }));
