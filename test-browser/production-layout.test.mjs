// 운영 렌더링 근거(F baseline·F0B·F2·F3·F4). mobile-layout.test.mjs와 나눠 CI에서 동시에 돈다.
import { demoPalettes } from "../test/fixtures/palettes.mjs";
import { assertSelection } from "./helpers/selection.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

import { launchBrowser, serveDemo, root } from "./helpers/browser.mjs";

// Phase 0 evidence: current production rendering modules with the existing synthetic preview.
// This is not a live authentication/market/record test. Never capture real accounts.
test("F baseline: capture synthetic Today and Assets at seven widths", { timeout: 120_000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? "webkit" : "chromium";
    const dir = resolve(root, "browser-artifacts", "f-baseline", engine);
    await mkdir(dir, { recursive: true });
    for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 }, deviceScaleFactor: 1,
        isMobile: width <= 430, hasTouch: width <= 430, reducedMotion: "reduce",
      });
      try {
        const origin = new URL(server.url).origin;
        await context.route("**/*", route => new URL(route.request().url()).origin === origin
          ? route.continue() : route.abort());
        const page = await context.newPage();
        for (const tab of ["today", "assets"]) {
          const url = new URL(server.url);
          url.hash = "/" + tab;
          await page.goto(url.href, { waitUntil: "load" });
          await page.waitForFunction(() => document.querySelector("#view")?.children.length > 0);
          if (tab === "assets") await page.locator(".period-dock .slider").waitFor();
          await page.screenshot({ path: resolve(dir, tab + "-" + width + ".png"), fullPage: true });
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

// Real entry points, not preview-demo. This exercises auth, Repo, cache, loaders, routes and DOM.
test("F0B production API harness: J01/J07/J11/J12/J20, independent oracle", { timeout: 120_000 }, async () => {
  const { mockProduction } = await import("./helpers/mock-production.mjs");
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    for (const width of [320,375,390,430,768,1024,1440]) {
      const context = await browser.newContext({viewport:{width,height:844},isMobile:width<=430,hasTouch:width<=430,reducedMotion:"reduce"});
      try {
        const origin = new URL(server.url).origin;
        const mock = await mockProduction(context,origin);
        const page = await context.newPage();
        await page.goto(origin+"/log.html#/assets");
        await page.locator(".period-dock .slider").waitFor({timeout:10000});
        await page.locator("[data-dock-more]").click();
        await page.locator("[data-compare-key=pension]").click();
        const perf = page.locator(".perf");
        assert.match(await perf.innerText(), /10[.,]00\s*%/);
        assert.match(await perf.innerText(), /30원/);
        assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
        await page.locator("[data-unit=USD]").click();
        assert.match(await perf.innerText(), /10[.,]00\s*%/);
        const from = page.locator('.slider input[data-end=from]');
        await from.focus(); await page.keyboard.press("ArrowRight");
        assert.match(await from.getAttribute("aria-valuetext"),/2일/);
        assert.ok(mock.seen.some(x=>x.path==="contents/config/accounts.json"));
        assert.ok(mock.seen.some(x=>x.path==="git/trees/board-data"));
        assert.deepEqual(mock.unexpected,[]);
        const engine = process.env.PLAYWRIGHT_BROWSER === "webkit" ? "webkit" : "chromium";
        const dir = resolve(root,"browser-artifacts","f-baseline",engine);
        await mkdir(dir,{recursive:true});
        await page.screenshot({path:resolve(dir,"production-assets-"+width+".png"),fullPage:true});
      } finally { await context.close(); }
    }
  } finally { await browser?.close(); await server.close(); }
});

test("F0B J19/R26: direct family URLs never use a private API or display token input", { timeout: 60000 }, async () => {
  const {mockProduction} = await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    const context=await browser.newContext();
    const origin=new URL(server.url).origin;
    const mock=await mockProduction(context,origin);
    const page=await context.newPage();
    for(const path of ["/log.html?view=family#/settings","/log.html?view=all#/log","/index.html?view=family#market","/log.html#/assets"]){
      await page.goto(origin+path);
      await page.waitForLoadState("networkidle");
      assert.equal(await page.locator('input[name=token]').count(),0);
      assert.equal(await page.evaluate(()=>localStorage.getItem("sa:settings")),null);
      assert.doesNotMatch(await page.locator("body").innerText(),/PRIVATE_CANARY_TOKEN|Synthetic A|Synthetic B/);
    }
    assert.deepEqual(mock.seen,[]);
    await context.close();
  } finally {await browser?.close();await server.close();}
});

