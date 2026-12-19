import { palettes } from "../test/fixtures/palettes.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { serveDemo, launchBrowser } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";

async function stage(w,h,work,fixture={}) {
  const server=await serveDemo(), origin=new URL(server.url).origin,browser=await launchBrowser();
  try {
    const context=await browser.newContext({viewport:{width:w,height:h},isMobile:w<800,hasTouch:w<800,reducedMotion:"reduce"});
    await mockProduction(context,origin,{...fixture,expanded:true,long:true,fullRoutes:true,f3History:true,f3Orders:true,f3Records:true, fixedTime:"2026-12-02T08:00:00Z", extraRaw:{
      "reports/events.json":{items:[{date:"2026-12-02",title:"합성 장기 가격 변동 참고",status:"confirmed"},{date:"2026-12-02",title:"같은 날짜 잠정 지표",status:"tentative"}]},
    }});
    const p=await context.newPage(),errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.clock.setFixedTime(new Date("2026-12-02T08:00:00Z"));
    await work(p,origin);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close();}
}
const hit = el => {
  const r=el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
};
const contrast = (el, { fill=false, canvasBackdrop=false }={}) => {
  const ctx=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
  const color = css=>{ctx.clearRect(0,0,1,1);ctx.fillStyle="#000000";ctx.fillStyle=css.trim();ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data);};
  const blend = (fg,bg)=>{const a=fg[3]/255;return fg.slice(0,3).map((v,i)=>v*a+bg[i]*(1-a));};
  const luminance=v=>v.reduce((sum,x,i)=>{const n=x/255;return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);},0);
  const css=getComputedStyle(el);
  const layers=[];
  for(let n=el;n;n=n.parentElement)layers.unshift(color(getComputedStyle(n).backgroundColor));
  const bg=canvasBackdrop ? color(getComputedStyle(document.documentElement).getPropertyValue("--panel")).slice(0,3) : layers.reduce((a,b)=>blend(b,a),[255,255,255]);
  const fg=luminance(blend(color(fill ? css.webkitTextFillColor : css.color),bg)), l=luminance(bg);
  return (Math.max(l,fg)+.05)/(Math.min(l,fg)+.05);
};

test("모든 모양의 숫자·관심가·판단 도장: 겹쳐진 배경에서도 읽히고 지표와 색 연결은 남는다",{timeout:60000},()=>stage(390,844,async(p,o)=>{
  await p.goto(o+"/log.html#/market");
  await p.locator(".w-row").first().click();
  const values=p.locator("#root .fnc-ind > b[data-tip]");
  await values.first().waitFor();
  for(const theme of palettes){
    await p.evaluate(t=>window.saTheme.set(t),theme);
    assert.equal(await p.locator("html").getAttribute("data-palette"),theme);
    const active=p.locator(".w-row.is-active .chip").first();
    assert.ok(await active.evaluate(contrast)>=4.5,theme+" 관심종목 등락률");
    const ma=await values.first().evaluate(contrast,{fill:true,canvasBackdrop:true});
    assert.ok(ma>=4.5,theme+" 이동평균 값 "+ma);
    const mapping=await values.evaluateAll(items=>items.map(k=>[getComputedStyle(k).color,getComputedStyle(k).boxShadow]));
    assert.ok(new Set(mapping.map(x=>x[0])).size>1,theme+" 기존 지표 색");
    assert.ok(mapping.every(x=>x[1]!=="none"),theme+" 지표 연결 밑줄");
  }
  await p.locator('#tabbar [data-tab="assets"]').click();
  await p.locator(".hold-open").first().click();
  const rung=p.locator('.sheet .rung.now .rung-d .fig');
  await rung.waitFor();
  for(const theme of palettes){
    await p.evaluate(t=>window.saTheme.set(t),theme);
    assert.ok(await rung.evaluate(contrast)>=4.5,theme+" 관심가 시트 현재가");
  }
  await p.keyboard.press("Escape");
  await p.locator(".sheet").waitFor({state:"detached"});
  await p.locator('#tabbar [data-tab="log"]').click();
  const stamp=p.locator("#run-results .mark-up").first();
  await stamp.waitFor();
  for(const theme of palettes){
    await p.evaluate(t=>window.saTheme.set(t),theme);
    assert.ok(await stamp.evaluate(contrast)>=4.5,theme+" 매수 판단 도장");
  }
  await p.locator("#run-results .rr").filter({has: p.locator(".mark-up")}).first().click();
  const seal=p.locator(".run .hero .seal-up i").first();
  await seal.waitFor();
  for(const theme of palettes){
    await p.evaluate(t=>window.saTheme.set(t),theme);
    const ratio=await seal.evaluate(contrast);
    assert.ok(ratio>=4.5,theme+" 상세 판단 도장 "+ratio);
  }
}));

