import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser, serveDemo } from "./helpers/browser.mjs";
import { mockProduction } from "./helpers/mock-production.mjs";
import { marketWires } from "../test/fixtures/market-heatmap.mjs";

const NOW = "2026-12-17T01:00:00Z";
const BEFORE = "2026-12-17T00:45:00Z";
const RUN = 4321, SHA = "f".repeat(40);
const FORMAT = "2026-03-10";
const statusTexts = /실행기.*배정|배정.*실행기/;

async function setup(fn, { family = false, automatic = false, publish = false } = {}) {
  const server = await serveDemo(), browser = await launchBrowser(), origin = new URL(server.url).origin;
  try {
    const context = await browser.newContext({ viewport: { width:390, height:844 }, isMobile:true, hasTouch:true, reducedMotion:"reduce" });
    const wires = marketWires({ kr: {
      tradeDate:"2026-12-17", session:"open", collectedAt: automatic ? BEFORE : "2026-12-17T00:59:00Z",
    } });
    const io = await mockProduction(context, origin, { expanded:true, fullRoutes:true, f3History:true, f3Orders:true,
      fixedTime:NOW, share:family, connected:!family, marketHeatmap:wires });
    const actions = [], unknown = [], external = [], page = await context.newPage();
    const c = { "access-control-allow-origin":origin, "access-control-allow-methods":"GET, POST, OPTIONS",
      "access-control-allow-headers":"Authorization, Accept, Content-Type, X-GitHub-Api-Version" };
    page.on("pageerror", e => unknown.push(e.message));
    page.setDefaultTimeout(12_000);
    await page.clock.setFixedTime(new Date(NOW));
    await context.route("https://api.github.com/**", async route => {
      const req = route.request(), url = new URL(req.url()), method = req.method();
      const reply = (json, status = 200) => route.fulfill({ status, json, headers:c });
      const workflow = automatic ? "market-heatmap.yml" : "board.yml";
      if (method === "OPTIONS") return route.fulfill({ status:204, headers:c });
      if (method === "POST" && url.pathname.endsWith("/actions/workflows/" + workflow + "/dispatches")) {
        actions.push({ method, path:url.pathname, version:req.headers()["x-github-api-version"], data:req.postDataJSON() });
        if (publish) io.reviseBoard(board => {
          const snap = board["market--snapshot.json"];
          snap.asof = new Date(Date.parse(NOW) + 1000).toISOString();
          snap.watch[0].last = 171;
          snap.macro[0].last = 1321;
          snap.history_source_asof = NOW; // the history job did not complete yet
          snap.history_asof = NOW;
        });
        return reply({ workflow_run_id:RUN, run_url:"https://api.github.com/repos/synthetic/synthetic/actions/runs/"+RUN });
      }
      if (method === "GET" && url.pathname.endsWith("/actions/runs/" + RUN)) {
        actions.push({ method, path:url.pathname });
        return reply({ id:RUN, path:".github/workflows/" + workflow, display_title: automatic ? "market heatmap kr" : "board",
          event:"workflow_dispatch", head_branch:"main", head_sha:SHA, run_attempt:1,
          status:"completed", conclusion:"failure" });
      }
      if (method === "GET" && url.pathname.endsWith("/actions/runs/" + RUN + "/jobs")) {
        actions.push({ method, path:url.pathname });
        return reply({ total_count:1, jobs:[{ name:automatic ? "run" : "snapshot", run_id:RUN, run_attempt:1,
          head_sha:SHA, head_branch:"main", status:"completed", conclusion:"failure", runner_id:0, runner_name:"", steps:[] }] });
      }
      if (url.pathname.includes("/codespaces")) external.push(url.pathname);
      return route.fallback();
    });
    await page.goto(origin + (family ? "/index.html?view=family#market" : "/log.html#/market"));
    await page.locator(".selected-price b").waitFor();
    await fn({ page, io, wires, actions });
    assert.deepEqual(unknown, []);
    assert.deepEqual(io.unexpected, []);
    assert.deepEqual(external, []);
  } finally { await browser.close(); await server.close(); }
}

