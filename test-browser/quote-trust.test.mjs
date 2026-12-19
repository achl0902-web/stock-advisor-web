import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

test("390px 시장: 목록·가격선·상세·관심가 간격에 같은 시세 근거를 적용한다", {timeout:90_000}, async () => {
  const server=await serveDemo(), browser=await launchBrowser(), origin=new URL(server.url).origin;
  const fixedTime="2026-12-16T21:09:00Z";
  const cases=[
    {name:"valid",pct:"+2.00%",gap:true},
    {name:"percent mismatch",extended:{vs_close_pct:5},gap:true},
    {name:"partial regular bar",watch:{in_progress:true},gap:true},
    {name:"future price date and extended observation",watch:{date:"2026-12-17"},
      extended:{asof:"2026-12-16T21:15:00Z",vs_close_pct:5},noLayer:true,note:"가격일 확인 필요",noBase:true},
    {name:"20-minute boundary",extended:{asof:"2026-12-16T20:49:00Z"},noLayer:true,gap:true},
    {name:"expired baseline",expiry:"2026-12-16T21:09:00Z",note:"이전 관측 가격"},
  ];
  try {
    for(const scenario of cases){
      const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
      try {
        const io=await mockProduction(context,origin,{expanded:true,fullRoutes:true,f3Orders:true,f3History:true,
          connected:true,fixedTime,configureBoard(board){
            const snap=board["market--snapshot.json"], a=snap.watch[0];
            Object.assign(a,{market:"US",date:"2026-12-16",last:100,chg_pct:1,
              source:"합성 정규장",quote_asof:"2026-12-16T21:00:00Z",
              extended:{last:102,session:"post",close_date:"2026-12-16",asof:"2026-12-16T21:05:00Z",
                source:"합성 연장장",vs_close_pct:2,...scenario.extended},
              lines:[{price:105,label:"합성 관심가",op:">="}],...scenario.watch});
            if(scenario.expiry){
              snap.required_quotes={...snap.required_quotes,[a.yf]:"2026-12-16"};
              snap.quote_valid_until={...snap.quote_valid_until,[a.yf]:scenario.expiry};
            }
          }});
        const page=await context.newPage(), errors=[];
        page.on("pageerror",e=>errors.push(e.message));
        page.setDefaultTimeout(10_000);
        await page.clock.setFixedTime(new Date(fixedTime));
        await page.goto(origin+"/log.html#/market");
        const row=page.locator(".w-row").filter({hasText:"Synthetic A"});
        const checkCompact=async view=>{
          const text=await view.innerText();
          assert.match(text,scenario.noBase?/가격 미확인/:/100\.00/,scenario.name);
          if(scenario.note) assert.ok(text.includes(scenario.note),scenario.name);
          const ext=view.locator(".extended-note");
          assert.equal(await ext.count(),scenario.noLayer?0:1,scenario.name);
          if(scenario.noLayer) return;
          const observation=await ext.innerText(), title=await ext.getAttribute("title");
          assert.match(observation,/장후.*102\.00/,scenario.name);
          if(scenario.pct) {
            assert.ok(observation.includes(scenario.pct),scenario.name);
            assert.match(title,/정규장 종가 대비/,scenario.name);
          } else {
            assert.doesNotMatch(observation,/%/,scenario.name);
            assert.match(title,/기준 시세와 비교하지 않음/,scenario.name);
          }
        };
        await checkCompact(row);
        await row.tap();
        const selected=page.locator(".selected-price");
        assert.match(await selected.innerText(),scenario.noBase?/가격 미확인/:/100\.00/,scenario.name);
        if(scenario.note) assert.match(await selected.innerText(),new RegExp(scenario.note),scenario.name);
        const selectedExtended=page.locator(".selected-extended");
        assert.equal(await selectedExtended.count(),scenario.noLayer?0:1,scenario.name);
        if(!scenario.noLayer){
          await selectedExtended.locator("summary").tap();
          const observation=await selectedExtended.innerText();
          if(scenario.pct) assert.ok(observation.includes(scenario.pct),scenario.name);
          else assert.match(observation,/기준 시세와 비교하지 않음/,scenario.name);
        }
        await page.getByRole("tab",{name:"가격선",exact:true}).tap();
        await checkCompact(page.locator(".ladder-price"));
        assert.equal(await page.locator(".price-gap").count(),scenario.gap?1:0,scenario.name);
        assert.equal(await page.locator(".rung-now").count(),scenario.gap?1:0,scenario.name);
        if(scenario.gap) assert.match(await page.locator(".price-gap").innerText(),/합성 관심가 \+5\.00%/,scenario.name);
        assert.deepEqual(errors,[]);
        assert.deepEqual(io.unexpected,[]);
      } finally {await context.close();}
    }
  } finally {await browser.close();await server.close();}
});