test("F2: family lock revokes active personal tabs and cached data", { timeout: 60000 }, async () => {
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    const context=await browser.newContext();
    const origin=new URL(server.url).origin;
    const mock=await mockProduction(context,origin);
    const personal=await context.newPage();
    await personal.goto(origin+"/log.html#/assets");
    await personal.locator(".period-dock .slider").waitFor();
    await personal.evaluate(()=>{
      localStorage.setItem("sa:b3:synthetic-secret","PRIVATE_CANARY_BLOB");
      localStorage.setItem("board:last","PRIVATE_CANARY_SYMBOL");
      sessionStorage.setItem("sa:synthetic-private","PRIVATE_CANARY_SESSION");
    });
    const shared=await context.newPage();
    await shared.goto(origin+"/log.html?view=family#/assets");
    await shared.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    await personal.waitForURL("**/log.html?view=family#/assets");
    await personal.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    const before=mock.seen.length;
    for (const page of [personal,shared]) {
      await page.reload();
      await page.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
      assert.doesNotMatch(await page.locator("body").innerText(),/PRIVATE_CANARY|Synthetic A|Synthetic B/);
      const stored=await page.evaluate(()=>JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)]));
      assert.doesNotMatch(stored,/PRIVATE_CANARY/);
      assert.equal(await page.locator("#settings-link").isVisible(),false);
    }
    await personal.goto(origin+"/index.html?view=all#market");
    await personal.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    await personal.goBack();
    await personal.getByText("공유 전용 데이터가 아직 준비되지 않았습니다.",{exact:false}).waitFor();
    assert.equal(mock.seen.length,before,"no private API after family lock");
    await context.close();
  } finally {await browser?.close();await server.close();}
});

test("F3 J14/R23: actual market roundtrip preserves accounts, custom period, currency and gift; refresh resets scenario", { timeout: 60000 }, async () => {
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const origin=new URL(server.url).origin;
    await mockProduction(context,origin,{gift:true});
    const page=await context.newPage();
    await page.goto(origin+"/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    await page.locator("[data-dock-more]").click();
    await page.locator("[data-compare-key=pension]").click();
    await page.locator("[data-unit=USD]").click();
    await page.locator(".gift-settings > summary").click();
    await page.locator("[data-gift-mode=without]").click();
    const from=page.locator('.slider input[data-end=from]');
    await from.focus(); await page.keyboard.press("ArrowRight");
    const date=await from.getAttribute("aria-valuetext");
    await page.locator('#tabbar a[data-tab=sise]').click();
    await page.waitForURL("**/log.html#/market"); // 같은 문서 안의 시장
    await page.locator("#root .stage").waitFor();
    await page.locator('#tabbar a[data-tab=assets]').click();
    await page.waitForURL("**/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-unit=USD]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-gift-mode=without]").getAttribute("aria-pressed"),"true");
    assert.equal(await from.getAttribute("aria-valuetext"),date);
    await page.locator("#refresh").click();
    await page.waitForFunction(()=>document.querySelector("[data-gift-mode=actual]")?.getAttribute("aria-pressed")==="true");
    assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-unit=USD]").getAttribute("aria-pressed"),"true");
    assert.equal(await from.getAttribute("aria-valuetext"),date);
    await page.reload();
    await page.locator(".period-dock .slider").waitFor();
    assert.equal(await page.locator("[data-gift-mode=actual]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-unit=KRW]").getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"false");
    await context.close();
  } finally {await browser?.close();await server.close();}
});

