import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { addIndexPreview, indexBoardFiles, indexDemoTime } from "../test/fixtures/index-preview.mjs";
import { palettes } from "../test/fixtures/palettes.mjs";
import { addInvestmentExample } from "../test/fixtures/index-investment.mjs";

const verified = JSON.parse(readFileSync(new URL("../test/fixtures/index-heat-wire.json", import.meta.url)));
const measured = JSON.parse(readFileSync(new URL("../test/fixtures/index-cohort-wire.json", import.meta.url)));
const ko = point => point.indexes.kospi200;
const group = (h, name) => h.getByRole("button", { name, exact: true });
function shard(observed) {
  const copy = structuredClone(measured);
  const point = ko(copy);
  if (observed) {
    point.quote_status = "observed_cohort";
    point.sector_summary[0].change_pct = 1.25;
    point.sector_summary[2].change_pct = 0;
  }
  const unavailable = structuredClone(point);
  unavailable.id = "kosdaq150";
  unavailable.label = "코스닥 150";
  unavailable.membership.instrument_count = 1;
  unavailable.rows = [{ id:"TEST-KOSDAQ-1", market:"KR", listing:"XKOS", sym:"9KQ001", name:"합성 코스닥 구성",
    sector:null, sector_group:null, quote:null, chart_ref:"9KQ001.KQ" }];
  Object.assign(unavailable, { provider:null, source_url:null, classification:null, return_basis:null,
    quote_status:"unavailable", eligible:0, excluded:1, counts:{ down:0, flat:0, up:0 } });
  Object.assign(unavailable.cohort, { received_from:null, received_to:null });
  delete unavailable.sector_summary;
  copy.indexes.kosdaq150 = unavailable;
  return copy;
}

async function setup(run, { width = 390, allow = true, observed = true, mutate = () => {},
  koreaOnly = false, noCloseSample = false } = {}) {
  const srv = await serveDemo(), base = new URL(srv.url).origin, browser = await launchBrowser();
  try {
    const c = await browser.newContext({ viewport:{ width, height:844 }, isMobile:true, hasTouch:true, reducedMotion:"reduce" });
    await c.addInitScript(({cohort,koreaOnly}) => localStorage.setItem("sa:index-heatmap:v1", JSON.stringify({
      owner:"synthetic", repo:"synthetic", enabled:true, cohort, ...(koreaOnly ? {region:"KR"} : {}),
    })), {cohort:allow,koreaOnly});
    const io = await mockProduction(c, base, { expanded:true, f3History:true, fixedTime:indexDemoTime, configureBoard(board) {
      const snap = addIndexPreview(board, verified);
      if (noCloseSample) delete snap.heat_meta;
      indexBoardFiles(board);
      const raw = shard(observed);
      mutate(raw);
      board["index-heatmap-kr.json"] = raw;
    } });
    const page = await c.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install({ time:new Date(indexDemoTime) });
    await page.goto(base + "/log.html#/assets");
    await page.locator(".period-dock .slider").waitFor();
    assert.equal(io.seen.filter(r => io.feedBlobs.includes(r.path.slice("git/blobs/".length))).length, 0);
    await page.locator('#tabbar a[data-tab="sise"]').click();
    await page.locator(".stage").waitFor();
    assert.equal(io.seen.filter(r => io.feedBlobs.includes(r.path.slice("git/blobs/".length))).length, 0);
    await page.getByRole("tab", { name:"히트맵" }).click();
    const heat = page.locator(".heat");
    await heat.getByRole("group", { name:koreaOnly ? "히트맵 시장" : "지수 선택" })
      .getByRole("button", { name:"코스피 200",exact:true }).waitFor();
    await run(page, heat, io);
    assert.deepEqual(io.unexpected, []);
    assert.deepEqual(errors, []);
    assert.ok(io.seen.every(r => ["GET", "OPTIONS"].includes(r.method)));
  } finally { await browser.close(); await srv.close(); }
}

const breadth = h => h.locator(".heat-counts:visible b").evaluateAll(xs => xs.map(x => +x.textContent.replaceAll(",", "")));
const focused = async (p, el) => p.waitForFunction(node => node === document.activeElement, await el.elementHandle());

