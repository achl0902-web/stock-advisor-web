import assert from "node:assert/strict";
import test from "node:test";
import { TOUCH_MIN, launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

const up = "합성 관심선 A · 정책 변경 없이 남겨 둔 매우 긴 관심가 제목의 마지막 구절";
const down = "합성 관심선 B · 긴설명withoutAWordBreakThatCannotFitInASingleMobileColumn320";
const unknown = "합성 방향 없음";
const reference = "합성 참고선 · 주문과 무관한 비교 기준";

test("320px 가격선: 한 번 펼치면 긴 라벨·조건 전체가 보이고 실제 가격 눈금은 그대로", {timeout:50_000}, async () => {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({viewport:{width:320,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const fixedTime = "2026-12-17T01:00:00Z";
    const io = await mockProduction(context, origin, {expanded:true,fullRoutes:true,f3Orders:true,f3History:true,fixedTime,
      configureBoard(board) {
        Object.assign(board["market--snapshot.json"].watch[0],{market:"KR",last:100,date:"2026-12-16",lines:[
          {price:100,label:up,op:">="},{price:100,label:down,op:"<="},{price:100,label:unknown},
          {price:99,label:reference,op:"<=",reference_only:true},
          {price:100,label:down,op:"<="},
        ]});
      },
    });
    const page = await context.newPage(), errors = [];
    page.on("pageerror",error=>errors.push(error.message));
    page.setDefaultTimeout(8_000);
    await page.clock.setFixedTime(new Date(fixedTime));
    await page.goto(origin+"/log.html#/market");
    await page.locator(".w-row").filter({hasText:"Synthetic A"}).click();
    await page.getByRole("tab",{name:"가격선",exact:true}).tap();
    await page.locator(".rung-hi").waitFor();
    const geometry = () => page.locator(".rail").evaluate(rail=>{
      const localY=rail.getBoundingClientRect().y;
      const marks=[...rail.querySelectorAll(".rung-tick,.price-gap-marker,.price-gap-bracket")];
      return {railHeight:rail.getBoundingClientRect().height,
        marks:marks.map(el=>[el.className,el.getBoundingClientRect().y-localY,el.getBoundingClientRect().height])};
    });
    const before = await geometry();
    const details = page.locator(".rung-details").filter({hasText:up});
    const button = page.getByRole("button",{name:/가까운 선 [0-9]+개 펼치기.*100/}).first();
    assert.ok((await button.boundingBox()).height>=TOUCH_MIN);
    assert.equal(await button.getAttribute("aria-expanded"),"false");
    assert.equal(await details.isVisible(),false);

    await button.focus();
    await page.keyboard.press("Enter");
    const opened = page.getByRole("button",{name:/가까운 선 접기.*100/}).first();
    assert.equal(await opened.getAttribute("aria-expanded"),"true");
    assert.equal(await opened.evaluate(e=>document.activeElement===e),true);
    await details.waitFor();
    assert.ok((await opened.getAttribute("aria-controls")).split(/\s+/).includes(await details.getAttribute("id")));
    assert.deepEqual(await geometry(),before);

    const row = label => details.getByRole("listitem").filter({hasText:label});
    assert.match(await row(up).innerText(),/100원 이상/);
    assert.match(await row(down).innerText(),/100원 이하/);
    assert.match(await row(unknown).innerText(),/100원[\s\S]*조건 방향 미표기/);
    assert.doesNotMatch(await row(unknown).innerText(),/이하|이상/);
    assert.match(await row(reference).innerText(),/99원 이하[\s\S]*참고선 · 주문 아님/);
    assert.equal(await row(down).count(),1,"identical line is still deduplicated");
    assert.equal(await page.locator(".rail").getByRole("listitem").filter({hasText:up}).count(),0,"the untruncated list is read only once");

    const layout = async () => details.evaluate(el=>{
      const bounds = el.getBoundingClientRect(), rows = [...el.querySelectorAll("li")];
      return {
        overflow:document.documentElement.scrollWidth-innerWidth,
        clipped:rows.some(row=>{const r=row.getBoundingClientRect(), range=document.createRange();range.selectNodeContents(row);
          return [...range.getClientRects()].some(x=>x.left<bounds.left-.5||x.right>bounds.right+.5||x.top<r.top-.5||x.bottom>r.bottom+.5);}),
        animated:el.getAnimations({subtree:true}).length,
      };
    });
    assert.deepEqual(await layout(),{overflow:0,clipped:false,animated:0});
    const large = await page.addStyleTag({content:"#root .rung-details, #root .rung-details * {font-size: 24px !important;}"});
    assert.deepEqual(await layout(),{overflow:0,clipped:false,animated:0});
    await large.evaluate(el=>el.remove());
    await opened.tap();
    assert.equal(await button.getAttribute("aria-expanded"),"false");
    assert.equal(await details.isVisible(),false);
    assert.deepEqual(await geometry(),before);
    assert.deepEqual(io.dispatched,[]);
    assert.deepEqual(io.unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); await server.close(); }
});