test("F3 RT03/R22: same slider and account filter, focus retained in both directions, seven widths", { timeout: 120000 }, async () => {
  const server=await serveDemo(); let browser;
  try {
    browser=await launchBrowser();
    for(const width of [320,375,390,430,768,1024,1440]){
      const context=await browser.newContext({viewport:{width,height:844},isMobile:width<=430,hasTouch:width<=430,reducedMotion:"reduce"});
      try {
        const page=await context.newPage();
        await page.goto(server.url);
        await page.locator(".period-dock .slider").waitFor();
        const thumb=page.locator('.period-dock input[data-end=from]');
        await thumb.focus();
        // 도크 슬라이더는 스크롤 위치와 관계없이 같은 노드라 포커스가 그대로 유지된다.
        await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
        assert.equal(await thumb.evaluate(el=>el===document.activeElement),true,"scroll down must preserve focus "+width);
        await page.evaluate(()=>scrollTo(0,0));
        assert.equal(await thumb.evaluate(el=>el===document.activeElement),true,"scroll up must preserve focus "+width);
        await page.locator("[data-dock-more]").click();
        await page.locator(".period-dock-settings").waitFor({state:"visible"});
        const account=page.locator(".period-dock-settings [data-compare-key=pension]");
        await account.click();
        assert.equal(await account.getAttribute("aria-pressed"),"true");
        for(let i=0;i<20;i++) await account.click();
        assert.equal(await account.getAttribute("aria-pressed"),"true");
        assert.equal(await page.locator(".account-filter").count(),1);
        assert.equal(await page.locator(".slider").count(),1);
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("[data-dock-more]").getAttribute("aria-expanded"),"false");
        assert.equal(await page.locator(".period-dock-settings").isHidden(),true);
        assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"true");
      } finally {await context.close();}
    }
  } finally {await browser?.close();await server.close();}
});

// M07/M10: a text-size stress proxy, not a native browser zoom or VoiceOver certification.
test("F3 M07: short viewport and 200% text-size stress evidence", {timeout:60000},async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const {writeFile}=await import("node:fs/promises");
  const server=await serveDemo(); let browser;
  try{
    browser=await launchBrowser();
    const context=await browser.newContext({viewport:{width:320,height:390},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    const origin=new URL(server.url).origin;
    await mockProduction(context,origin,{expanded:true,dense:true});
    const page=await context.newPage();
    await page.goto(origin+"/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
    const geometry=await page.evaluate(()=>{
      const dock=document.querySelector(".period-dock").getBoundingClientRect();
      const tabbar=document.querySelector(".tabbar").getBoundingClientRect();
      const header=document.querySelector(".top").getBoundingClientRect();
      return {dockTop:dock.top,dockBottom:dock.bottom,tabbarTop:tabbar.top,headerBottom:header.bottom};
    });
    assert.ok(geometry.dockTop>=geometry.headerBottom-1);
    assert.ok(geometry.dockBottom<=geometry.tabbarTop+1);
    // Snapshot original computed sizes before mutation to avoid compounding descendants.
    await page.evaluate(()=>{
      const nodes=[...document.querySelectorAll("body *")].filter(e=>e instanceof HTMLElement &&
        (["INPUT","BUTTON","SUMMARY"].includes(e.tagName)||[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())));
      const sizes=nodes.map(el=>[el,parseFloat(getComputedStyle(el).fontSize)]);
      for(const [el,size] of sizes)if(Number.isFinite(size)&&size>0)el.style.fontSize=(2*size)+"px";
    });
    const result=await page.evaluate(()=>{
      const overflow=Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth);
      const clipped=[...document.querySelectorAll(".account [data-total], .perf b, .compare-pick, .range-handles button, .tabbar a")]
        .filter(e=>e.scrollWidth>e.clientWidth+1&&e.clientWidth>0)
        .map(e=>({className:e.className,width:e.clientWidth,scrollWidth:e.scrollWidth}));
      return {overflow,clipped,viewport:{width:innerWidth,height:innerHeight}};
    });
    const engine=process.env.PLAYWRIGHT_BROWSER==="webkit"?"webkit":"chromium";
    const dir=resolve(root,"browser-artifacts","f-baseline",engine,"text-stress");
    await mkdir(dir,{recursive:true});
    await page.screenshot({path:resolve(dir,"320x390-200pct.png"),fullPage:true});
    await writeFile(resolve(dir,"result.json"),JSON.stringify({geometry,result,method:"computed text size x2 proxy; not native browser zoom"},null,2));
    assert.equal(result.overflow,0,"200% text-size proxy horizontal overflow");
    assert.deepEqual(result.clipped,[],"200% text-size proxy clipped primary controls/financial values");
    await context.close();
  }finally{await browser?.close();await server.close();}
});


test("source v1: production asset route distinguishes raw observation dates, legacy and account gaps", {timeout:60000}, async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin;
    for(const options of [{provenance:true},{},{lifecycleGap:true}]){
      const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
      try{
        await mockProduction(context,origin,options);
        const page=await context.newPage();await page.goto(origin+"/log.html#/assets");
        await page.locator(".period-dock .slider").waitFor();
        if(options.lifecycleGap){
          await page.locator("[data-dock-more]").click();
          await page.locator("[data-compare-key=pension]").click();
          await page.locator("[data-trend]").getByText("전체 투자성과 계산을 보류합니다.",{exact:false}).waitFor();
          assert.equal(await page.locator(".perf").count(),0);
        }else{
          await page.locator("[data-dock-more]").click();
          await page.locator('.range-fine > summary').click();
          const field=page.locator('[data-date=to]');
          await field.fill("2026-12-01");await field.dispatchEvent("change");
          if(options.provenance){
            await page.getByText("실제 종가 2026-11-30 · 이전 거래일",{exact:true}).waitFor();
            await page.getByText("실제 환율 관측일 2026-11-30.",{exact:false}).waitFor();
            await page.getByText("보유 출처: 계좌 설정 기록.",{exact:false}).waitFor();
          }else{
            await page.getByText("실제 종가일 미확인 · 평가 기록 2026-12-01",{exact:true}).waitFor();
            await page.getByText("실제 환율 관측일 미확인.",{exact:false}).waitFor();
          }
        }
      }finally{await context.close();}
    }
  }finally{await browser?.close();await server.close();}
});


