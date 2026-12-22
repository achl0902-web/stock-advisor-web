import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

test("모바일: 겹친 선만 터치·키보드로 펼치고 정규장 기준과 장후 관측 분리", {timeout:90_000}, async () => {
  const server=await serveDemo(), browser=await launchBrowser(), origin=new URL(server.url).origin;
  const fixedTime="2026-12-16T21:09:00Z";
  try {
    for(const width of [320,390]){
      const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,
        reducedMotion:width===320?"reduce":"no-preference"});
      const io=await mockProduction(context,origin,{expanded:true,fullRoutes:true,f3Orders:true,f3History:true,
        connected:true,fixedTime,configureBoard(board){
          const a=board["market--snapshot.json"].watch[0];
          Object.assign(a,{market:"US",date:"2026-12-16",last:100,source:"합성 정규장",quote_asof:"2026-12-16T21:00:00Z",
            extended:{last:102,session:"post",close_date:"2026-12-16",asof:"2026-12-16T21:05:00Z",
              source:"합성 연장장",vs_close_pct:2},
            lines:[{price:100,label:"같은 눈금 A",op:">="},{price:100,label:"같은 눈금 B",op:"<="},
              {price:100,label:"같은 눈금 B",op:"<="}]});
        }});
      const page=await context.newPage(), errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      page.setDefaultTimeout(10_000);
      await page.clock.setFixedTime(new Date(fixedTime));
      await page.goto(origin+"/log.html#/market");
      await page.locator(".w-row").filter({hasText:"Synthetic A"}).click();
      const price=page.locator(".selected-price"), before=await price.innerText();
      assert.match(before,/정규장 종가.*100.*합성 정규장/s);
      const extent=page.locator(".selected-extended"), summary=extent.locator("summary");
      assert.match(await summary.innerText(),/장후 관측.*102/s);
      assert.ok((await summary.boundingBox()).height>=44);
      await summary.focus();
      await page.keyboard.press("Enter");
      await extent.locator(".selected-extended-detail").waitFor();
      assert.match(await extent.innerText(),/06:05 KST.*합성 연장장.*2026-12-16 정규장 종가 대비 \+2.00%/s);
      assert.equal(await price.innerText(),before);
      await summary.tap();
      await page.locator(".selected-extended:not([open])").waitFor(); // 접히는 움직임이 끝난 뒤 닫힌다
      await page.getByRole("tab",{name:"가격선",exact:true}).click();
      await page.locator(".rung-hi").waitFor();
      const geometry=()=>page.locator(".rail").evaluate(rail=>[...rail.querySelectorAll(".rung")].map(e=>parseFloat(e.style.top)));
      const ticks=await geometry();
      const button=page.getByRole("button",{name:/가까운 선 [0-9]+개 펼치기.*100/}).first();
      assert.ok((await button.boundingBox()).height>=44);
      assert.equal(await button.getAttribute("aria-expanded"),"false");
      assert.match(await page.locator(".rung-caption").filter({hasText:"같은 눈금 A"}).innerText(),/같은 눈금 A.*100/s);
      assert.equal(await page.locator(".rung-caption").filter({hasText:"같은 눈금 B"}).count(),0);
      await button.focus();
      await page.keyboard.press("Enter");
      const open=page.getByRole("button",{name:/가까운 선 접기.*100/});
      assert.equal(await open.getAttribute("aria-expanded"),"true");
      assert.deepEqual(await geometry(),ticks);
      const rows=await page.locator(".rail").evaluate(rail=>[...rail.querySelectorAll(".rung")].filter(e=>/같은 눈금 [AB]|정규장 종가/.test(e.textContent)).map(e=>({
        y:parseFloat(e.style.top), offset:parseFloat(e.style.getPropertyValue("--rung-offset")),
        motion:getComputedStyle(e.querySelector(".rung-caption")).animationName
      })));
      assert.equal(rows.length,3);
      assert.equal(new Set(rows.map(x=>x.y)).size,1);
      assert.ok(rows.every((x,i)=>!i||x.offset-rows[i-1].offset>=25.9));
      if(width===320) assert.ok(rows.every(x=>x.motion==="none"));
      await open.tap();
      assert.equal(await button.getAttribute("aria-expanded"),"false");
      assert.deepEqual(await geometry(),ticks);
      assert.deepEqual(errors,[]);
      assert.deepEqual(io.unexpected,[]);
      await context.close();
    }
  } finally {await browser.close();await server.close();}
});
