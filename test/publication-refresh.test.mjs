import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readBoardPair, createPublicationRefresh } from "../assets/publication.js";

const TOKEN = "synthetic-not-a-credential";
const sha = text => createHash("sha1").update(text).digest("hex");
const DATA = "/repos/achl0902-web/stock-advisor-data";
const WORKFLOW = "/repos/achl0902-web/stock-advisor-runner/actions/workflows/publish.yml";

function board(asof) {
  const minute = new Date(Math.floor(Date.parse(asof) / 60_000) * 60_000).toISOString();
  return {
    "market--snapshot.json": { asof, history_asof: asof, history_source_asof: asof, quality: "ok", errors: [], stale_quotes: [] },
    "networth--history.json": { asof: minute, missing: [], t: ["2026-12-18"], v: { main: [1] } },
  };
}
function heat(market, collected_at) {
  const ids = market === "KR" ? ["kospi200", "kosdaq150"] : ["sp500", "nasdaq100"];
  return { schema: 3, market, collected_at, trade_date: "2026-12-18", session: "open",
    indexes: Object.fromEntries(ids.map(id => [id, { members: ["a"] }])), securities: { a: { sym: "A", name: "A" } } };
}
const heatTree = (kr, us) => ({ "heatmap-kr.json": heat("KR", kr), "heatmap-us.json": heat("US", us) });

// A fake GitHub holding the two data branches and the runner's runs.
function github({ runs = [], failBlobOnce = null, receipt = 200, stuck = 0, jobs = 0 } = {}) {
  const blobs = new Map(), trees = new Map(), heads = {}, calls = [];
  const commit = (branch, files) => {
    const rows = Object.entries(files).map(([path, doc]) => {
      const text = JSON.stringify(doc), id = sha(path + text);
      blobs.set(id, text);
      return { path, type: "blob", sha: id };
    });
    heads[branch] = sha(branch + JSON.stringify(rows));
    trees.set(heads[branch], rows);
  };
  commit("board-data", board("2026-12-18T01:00:00Z"));
  commit("market-heatmap", heatTree("2026-12-18T01:00:00Z", "2026-12-17T21:00:00Z"));
  let failing = failBlobOnce, sent = 0;
  const publish = () => {
    commit("board-data", board("2026-12-18T01:05:00Z"));
    commit("market-heatmap", heatTree("2026-12-18T01:05:00Z", "2026-12-18T01:05:00Z"));
    if (failing) failing = trees.get(heads["market-heatmap"]).find(r => r.path === failing).sha;
  };
  const json = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  globalThis.fetch = async (url, { method = "GET" } = {}) => {
    const path = url.replace("https://api.github.com", "");
    calls.push(`${method} ${path}`);
    let m;
    if ((m = /^\/repos\/achl0902-web\/stock-advisor-data\/branches\/(.+)$/.exec(path))) return json(200, { commit: { sha: heads[m[1]] } });
    if (path.startsWith(DATA + "/git/trees/")) {
      const name = path.split("/").pop(), id = heads[name] ?? name; // 브랜치 이름으로 물으면 그 커밋 sha로 답한다
      return json(200, { sha: id, tree: trees.get(id) });
    }
    if (path.startsWith(DATA + "/git/blobs/")) {
      const id = path.split("/").pop();
      if (id === failing) { failing = null; return json(502, {}); }
      return new Response(blobs.get(id), { status: 200 });
    }
    if (path === WORKFLOW + "/runs?per_page=10") return json(200, { workflow_runs: runs });
    if (path === WORKFLOW + "/dispatches") return json(receipt, { workflow_run_id: 7 + sent++ });
    if (/\/actions\/runs\/\d+\/jobs$/.test(path)) return json(200, { total_count: jobs });
    if (/\/actions\/runs\/\d+$/.test(path)) {
      const id = +path.split("/").pop();
      return json(200, { id, status: id < 7 + stuck ? "queued" : "in_progress" });
    }
    return json(404, {});
  };
  return { calls, publish };
}

async function refresh(gh, { publishAt = 2, attempts = 8 } = {}) {
  globalThis.localStorage = { getItem: () => JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token: TOKEN }) };
  let ticks = 0;
  const job = createPublicationRefresh({ sleep: async () => { if (++ticks === publishAt) gh.publish(); }, attempts, kind: "owner" });
  let last = {};
  job.subscribe(status => { last = status; });
  await job.start({ token: TOKEN });
  return Object.fromEntries(Object.entries(last).map(([k, v]) => [k, v.state]));
}
const posts = gh => gh.calls.filter(c => c.startsWith("POST")).length;

test("다른 기기에서 시작한 refresh가 진행 중이면 새로 요청하지 않고 합류한다", async () => {
  const gh = github({ runs: [{ id: 42, status: "in_progress", display_title: "publish refresh" }] });
  assert.deepEqual(await refresh(gh), { board: "done", KR: "done", US: "done" });
  assert.equal(posts(gh), 0);
  assert.ok(gh.calls.includes("GET /repos/achl0902-web/stock-advisor-runner/actions/runs/42"));
});