test("F4: first-viewport hierarchy and optional actual comparison with equal endpoints", {timeout:90000}, async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const server=await serveDemo(); let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin;
    for(const width of [320,390,768,1440]){
      const context=await browser.newContext({viewport:{width,height:844},isMobile:width<=430,hasTouch:width<=430,reducedMotion:"reduce"});
      try{
        await mockProduction(context,origin,{expanded:true,gift:true,provenance:true});
        const page=await context.newPage();await page.goto(origin+"/log.html#/assets");
        await page.locator(".perf").waitFor();
        const geometry=await page.evaluate(()=>{
          // F안(2026-12-07 사용자 승인): 숫자 → 기간 → 차트 → 시세 상태 → 계좌 비교 → 보유 → 상세.
          // 계좌·기간 조작부는 콘텐츠가 아니라 하단 기간 도크에 있어 별도로 확인한다.
          const selectors=[".asset-scope",".asset-basis","[data-total]",".perf",".asset-period-label","[data-trend-chart]",".price-status","[data-asset-compare]",".asset-holdings",".asset-detail"];
          return selectors.map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return {s,top:r.top,bottom:r.bottom};});
        });
        assert.ok(geometry.every((r,i)=>!i||r.top>=geometry[i-1].top),"document order matches visual hierarchy");
        assert.ok(geometry.slice(0,5).every(r=>r.bottom<=844),"scope, basis, amount, performance and period above fold");
        assert.ok(geometry[5].top<=844,"value chart starts in the first viewport");
        const dockGeometry=await page.evaluate(()=>{
          const dock=document.querySelector(".period-dock").getBoundingClientRect();
          const tabbar=document.querySelector(".tabbar").getBoundingClientRect();
          const overlap=!(dock.right<=tabbar.left||dock.left>=tabbar.right||dock.bottom<=tabbar.top||dock.top>=tabbar.bottom);
          return {dockTop:dock.top,overlap};
        });
        assert.ok(dockGeometry.dockTop>=0 && !dockGeometry.overlap,"period dock does not overlap the tab bar");
        const compare=page.locator("[data-asset-compare]");
        assert.equal(await compare.getAttribute("open"),null);
        await compare.locator("summary").click();
        const rows=compare.locator("tbody tr");
        await rows.nth(2).waitFor(); // details toggle is dispatched asynchronously by browsers
        assert.equal(await rows.count(),3);
        const actualRows=await rows.allTextContents();
        assert.match(actualRows[0],/50[.,]00%/);
        assert.match(actualRows[1],/20[.,]00%/);
        assert.match(actualRows[2],/5[.,]00%/);
        assert.equal(await page.locator("[data-compare-key=pension]").getAttribute("aria-pressed"),"false");
        await page.locator("[data-dock-more]").click();
        await page.locator(".gift-settings > summary").click();await page.locator("[data-gift-mode=without]").click();
        assert.deepEqual(await rows.allTextContents(),actualRows,"comparison must remain actual");
        await page.locator("[data-unit=USD]").click();
        assert.match(await compare.locator("[data-compare-body]").innerText(),/USD/);
        assert.equal(await page.locator(".slider").count(),1);
        assert.equal(await page.locator(".donut").count(),1);
        assert.equal(await page.locator(".account-filter").count(),1);
      }finally{await context.close();}
    }
  }finally{await browser?.close();await server.close();}
});

