import test from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

const time = "# TIME 미국S&P500액티브 (426020) 구성 변경 이력\n- 데이터: 테스트\n## 리밸런싱 일지 (1회)\n### 2026-11-30 · 회전율 4% · 종목 수 2→3 · 지수 노출 1→2%\n- **신규 편입** (1): Test (ABC US) 0.00% → 2.00%\n";
const change = {key:"310210",name:"보로노이",type:"비중 축소",w0:0.81,w1:0.54,q0:3,q1:2,qty_change_pct:-33.3,
  hypothesis:"기술이전·계약 관련 재평가 가능성",confidence:"낮음",evidence:[{id:"20261127000000",date:"2026-11-27",title:"임상 공시 (가상)"}]};
const primary = {asof:"2026-11-27",first:"2026-11-25",observations:2,source_label:"공식 CU",missing_dates:["2026-11-26"],filing_status:"DART",
  events:[{date:"2026-11-27",previous:"2026-11-25",count0:2,count1:2,turnover:3,gap:true,changes:[change]}],
  holdings:[{code:"310210",name:"보로노이",weight:.54,qty:2}],monthly:[{date:"2026-11-27",count:2,top10:85}],note:"테스트"};
const fallback = {asof:null,missing_dates:["2026-11-25"],source_label:"공시 미수집",
  kis:{...primary,first:"2026-11-27",observations:1,events:[],source_label:"KIS CU 수량·현재가 기반 비중"},
  weight_archive:{first:"2026-07-07",asof:"2026-12-09",observations:103,rows:3398,note:"비중만 확인",monthly:[{date:"2026-12-09",count:1,top5:[{name:"보로노이",weight:.54}]}]},
  secondary_events:[{date:"2026-11-27",source_label:"ETF인 공개 이력",date_basis:"자료 표시 변경일",changes:[change]}]};
test("ETF route switches reports; official, KIS and secondary provenance stay distinct", {timeout:90000}, async()=>{
  const server=await serveDemo();let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin;
    for(const [width,data] of [[390,fallback],[1280,primary]]){
      const ctx=await browser.newContext({viewport:{width,height:844},reducedMotion:"reduce"});
      try{
        await mockProduction(ctx,origin,{extraRaw:{"etfwatch/reports/426020.md":time,"etfwatch/reports/0168K0.json":data}});
        const page=await ctx.newPage();
        await page.goto(origin+"/log.html#/market/etf");
        await page.getByText("TIME 미국S&P500액티브 (426020)",{exact:true}).waitFor();
        const bio=page.locator('[data-chip="0168K0"]');
        await bio.click();
        await page.getByText("TIGER 기술이전바이오액티브 (0168K0)",{exact:true}).waitFor();
        assert.equal(await bio.getAttribute("aria-pressed"),"true");
        await page.getByText("리밸런싱 일지",{exact:true}).waitFor();
        const journal = page.locator(".rebal");
        assert.equal(await journal.locator(".rebal-g .pill").first().innerText(),"보로노이 0.81→0.54%");
        assert.equal(await journal.locator(".rebal-h").getByText("ETF인 공개 이력",{exact:false}).count(),0);
        assert.equal(await journal.getByText("기술이전·계약 관련 재평가 가능성",{exact:false}).filter({visible:true}).count(),0);
        await page.getByRole("button",{name:"2026-11-27 변경 사유 및 출처"}).click();
        assert.equal(await page.locator('a[href*="rcpNo=20261127000000"]').count(),1);
        if(width===390){
          await page.getByText("ETF인 공개 이력",{exact:false}).waitFor();
          await page.getByText("자료 범위 및 사후 평가",{exact:true}).click();
          await page.getByText("비중 관측 2026-07-07",{exact:false}).waitFor();
        }else{
          await page.getByText("공시 누락 포함",{exact:false}).waitFor();
          assert.equal(await page.getByText("ETF인 공개 이력",{exact:false}).count(),0);
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
        await page.locator('[data-chip="426020"]').click();
        await page.getByText("TIME 미국S&P500액티브 (426020)",{exact:true}).waitFor();
      }finally{await ctx.close();}
    }
  }finally{await browser?.close();await server.close();}
});

test("ETF·판단 화면은 받지 못한 자료를 '없음'으로 보이지 않는다", {timeout:60000}, async()=>{
  const server=await serveDemo();let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin, ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:"reduce"});
    const files={"etfwatch/reports/426020.md":time,"etfwatch/reports/426020_performance.json":{},"etfwatch/reports/0168K0.json":fallback,"runs/20261202-1200-SYN-A/report.md":"**결론** 가상"};
    await mockProduction(ctx,origin,{fullRoutes:true,extraRaw:files});
    const page=await ctx.newPage(), sha={};
    page.on("response",async r=>{ if(/git\/trees\//.test(r.url())&&r.ok()) for(const f of (await r.json().catch(()=>({}))).tree??[]) sha[f.path]=f.sha; });
    await page.goto(origin+"/log.html#/today");
    await page.waitForFunction(()=>document.querySelector("#view .rr, #view section"));
    const down=path=>ctx.route(url=>url.pathname.endsWith("/git/blobs/"+sha[path]),route=>route.abort());
    for(const path of Object.keys(files)) { assert.ok(sha[path],path); await down(path); }
    await page.goto(origin+"/log.html#/market/etf");
    await page.getByText("감시 리포트를 받지 못했습니다",{exact:false}).waitFor();
    await page.locator('[data-chip="0168K0"]').click();
    await page.getByText("구성 변경 자료를 받지 못했습니다",{exact:false}).waitFor();
    assert.equal(await page.getByText("확인된 구성 변경 내역 없음").count(),0);
    await page.goto(origin+"/log.html#/run/20261202-1200-SYN-A");
    await page.getByText("리포트를 받지 못했습니다",{exact:false}).waitFor();
  }finally{await browser?.close();await server.close();}
});