test("refresh가 아닌 실행(지수 구성 갱신)에는 합류하지 않고 한 번 요청한다", async () => {
  const gh = github({ runs: [{ id: 41, status: "in_progress", display_title: "publish universe" }] });
  assert.deepEqual(await refresh(gh), { board: "done", KR: "done", US: "done" });
  assert.equal(posts(gh), 1);
});

test("GitHub이 작업을 만들지 않은 요청은 다시 보내고 새 실행을 따라간다", async () => {
  const gh = github({ stuck: 1 });
  assert.deepEqual(await refresh(gh, { publishAt: 14, attempts: 20 }), { board: "done", KR: "done", US: "done" });
  assert.equal(posts(gh), 2);
  assert.ok(gh.calls.includes("GET /repos/achl0902-web/stock-advisor-runner/actions/runs/8"));
});

test("작업이 만들어져 차례를 기다리는 요청은 다시 보내지 않는다", async () => {
  const gh = github({ stuck: 1, jobs: 1 });
  await refresh(gh, { publishAt: 14, attempts: 20 });
  assert.equal(posts(gh), 1);
});

test("계속 작업이 생기지 않아도 다시 보내기는 두 번까지다", async () => {
  const gh = github({ stuck: 9 });
  await refresh(gh, { publishAt: 99, attempts: 40 });
  assert.equal(posts(gh), 3);
});

test("히트맵 파일을 한 번 못 읽어도 같은 게시 커밋을 다시 읽어 완료한다", async () => {
  const gh = github({ failBlobOnce: "heatmap-kr.json" });
  assert.deepEqual(await refresh(gh), { board: "done", KR: "done", US: "done" });
  assert.equal(posts(gh), 1);
});

test("실행 ID 없는 접수는 게시 대기이고 이미 진행 중인 요청을 중복 실행하지 않는다", async () => {
  const gh = github({receipt:204});
  globalThis.localStorage = { getItem: () => JSON.stringify({ owner:"achl0902-web", repo:"stock-advisor", token:TOKEN }) };
  let publish;
  const waiting = new Promise(resolve => { publish = resolve; });
  const job = createPublicationRefresh({sleep:async()=>{ await waiting; gh.publish(); }, attempts:2, kind:"owner"});
  let pending, ready;
  const waitingSignal = new Promise(resolve=>{ ready=resolve; });
  const observations=[];
  job.subscribe((status, docs, phase)=>{
    observations.push({phase, board:status.board?.state, published:!!docs.board});
    if (phase==="waiting") { pending=status.board?.state; ready(); }
  });
  const first = job.start({token:TOKEN});
  const second = job.start({token:TOKEN});
  assert.equal(first,second);
  try {
    await waitingSignal;
    assert.equal(pending,"pending");
    assert.equal(job.busy,true);
    assert.ok(observations.some(x=>x.phase==="requesting" && !x.published));
    assert.equal(observations.some(x=>x.published),false);
    assert.equal(posts(gh),1);
    assert.equal(gh.calls.some(x=>/GET .*\/actions\/runs\/\d+$/.test(x)),false);
  } finally { publish(); await first; }
  assert.equal(job.busy,false);
  assert.deepEqual(observations.at(-1),{phase:"waiting",board:"done",published:true});
});

test("같은 게시는 연결마다 한 번만 받고, 동시에 물으면 함께 기다린다", async () => {
  const gh = github(), use = token => { globalThis.localStorage = { getItem: () => JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token }) }; };
  const count = async run => { const from = gh.calls.length; const out = await run(); return [out, gh.calls.slice(from).map(c => c.split("/git/")[1]?.split("/")[0] ?? c)]; };
  use("link-a");
  const [[one, two], first] = await count(() => Promise.all([readBoardPair("link-a"), readBoardPair("link-a")]));
  assert.equal(one, two);
  assert.deepEqual(first, ["trees", "trees", "blobs", "blobs"]);
  const [again, repeat] = await count(() => readBoardPair("link-a"));
  assert.equal(again, one);
  assert.deepEqual(repeat, ["trees"]);
  gh.publish();
  const [next, renewed] = await count(() => readBoardPair("link-a"));
  assert.ok(Date.parse(next.snapshot.asof) > Date.parse(one.snapshot.asof));
  assert.deepEqual(renewed, ["trees", "blobs", "blobs"]);
  use("link-b");
  const [, other] = await count(() => readBoardPair("link-b"));
  assert.deepEqual(other, ["trees", "blobs", "blobs"], "연결이 바뀌면 이전 연결로 읽은 것을 쓰지 않는다");
});

test("읽다가 끊긴 게시는 남기지 않고 다음에 다시 받는다", async () => {
  github();
  const online = globalThis.fetch;
  globalThis.localStorage = { getItem: () => JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token: "link-c" }) };
  globalThis.fetch = (url, options) => url.includes("/git/blobs/") ? Promise.reject(Error("끊김")) : online(url, options);
  await assert.rejects(readBoardPair("link-c"));
  globalThis.fetch = online;
  assert.ok((await readBoardPair("link-c")).snapshot);
});