test("좁은 폭과 낮은 화면에서 화면 모양 메뉴·달력 선택과 키보드 초점이 가려지지 않는다",{timeout:60000},()=>stage(320,568,async(p,o)=>{
  await p.goto(o+"/log.html#/today");
  const opener=p.locator("header.top .theme-btn");
  const menu=p.getByRole("menu",{name:"화면 모양"});
  const items=menu.getByRole("menuitemradio");
  for(const [width,height] of [[320,568],[740,320]]){
    await p.setViewportSize({width,height});
    await opener.click();await menu.waitFor();
    const box=await menu.boundingBox();
    assert.ok(box.x>=0 && box.x+box.width<=width && box.y+box.height<=height,JSON.stringify(box));
    assert.deepEqual(await items.evaluateAll(els=>els.map(el=>el.dataset.palette)),palettes);
    assert.ok((await items.evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height))).every(h=>h>=44));
    const y=await p.evaluate(()=>window.scrollY);
    await p.keyboard.press("ArrowUp");
    const focused=menu.locator(":focus");
    assert.equal(await focused.getAttribute("data-palette"),palettes.at(-1));
    assert.equal(await p.evaluate(()=>window.scrollY),y,"마지막 모양을 보려고 문서가 스크롤되지 않는다");
    assert.ok(await focused.evaluate(hit));
    assert.equal(await focused.evaluate(el=>getComputedStyle(el).outlineStyle),"solid");
    await p.keyboard.press("Escape");
    assert.ok(await opener.evaluate(el=>document.activeElement===el));
  }
  await p.setViewportSize({width:320,height:568});
  const ds=p.locator("[data-date-calendar] summary");
  await ds.waitFor();
  assert.equal(await p.locator("#date-records-style").count(),0);
  assert.ok((await ds.boundingBox()).height>=44);
  await ds.click();await p.locator('.day-row').first().waitFor();
  const x=await p.locator('.day-row > div').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().left));
  assert.ok(x.length>=2&&x.every(y=>y===x[0]),"서로 다른 상태의 제목 시작선이 같다");
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
  await p.setViewportSize({width:740,height:320});
  await p.locator('#tabbar [data-tab="assets"]').click();
  await p.locator(".period-dock #period-dock-settings").waitFor({state:"hidden"});
  await opener.click();await menu.waitFor();
  await p.keyboard.press("ArrowUp");
  assert.ok(await menu.locator(":focus").evaluate(hit),"기간 도크 뒤로 메뉴가 내려가지 않는다");
  await p.keyboard.press("Escape");
}));

test("본문 글자 200% 스트레스 검사에서도 기간 버튼 글자가 잘리지 않는다",{timeout:60000},()=>stage(320,568,async(p,o)=>{
  await p.goto(o+"/log.html#/assets");
  const presets=p.locator(".period-dock-presets button");
  await presets.first().waitFor();
  await presets.evaluateAll(els=>{for(const el of els)el.style.fontSize=parseFloat(getComputedStyle(el).fontSize)*2+"px";});
  assert.equal(await presets.count(),5);
  assert.deepEqual(await presets.evaluateAll(els=>els.filter(el=>{
    const r=el.getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(el);
    return Array.from(range.getClientRects()).some(t=>t.left<r.left-.5||t.right>r.right+.5||t.top<r.top-.5||t.bottom>r.bottom+.5);
  }).map(e=>e.textContent)),[]);
}));