test("실제 진입: v1 미국과 별도 v2 국내, 누락 섹터·구성 분모·원천 미확인·차트 복귀", { timeout:90_000 }, () =>
  setup(async (p,h,io) => {
    assert.match(await h.locator(".heat-index-basis").innerText(), /정규장 마감 검증/);
    let before = io.seen.filter(r => r.method === "GET").length;
    await group(h, "코스피 200").click();
    await h.getByText("원천 시각 미확인").waitFor();
    assert.equal(io.seen.filter(r => r.method === "GET").length, before + 1, "one private KR shard, no eager provider or history");
    const k = await h.locator(".heat-index-basis").innerText();
    assert.match(k, /구성증권 4개.*시세 집계 2개.*시세 누락 2개/s);
    assert.match(k, /수신 구간.*11:59:00 ~ 11:59:20 KST/s);
    assert.match(k, /제공 지연 미확인.*비교 거래일 미확인/s);
    assert.doesNotMatch(k, /장중 관측|마감 검증|지연 없음/);
    assert.deepEqual(await breadth(h), [0,1,1]);
    assert.match(await h.locator(".heat-breadth:visible").innerText(), /유효 2\/4 · 시세 누락 2/);

    const insurance = h.locator(".heat-list button[data-sector='손해보험']");
    assert.match(await insurance.innerText(), /0\/2.*미확인/s);
    assert.equal(await h.locator(".heat-nested .nested-stock").count(), 4);
    assert.equal(await h.locator(".nested-box[data-group='손해보험'] .nested-stock.is-missing").count(), 2);
    assert.match(await h.locator(".nested-sector[data-sector='손해보험']").getAttribute("aria-label"), /미확인/);
    assert.equal(await h.locator(".nested-stock[data-symbol='9SYN03'].is-missing").count(), 0);
    assert.equal(await h.locator(".heat-nested").getAttribute("data-area"), "equal");
    await insurance.focus(); await p.keyboard.press("Enter");
    await focused(p, h.locator(".heat-detail button"));
    assert.match(await h.locator(".heat-sample").innerText(), /유효 0\/2 · 시세 누락 2/);
    assert.equal(await h.locator(".heat-counts:visible").count(), 0);
    assert.equal(await h.locator(".heat-index-list").getByText("시세 없음", { exact:true }).count(), 2);
    await p.keyboard.press("Escape"); await focused(p, insurance);

    const sector = h.locator(".heat-list button[data-sector='반도체 장비']");
    await sector.click();
    assert.deepEqual(await breadth(h), [0,0,1]);
    const chart = h.getByRole("button", {name:/합성 반도체/}).last();
    await chart.focus(); await p.keyboard.press("Enter");
    await focused(p,p.locator(".heat-return"));
    await p.locator(".chart-host canvas").first().waitFor();
    assert.match(await p.locator(".stage .selected-quote").innerText(), /9SYN01\.KS/);
    await p.locator(".heat-return").click(); await focused(p,chart);
    await p.keyboard.press("Escape"); await focused(p,sector);

    assert.equal(await h.locator(".heat-mode").count(), 0);
    assert.deepEqual(await breadth(h), [0,1,1]);
    assert.equal(await h.locator(".heat-index-list li").count(), 4);
    assert.match(await h.locator(".heat-index-list li").filter({hasText:"9SYN03"}).innerText(), /미분류.*0\.00%/s);
    await h.getByRole("searchbox").fill("재보험");
    assert.equal(await h.locator(".heat-index-list li").count(), 1);
    assert.match(await h.locator(".heat-index-list li").innerText(), /시세 없음/);
    await group(h, "코스닥 150").click();
    await h.getByText("시세를 확인할 수 없습니다.", { exact:true }).waitFor();
    assert.equal(await h.locator(".heat-counts:visible").count(), 0);
    assert.match(await h.locator(".heat-index-list").innerText(), /합성 코스닥 구성.*시세 없음/s);

    await group(h, "코스피 200").click();
    await p.clock.fastForward(15 * 60_000);
    await h.getByText("코스피 200 시세의 유효 기간이 지났습니다.", { exact:true }).waitFor();
    assert.equal(await h.locator(".heat-rail:visible").count(), 0);
  }));

test("국내 한정 진입은 US 파일이 있어도 읽지 않고 기존 미국 주요 종목과 차트 경로를 유지한다", {timeout:90000}, () =>
  setup(async (p,h,io) => {
    const [us,kr] = io.feedBlobs, paths = () => io.seen.filter(r => r.method === "GET").map(r => r.path);
    const picker = h.getByRole("group",{name:"히트맵 시장"});
    assert.deepEqual(await picker.getByRole("button").allTextContents(), ["코스피 200","코스닥 150","미국 주요 종목"]);
    await h.getByText("원천 시각 미확인",{exact:true}).waitFor();
    assert.deepEqual(await breadth(h), [0,1,1]);
    assert.equal(paths().filter(path => path === "git/blobs/" + kr).length,1);
    assert.ok(!paths().includes("git/blobs/" + us));
    assert.match(await h.locator(".heat-index-basis").innerText(), /수신 구간.*KST.*원천 시각 미확인.*제공 지연 미확인/s);
    await picker.getByRole("button",{name:"미국 주요 종목",exact:true}).click();
    await h.getByRole("heading",{name:"시장 히트맵",exact:true}).waitFor();
    assert.equal(await h.getByRole("button",{name:"종목별",exact:true}).getAttribute("aria-pressed"),"true");
    assert.equal(await h.locator(".heat-index-basis").count(),0);
    assert.equal(await h.getByRole("button",{name:/나스닥 100|S&P 500/}).count(),0);
    const legacy = h.locator(".heat-list button").first();
    await legacy.focus(); await p.keyboard.press("Enter");
    await focused(p,p.locator(".heat-return"));
    await p.locator(".chart-host canvas").first().waitFor();
    await p.locator(".heat-return").click();
    await focused(p,legacy);
    await picker.getByRole("button",{name:"코스닥 150",exact:true}).click();
    await h.getByText("시세를 확인할 수 없습니다.",{exact:true}).waitFor();
    assert.equal(await h.locator(".heat-rail:visible").count(),0);
    assert.ok(!paths().includes("git/blobs/" + us));
    assert.equal(paths().filter(path => path === "git/blobs/" + kr).length,1);
  }, {koreaOnly:true,noCloseSample:true}));

