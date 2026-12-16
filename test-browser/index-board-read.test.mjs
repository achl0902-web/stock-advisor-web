import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { addIndexPreview, indexBoardFiles, indexDemoTime } from "../test/fixtures/index-preview.mjs";

const fixture = JSON.parse(readFileSync(new URL("../test/fixtures/index-heat-wire.json", import.meta.url)));
const profile = { owner: "synthetic", repo: "synthetic", enabled: true };

async function stage(options, work) {
  const server = await serveDemo(), origin = new URL(server.url).origin, browser = await launchBrowser();
  try {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true,
      hasTouch: true, reducedMotion: "reduce" });
    if (options.pref) await c.addInitScript(pref => localStorage.setItem("sa:index-heatmap:v1", JSON.stringify(pref)), options.pref);
    const io = await mockProduction(c, origin, { expanded: true, f3History: true, fixedTime: indexDemoTime,
      repoPrivate: options.repoPrivate, share: options.family, connected: !options.family, configureBoard(board) {
        const snap = addIndexPreview(board, fixture);
        if (!options.inline) indexBoardFiles(board, options.expiry);
        if (options.onlyUS) delete board["index-heatmap-kr.json"];
        if (options.badFile) board["index-heatmap-us.json"] = "not valid JSON";
      } });
    const fixedRepo = "https://api.github.com/repos/achl0902-web/stock-advisor", familyReads = [];
    if (options.family) await c.route(fixedRepo, route => {
      const headers = { "access-control-allow-origin": origin,
        "access-control-allow-headers": "authorization,accept", "access-control-allow-methods": "GET,OPTIONS" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      assert.equal(route.request().method(), "GET");
      assert.equal(route.request().headers().authorization, "Bearer SHARE_CANARY_TOKEN");
      familyReads.push(route.request().url());
      return route.fulfill({ status: 404, headers });
    });
    const p = await c.newPage(), errors = [];
    p.on("pageerror", error => errors.push(error.message));
    p.setDefaultTimeout(12000);
    if (options.appClock) await p.clock.install({ time: new Date(indexDemoTime) });
    else await p.clock.setFixedTime(new Date(indexDemoTime));
    const reads = () => io.seen.filter(q => q.method === "GET" && (q.path === "/repos/synthetic/synthetic"
      || q.path.startsWith("git/blobs/") && io.feedBlobs.includes(q.path.slice(10)))).map(q => q.path);
    const enterHeat = async () => {
      await p.getByRole("tab", { name: "히트맵" }).click();
      await p.locator(".heat").waitFor();
    };
    await work({ p, origin, io, reads, enterHeat });
    assert.ok(familyReads.every(url => url === fixedRepo));
    assert.ok(familyReads.length <= (options.family ? 1 : 0));
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
    assert.ok(io.seen.every(r => ["GET", "OPTIONS"].includes(r.method)));
  } finally { await browser.close(); await server.close(); }
}
const indexGroup = p => p.getByRole("group", { name: "지수 선택", exact: true });
const choose = (p, label) => indexGroup(p).getByRole("button", {name:label,exact:true}).click();
const state = (p, phase) => p.locator(`.heat-index-canvas[data-state="${phase}"]`).waitFor();
const settled = p => p.waitForLoadState("networkidle");

async function noData(p) {
  assert.equal(await p.getByRole("heading",{name:"시장 히트맵",exact:true}).count(),1);
  assert.deepEqual(await indexGroup(p).locator("button").allTextContents(),["코스피 200","코스닥 150","S&P 500","나스닥 100"]);
  assert.equal(await p.locator(".heat").getByRole("button",{name:/주요 종목|종목별|섹터별/}).count(),0);
  assert.deepEqual(await p.locator(".heat-counts b").allTextContents(),["—","—","—"]);
  assert.equal(await p.locator(".nested-stock, .heat-rail i, .market-heat-summary time").count(),0);
}