test("평가액과 투자원금은 실제·가상의 선과 범례가 일치한다", {timeout:60000}, () => stage(390,844,async(p,o)=>{
  await p.goto(o+"/log.html#/assets");
  await p.locator("[data-dock-more]").click();
  await p.locator(".gift-settings summary").click();
  for(const theme of palettes){
    await p.evaluate(t=>window.saTheme.set(t),theme);
    for(const mode of ["without","actual"]){
      await p.locator(`[data-gift-mode="${mode}"]`).click();
      const chart=p.locator("[data-trend-chart]");
      const styles=await chart.evaluate(el=>{
        const style=selector=>getComputedStyle(el.querySelector(selector));
        return {
          virtual:!!el.closest(".is-virtual"), line:style(".ln-path").stroke,
          key:style(".k-v").borderTopColor, keyStyle:style(".k-v").borderTopStyle,
          ref:style(".ln-ref").stroke, refKey:style(".k-p").borderTopColor,
          refStyle:style(".k-p").borderTopStyle,
        };
      });
      assert.equal(styles.virtual,mode==="without");
      assert.equal(styles.line,styles.key,theme+" "+mode+" 평가액");
      assert.equal(styles.ref,styles.refKey,theme+" "+mode+" 원금");
      assert.equal(styles.keyStyle,"solid"); assert.equal(styles.refStyle,"dashed");
      assert.equal(await p.locator(".gift-scenario-label").count(),mode==="without"?1:0);
    }
  }
},{gift:true}));

test("실버·옵시디언·스위스·그레인·폴리오: 실제 메뉴 선택과 새로고침 후에도 모양·기기 색·계좌 값이 일치한다",{timeout:60000},()=>stage(390,844,async(p,o)=>{
  await p.goto(o+"/log.html#/assets");
  const opener=p.locator("header.top .theme-btn");
  const menu=p.getByRole("menu",{name:"화면 모양"});
  const total=p.locator(".asset-header .fig.total").first();
  await total.waitFor();
  const amount=await total.textContent();
  for(const [id,label,scheme,base] of [["silver","실버","light","#F1F4F8"],["obsidian","옵시디언","dark","#101011"],["swiss","A 스위스","light","#FFFFFF"],["grain","B 그레인","light","#F8F6EB"],["folio","C 폴리오","light","#F4F5EE"]]){
    await opener.click();
    await menu.getByRole("menuitemradio",{name:label}).click();
    for(const refresh of [false,true]){
      if(refresh)await p.reload();
      await total.waitFor();
      assert.equal(await total.textContent(),amount);
      assert.equal(await opener.getAttribute("aria-label"),"화면 모양: "+label);
      assert.equal(await p.locator("header.top .theme-menu [aria-checked=true]").getAttribute("data-palette"),id);
      assert.deepEqual(await p.evaluate(()=>[
        document.documentElement.dataset.palette,localStorage.getItem("sa:theme"),
        getComputedStyle(document.documentElement).colorScheme,document.querySelector('meta[name="theme-color"]').content,
      ]),[id,id,scheme,base]);
    }
  }
}));

test("테마 장식은 본문 공간을 차지하지 않고 계좌 선택과 기록 이동은 도크에 가리지 않는다", {timeout:60000},()=>stage(1024,844,async(p,o)=>{
  await p.goto(o+"/log.html#/assets");
  await p.locator(".period-dock .slider").waitFor();
  for(const width of [1024,1440,390,320]){
    await p.setViewportSize({width,height:844});
    for(const id of ["swiss","grain","folio"]){
      await p.evaluate(t=>window.saTheme.set(t),id);
      const workspace=await p.locator(".asset-workspace").boundingBox();
      const header=await p.locator(".asset-header").boundingBox();
      assert.ok(header.y-workspace.y<=20,id+" 계좌 위에 별도 제목 공간 없음");
      const perf=await p.locator(".asset-period-label").first().boundingBox();
      const line=await p.locator("[data-trend-chart] .line").boundingBox();
      assert.ok(line.y-perf.y-perf.height<=48,id+" 성과와 차트 사이 장식 공간 없음");
      if(id!=="swiss"){
        assert.match(await p.evaluate(()=>getComputedStyle(document.body).backgroundImage),/radial-gradient/);
      }
      const dock=await p.locator(".period-dock").boundingBox();
      for(const selector of [".asset-scope-line",".asset-header .fig.total",...(width<1024?[".ln-inspect"]:[])]){
        const box=await p.locator(selector).boundingBox();
        assert.ok(box && box.x+box.width<=width && (box.x+box.width<=dock.x || box.y+box.height<=dock.y),
          JSON.stringify({id,width,selector,box,dock}));
      }
      assert.ok(await p.locator("[data-open-accounts]").evaluate(hit));
    }
  }
}));
