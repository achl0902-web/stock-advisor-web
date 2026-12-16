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
    assert.deepEqual(errors, []);
    assert.deepEqual(io.unexpected, []);
    assert.ok(io.seen.every(r => ["GET", "OPTIONS"].includes(r.method)));
  } finally { await browser.close(); await server.close(); }
}
const indexGroup = p => p.getByRole("group", { name: "지수 선택", exact: true });
async function settled(p) { await p.waitForLoadState("networkidle"); }

test("자산과 시장 첫 화면에는 지수 파일 요청 없음; 히트맵을 연 지역만 사설 파일을 읽는다", { timeout: 60000 }, () =>
  stage({ pref: profile }, async ({ p, origin, reads, enterHeat }) => {
    await p.goto(origin + "/log.html#/assets");
    await p.locator(".period-dock .slider").waitFor();
    await settled(p);
    assert.deepEqual(reads(), []);
    await p.locator('#tabbar a[data-tab="sise"]').click();
    await p.locator(".stage").waitFor();
    await settled(p);
    assert.deepEqual(reads(), []);
    await enterHeat();
    const group = indexGroup(p);
    await group.waitFor();
    assert.equal(reads().length, 2, "one private repo check and one US blob");
    await group.getByRole("button", { name: "S&P 500", exact: true }).click();
    assert.equal(reads().length, 2);
    await group.getByRole("button", { name: "코스피 200", exact: true }).click();
    await p.getByText("정규장 장중 관측", { exact: true }).waitFor();
    assert.equal(reads().length, 3, "one KR blob only after selection");
    await p.locator('#tabbar a[data-tab="assets"]').click();
    await p.locator(".period-dock .slider").waitFor();
    assert.equal(reads().length, 3);
  }));

test("비활성·다른 저장소·인라인 삽입·공개 저장소·가족·손상 파일은 기존 표본 유지", { timeout: 90000 }, async () => {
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
      await done;
      await settled(p);
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      // The inactive candidate must continue to show the separately labelled stock sample.
      assert.equal(await indexGroup(p).count(), 0);
      assert.equal(await p.getByRole("button", { name: "코스피 주요 종목" }).count(), 1);
      assert.equal(reads().length, expected);
    });
  }
});

test("만료 시 성공했던 집계도 숨기고 동일 파일을 자동 재요청하지 않는다", { timeout: 60000 }, () =>
  stage({ pref: profile, onlyUS: true, appClock: true, expiry: { US: "2026-12-16T03:01:00Z" } },
    async ({ p, origin, reads, enterHeat }) => {
      await p.goto(origin + "/log.html#/market");
      await enterHeat();
      await indexGroup(p).waitFor();
      const before = reads();
      assert.equal(before.length, 2);
      await p.clock.fastForward(61_000);
      await indexGroup(p).waitFor({ state: "hidden" });
      await p.getByRole("button", { name: "코스피 주요 종목" }).waitFor();
      assert.deepEqual(reads(), before);
    }));


test("다른 보드 커밋의 늦은 관측을 새 시세로 승격하거나 예전 집계를 그대로 두지 않는다", { timeout: 60000 }, () =>
  stage({ pref: profile, onlyUS: true }, async ({ p, origin, io, reads, enterHeat }) => {
    await p.goto(origin + "/log.html#/market");
    await enterHeat();
    await indexGroup(p).waitFor();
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
    await indexGroup(p).waitFor({ state: "hidden" });
    await p.getByRole("button", { name: "코스피 주요 종목" }).waitFor();
    assert.equal(reads().length, 4);
    assert.equal(await p.locator(".heat-index-basis").count(), 0);
  }));