test("부족한 시세는 측정된 구성만 남기고 지도·분포는 숨긴다", { timeout:90_000 }, () =>
  setup(async (p,h) => {
    await group(h, "코스피 200").click();
    await h.getByText("시세가 충분하지 않아 지도·분포를 표시하지 않습니다.").waitFor();
    assert.equal(await h.locator(".heat-map").count(), 0);
    assert.equal(await h.locator(".heat-rail:visible").count(), 0);
    assert.equal(await h.locator(".heat-mode").count(), 0);
    assert.equal(await h.locator(".heat-index-list li").count(), 4);
    assert.equal(await h.locator(".heat-body svg").count(), 0);
  }, { observed:false }));

test("v1 활성화만으로는 수신 코호트를 자동 승인하지 않는다", { timeout:90_000 }, () =>
  setup(async (p,h) => {
    await group(h, "코스피 200").click();
    await h.getByText(/코스피 200 구성증권과 시세를 확인할 수 없어/).waitFor();
    assert.equal(await h.getByText("원천 시각 미확인").count(), 0);
    await group(h, "나스닥 100").click();
    assert.match(await h.locator(".heat-index-basis").innerText(), /정규장 마감 검증/);
  }, { allow:false }));

test("7테마와 iPhone 320·390·430·가로에서 시각·분모·누락 표기가 넘치지 않는다", { timeout:120_000 }, () =>
  setup(async (p,h) => {
    await group(h, "코스피 200").click();
    await h.getByText("원천 시각 미확인").waitFor();
    assert.equal(await h.locator(".heat-mode").count(), 0);
    for (const [width,height] of [[320,568],[390,844],[430,932],[844,390]]) {
      await p.setViewportSize({width,height});
      for (const theme of palettes) {
        await p.evaluate(id => { document.documentElement.dataset.palette = id; }, theme);
        const size = await h.evaluate(node => {
          const r = node.getBoundingClientRect(), list = node.querySelector(".heat-index-list");
          return { overflow:document.documentElement.scrollWidth - document.documentElement.clientWidth, w:r.width,
            list:list.scrollWidth - list.clientWidth, count:node.querySelectorAll(".heat-index-list li").length };
        });
        assert.ok(size.overflow <= 1 && size.list <= 1 && size.count === 4, JSON.stringify({theme,width,height,size}));
        assert.match(await h.locator(".heat-index-basis").innerText(), /원천 시각 미확인/);
      }
    }
  }, { width:320 }));

test("명시된 상위 지도는 중복 없이 분모를 합치고 원 업종과 차트의 복귀점을 보존한다", {timeout:90_000}, () =>
  setup(async (p,h) => {
    await group(h, "코스피 200").click();
    await h.getByRole("group", {name:"코스피 200 구성종목의 상위 분류 지도"}).waitFor();
    assert.deepEqual(await breadth(h), [0,1,1]);
    const tech=h.locator(".heat-list button[data-sector='정보기술']");
    assert.match(await tech.innerText(),/2\/2.*\+0\.63%/s);
    await tech.focus();
    await p.keyboard.press("Enter");
    await focused(p,h.getByRole("button",{name:/전체 상위 분류/}));
    assert.match(await h.locator(".heat-index-list").innerText(),/9SYN01 · 반도체 장비/s);
    assert.match(await h.locator(".heat-index-list").innerText(),/9SYN03 · 정밀 계측/s);
    const chart=h.locator(".heat-index-list li button").filter({hasText:"9SYN01"});
    await chart.focus(); await p.keyboard.press("Enter");
    await focused(p,p.locator(".heat-return"));
    await p.locator(".chart-host canvas").first().waitFor();
    await p.locator(".heat-return").click(); await focused(p,chart);
    await p.keyboard.press("Escape"); await focused(p,tech);
    await h.locator(".heat-index-basis summary").click();
    assert.match(await h.locator(".heat-index-basis details").innerText(),/상위 분류.*합성 분류 출처.*세부 업종/s);
  }, {mutate(f) {
    const raw=ko(f);
    raw.grouping={provider:"합성 분류 출처",source_url:"https://example.invalid/hierarchy",
      taxonomy:"합성 상위 산업",effective_date:"2026-12-10"};
    raw.rows[2].sector=raw.sector_summary[2].sector="정밀 계측";
    raw.rows[2].sector_group=raw.sector_summary[2].sector_group="정보기술";
    raw.group_summary=[
      {sector_group:"정보기술",eligible:2,excluded:0,counts:{down:0,flat:1,up:1},change_pct:0.625},
      {sector_group:"금융",eligible:0,excluded:2,counts:{down:0,flat:0,up:0},change_pct:null},
    ];
  }}));