test("자산과 시장 첫 화면에는 지수 파일 요청 없음; 히트맵을 연 지역만 사설 파일을 읽는다", { timeout: 60000 }, () =>
  stage({ pref: profile }, async ({ p, origin, io, reads, enterHeat }) => {
    await p.goto(origin + "/log.html#/assets");
    await p.locator(".period-dock .slider").waitFor();
    await settled(p);
    assert.deepEqual(reads(), []);
    await p.locator('#tabbar a[data-tab="sise"]').click();
    await p.locator(".stage").waitFor();
    await settled(p);
    assert.deepEqual(reads(), []);
    await enterHeat();
    const [us, kr]=io.feedBlobs, repo="/repos/synthetic/synthetic";
    await state(p,"ready");
    assert.deepEqual(reads(),[repo,"git/blobs/"+kr],"private repo check and selected KR blob only");
    await choose(p,"코스닥 150");
    await state(p,"ready");
    assert.deepEqual(reads(),[repo,"git/blobs/"+kr],"other KR index reuses its market file");
    await choose(p,"S&P 500");
    await state(p,"ready");
    assert.deepEqual(reads(),[repo,"git/blobs/"+kr,"git/blobs/"+us],"only the newly chosen US blob");
    await p.locator('#tabbar a[data-tab="assets"]').click();
    await p.locator(".period-dock .slider").waitFor();
    assert.equal(reads().length,3);
  }));

test("비활성·다른 저장소·인라인 삽입·공개 저장소·가족·손상 파일은 같은 화면에 집계를 보류", { timeout: 90000 }, async () => {
  for (const [options, expected] of [
    [{}, 0],
    [{ pref: { ...profile, repo: "another" } }, 0],
    [{ pref: profile, inline: true }, 0],
    [{ pref: profile, repoPrivate: false }, 1],
    [{ pref: profile, family: true }, 0],
    [{ pref: profile, badFile: true, onlyUS: true }, 2],
  ]) {
    await stage(options, async ({ p, origin, io, reads, enterHeat }) => {
      await p.goto(origin + (options.family ? "/index.html?view=family#market" : "/log.html#/market"));
      const done = expected ? p.waitForResponse(r => r.request().method() === "GET"
        && (options.badFile ? io.feedBlobs.some(sha => r.url().endsWith("/git/blobs/" + sha))
          : r.url() === "https://api.github.com/repos/synthetic/synthetic")) : null;
      await enterHeat();
      if (options.badFile) await choose(p,"S&P 500");
      await done;
      await settled(p);
      await p.locator(".heat-map-empty").waitFor();
      await noData(p);
      assert.equal(reads().length, expected);
    });
  }
});

test("만료 시 성공했던 집계도 숨기고 동일 파일을 자동 재요청하지 않는다", { timeout: 60000 }, () =>
  stage({ pref: profile, onlyUS: true, appClock: true, expiry: { US: "2026-12-16T03:01:00Z" } },
    async ({ p, origin, reads, enterHeat }) => {
      await p.goto(origin + "/log.html#/market");
      await enterHeat();
      await choose(p,"S&P 500");
      await state(p,"ready");
      const before = reads();
      assert.equal(before.length, 2);
      await p.clock.fastForward(61_000);
      await state(p,"expired");
      await noData(p);
      assert.equal(await indexGroup(p).getByRole("button",{name:"S&P 500",exact:true}).getAttribute("aria-pressed"),"true");
      assert.deepEqual(reads(), before);
    }));

test("다른 보드 커밋의 늦은 관측을 새 시세로 승격하거나 예전 집계를 그대로 두지 않는다", { timeout: 60000 }, () =>
  stage({ pref: profile, onlyUS: true }, async ({ p, origin, io, reads, enterHeat }) => {
    await p.goto(origin + "/log.html#/market");
    await enterHeat();
    await choose(p,"S&P 500");
    await state(p,"ready");
    const info=p.locator(".heat").getByRole("button",{name:"히트맵 정보"});
    await info.click();
    assert.match(await p.locator(".heat-index-basis").innerText(), /2026-12-15 16:00 ET/);
    assert.equal(reads().length, 2);
    await p.locator('#tabbar a[data-tab="assets"]').click();
    await p.locator(".period-dock .slider").waitFor();
    io.reviseBoard(board => {
      for (const row of Object.values(board["index-heatmap-us.json"].indexes)) {
        row.as_of = "2026-12-14T21:00:00Z";
        row.trade_date = "2026-12-14";
        row.previous_trade_date = "2026-12-11";
      }
    });
    const newSha = io.feedBlobs.at(-1);
    const response = p.waitForResponse(r => r.request().method() === "GET" && r.url().endsWith("/git/blobs/" + newSha));
    await p.locator('#tabbar a[data-tab="sise"]').click();
    await response;
    await p.locator(".heat-map-empty").waitFor();
    await noData(p);
    assert.equal(reads().length, 4);
    if (await info.getAttribute("aria-expanded") === "false") await info.click();
    assert.doesNotMatch(await p.locator(".heat-index-basis").innerText(), /2026-12-1[45]|정규장 마감 검증/);
  }));