test("F4 design alternatives: three real renders on identical synthetic production DOM", {timeout:90000},async()=>{
  const {mockProduction}=await import("./helpers/mock-production.mjs");
  const {writeFile}=await import("node:fs/promises");
  const server=await serveDemo();let browser;
  try{
    browser=await launchBrowser();
    const origin=new URL(server.url).origin, engine=process.env.PLAYWRIGHT_BROWSER==="webkit"?"webkit":"chromium";
    const dir=resolve(root,"browser-artifacts","f-baseline",engine,"phase4-design");
    await mkdir(dir,{recursive:true});
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
    await mockProduction(context,origin,{expanded:true,provenance:true});
    const page=await context.newPage();await page.goto(origin+"/log.html#/assets");await page.locator(".perf").waitFor();
    const variants=[
      ["A-editorial",""],
      ["B-compact",".asset-workspace .asset-header>.total{font-size:30px}.asset-workspace .perf b,.asset-workspace .perf>div:last-child b{font-size:19px}.period-dock{padding-top:8px}.asset-workspace .asset-header{gap:2px}"],
      ["C-layered",".asset-workspace [data-trend-summary]{padding:12px;border-radius:12px;background:var(--raised)}.period-dock{padding:12px;border:1px solid var(--line);border-radius:12px}.asset-workspace .asset-header>.total{font-size:38px}"]
    ];
    const evidence=[];
    for(const [name,css] of variants){
      const sheet=await page.addStyleTag({content:css||"/* selected production variant */"});
      const metrics=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,summaryBottom:document.querySelector(".price-status").getBoundingClientRect().bottom,dockBottom:document.querySelector(".period-dock").getBoundingClientRect().bottom,chartTop:document.querySelector("[data-trend-chart]").getBoundingClientRect().top,scrollHeight:document.documentElement.scrollHeight}));
      await page.screenshot({path:resolve(dir,name+".png"),fullPage:true});
      evidence.push({name,...metrics});await sheet.evaluate(el=>el.remove());
    }
    for(const theme of demoPalettes.slice(1)){
      await page.evaluate(t=>document.documentElement.dataset.palette=t,theme);
      await page.screenshot({path:resolve(dir,"A-"+theme+".png"),fullPage:true});
    }
    await writeFile(resolve(dir,"variants.json"),JSON.stringify(evidence,null,2));
    await context.close();
  }finally{await browser?.close();await server.close();}
});

test("desktop account filter avoids overlap and distinguishes editorial selection", { timeout: 90000 }, async () => {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    for (const width of [768, 1024, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      try {
        await page.goto(server.url, { waitUntil: "networkidle" });
        await page.locator(".period-dock .slider").waitFor();
        // 계좌 선택은 도크 설정 안에 있다. 데스크톱에서도 설정 패널 안에서 한 줄로 보인다.
        await page.locator("[data-dock-more]").click();
        await page.locator(".period-dock-settings").waitFor({ state: "visible" });
        const metrics = await page.evaluate(async () => {
          document.documentElement.dataset.palette = "editorial";
          await document.fonts.ready;
          const filter = document.querySelector(".period-dock-settings .account-filter");
          const picks = [...filter.querySelectorAll(".compare-pick")];
          const units = filter.querySelector(".seg-unit");
          const rect = el => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, center: (r.top + r.bottom) / 2, height: r.height };
          };
          return {
            filter: rect(filter), picks: picks.map(rect), units: rect(units),
            viewport: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
          };
        });
        assert.ok(metrics.picks.length >= 3, "fixture must exercise three accounts");
        for (const item of metrics.picks) assert.ok(item.height >= 44, "account touch target");
        assert.ok(metrics.picks.at(-1).right <= metrics.units.left, "currency must follow accounts without overlap");
        await assertSelection(page.locator(".period-dock-settings .account-filter"), ".compare-pick");
        if (width >= 1024) {
          await page.locator("[data-dock-more]").click();
          const unobstructed = await page.locator("[data-line-step='1']").first().evaluate(button => {
            button.scrollIntoView({block: "nearest"});
            const r = button.getBoundingClientRect();
            return button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          });
          assert.ok(unobstructed, "닫힌 에디토리얼 도크가 차트의 다음 기록 버튼을 가리지 않는다");
        }
        assert.ok(metrics.scrollWidth <= metrics.viewport + 1, "no document overflow");
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