test("투자 분류는 공식 원명·코드 검색과 종목 차트, 기존 분모 및 키보드 위치를 보존한다", {timeout:90_000}, () =>
  setup(async (p,h) => {
    await group(h, "코스피 200").click();
    await h.getByRole("group", { name:"코스피 200 구성종목의 투자 분류 지도" }).waitFor();
    assert.deepEqual(await breadth(h), [0,1,1]);
    assert.match(await h.locator(".heat-index-basis").innerText(),/합성 투자산업 분류.*구성·분류·시세 출처/s);
    const tech=h.locator(".heat-list button[data-sector='첨단 제조']");
    await tech.focus(); await p.keyboard.press("Enter");
    await focused(p,h.getByRole("button",{name:/전체 투자 분류/}));
    assert.match(await h.locator(".heat-index-list").innerText(),/광학 장비.*공식 업종: Fictional Official Instruments and Industrial Optical Equipment \(X041\)/s);
    const optics = h.locator(".nested-sector[data-sector='광학 장비']");
    await optics.focus(); await p.keyboard.press("Enter");
    await focused(p, h.locator(".heat-detail button"));
    assert.equal(await h.locator(".nested-stock").count(), 1);
    assert.deepEqual(await breadth(h), [0,0,1]);
    await p.keyboard.press("Escape"); await focused(p, optics);
    assert.deepEqual(await breadth(h), [0,1,1]);
    await h.getByRole("searchbox").fill("X041");
    assert.equal(await h.locator(".heat-index-list button").count(),1);
    const instrument = h.locator(".heat-index-list li button").filter({hasText:"9SYN01"});
    await instrument.focus(); await p.keyboard.press("Enter");
    await focused(p,p.locator(".heat-return"));
    await p.locator(".chart-host canvas").first().waitFor();
    assert.match(await p.locator(".stage .selected-quote").innerText(),/9SYN01\.KS/);
    await p.locator(".heat-return").click(); await focused(p,instrument);
    await p.keyboard.press("Escape"); await focused(p,tech);
    await h.locator(".heat-list button[data-sector='보험 서비스']").click();
    assert.match(await h.locator(".heat-sample").innerText(),/유효 0\/2 · 시세 누락 2/);
    assert.equal(await h.locator(".heat-index-list").getByText("시세 없음", {exact:true}).count(),2);
    assert.match(await h.locator(".heat-index-list").innerText(),/공식 업종: Fictional Official Property Insurance · 합성 공식 출처/);
    for (const theme of palettes) {
      await p.evaluate(id=>{document.documentElement.dataset.palette=id;},theme);
      assert.ok(await h.evaluate(e=>e.scrollWidth<=e.clientWidth+1),theme);
    }
  }, {width:320,mutate(wire) { addInvestmentExample(ko(wire)); }}));

test("근거 일부가 빠진 투자 분류는 공식 섹터·시세·전체 분모를 그대로 남긴다", {timeout:90_000}, () =>
  setup(async (p,h) => {
    await group(h, "코스피 200").click();
    await h.getByText("투자 분류 근거가 불완전해 기존 분류를 표시합니다.",{exact:true}).waitFor();
    assert.equal(await h.getByText("합성 투자산업 분류",{exact:true}).count(),0);
    assert.match(await h.locator(".heat-index-basis").innerText(),/구성증권 4개.*시세 집계 2개.*시세 누락 2개/s);
    assert.deepEqual(await breadth(h), [0,1,1]);
    assert.ok(await h.locator(".heat-list button[data-sector='반도체 장비']").count());
    assert.equal(await h.locator(".heat-list button[data-sector='첨단 제조']").count(),0);
  }, {mutate(wire) { const point=addInvestmentExample(ko(wire)); delete point.rows[1].official_sector; }}));