test("시장 불러오기: 요청한 실행기가 미배정되면 기존 시세와 자산 화면을 유지한다", { timeout:45_000 }, () =>
  setup(async ({ page, io, actions }) => {
    const price = page.locator(".selected-price b"), savedPrice = await price.innerText();
    const refresh = page.getByRole("button", { name:"새로 불러오기", exact:true });
    await refresh.click();
    await page.locator(".shell > .alert").filter({ hasText:statusTexts }).waitFor();
    await refresh.waitFor();
    assert.match(await page.locator(".fresh-times > span").first().innerText(), /기존 데이터/);
    assert.equal(await price.innerText(), savedPrice);
    assert.deepEqual(actions.map(x=>x.method), ["POST","GET","GET"]);
    assert.equal(actions[0].version, FORMAT);
    assert.deepEqual(actions[0].data, { ref:"main" });
    assert.ok(actions[2].path.endsWith("/actions/runs/" + RUN + "/jobs"));
    await page.locator("#tabbar a[data-tab=assets]").click();
    const amount = page.locator(".asset-header [data-actual-total] [data-krw]");
    await amount.waitFor();
    const old = await amount.getAttribute("data-krw");
    await page.locator("#refresh").click(); // existing READ, not permission to collect
    await page.waitForFunction(() => !document.querySelector("#sync i.busy"));
    assert.equal(await amount.getAttribute("data-krw"), old);
    assert.equal(actions.filter(x=>x.method === "POST").length, 1);
    assert.equal(io.seen.filter(x=>x.method === "POST").length, 0);
  }));

test("시장 불러오기: 이력 전에 게시된 새 시세는 기다리지 않고 채택한다", { timeout:45_000 }, () =>
  setup(async ({ page, io, actions }) => {
    await page.locator(".w-row").filter({ hasText:/Synthetic A/ }).click();
    const price = page.locator(".selected-price b"), savedPrice = await price.innerText();
    const refresh = page.getByRole("button", { name:"새로 불러오기", exact:true });
    await refresh.click();
    await page.locator(".fresh-times").getByText(/이전 수집분/).waitFor();
    await refresh.waitFor();
    assert.notEqual(await price.innerText(), savedPrice);
    assert.match(await price.innerText(), /171/);
    assert.equal(await page.locator(".shell > .alert").filter({ hasText:statusTexts }).count(), 0);
    // An already published valid snapshot supersedes probing a runner.
    assert.deepEqual(actions.map(x=>x.method), ["POST"]);
    await page.locator("#tabbar a[data-tab=assets]").click();
    const amount = page.locator(".asset-header [data-actual-total] [data-krw]");
    await amount.waitFor();
    assert.equal(await amount.getAttribute("data-krw"), "231");
    assert.equal(io.seen.filter(x=>x.method === "POST").length, 0);
  }, { publish:true }));

test("히트맵: 실행기 오류는 그 시장에만 표시하고 새 게시를 받으면 지운다", { timeout:45_000 }, () =>
  setup(async ({ page, wires, actions }) => {
    await page.getByRole("tab", { name:"히트맵" }).click();
    const heat = page.locator(".heat-benchmarks");
    const first = heat.locator(".market-heat-summary time");
    const notice = heat.getByRole("status").filter({ hasText:statusTexts });
    await notice.waitFor();
    assert.equal(await first.getAttribute("datetime"), BEFORE.replace("Z",".000Z"));
    assert.match(await heat.locator(".heat-caption").first().innerText(), /최신 시세 아님/);
    assert.equal(await heat.locator(".heat-index-canvas").getAttribute("data-state"), "ready");
    await heat.getByRole("button", { name:"S&P 500", exact:true }).click();
    assert.equal(await notice.count(), 0);
    await heat.getByRole("button", { name:"코스피 200", exact:true }).click();
    await notice.waitFor();
    assert.deepEqual(actions.map(x=>x.method), ["POST","GET","GET"]);
    assert.deepEqual(actions[0].data, { ref:"main", inputs:{target:"kr"} });
    wires.KR = marketWires({ kr:{ collectedAt:"2026-12-17T00:59:00Z",
      tradeDate:"2026-12-17", session:"open" } }).KR;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await heat.locator('.market-heat-summary time[datetime="2026-12-17T00:59:00.000Z"]').waitFor();
    assert.equal(await notice.count(), 0);
    assert.equal(await heat.locator(".heat-caption").innerText(), "장중 · 09:59 KST 수집");
    assert.equal(actions.filter(x=>x.method === "POST").length, 1);
  }, { automatic:true }));

test("가족 보기: 기존 시세·히트맵만 읽고 작업이나 실행기 상태를 요청하지 않는다", { timeout:30_000 }, () =>
  setup(async ({ page, io, actions }) => {
    await page.getByRole("tab", { name:"히트맵" }).click();
    await page.locator('.heat-index-canvas[data-state="ready"]').waitFor();
    await page.getByRole("button", { name:"새로 불러오기", exact:true }).click();
    await page.getByText(/새 갱신 연결이 없어 기존 공유 데이터만/).waitFor();
    assert.match(await page.locator(".heat-caption").innerText(), /최신 시세 아님/);
    assert.deepEqual(actions, []);
    assert.ok(io.seen.every(x => ["GET","OPTIONS"].includes(x.method) && !x.path.includes("/actions/")));
  }, { family:true, automatic:true }));
