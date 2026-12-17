import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { GithubBoard } from "../src/github-board.js";
import { dispatchId, inspectRun } from "../src/collection-status.js";

// Synthetic metadata only; timestamps alone are not evidence that a runner started.
const cfg = { owner: "fixture", repo: "fixture", token: "synthetic" };
const run = {
  id: 18, run_attempt: 1, head_sha: "a".repeat(40), head_branch: "main",
  path: ".github/workflows/board.yml", event: "workflow_dispatch", status: "completed", conclusion: "failure",
};
const job = {
  name: "snapshot", run_id: run.id, run_attempt: 1, head_sha: run.head_sha, head_branch: "main",
  status: "completed", conclusion: "failure", runner_id: 0, runner_name: "", steps: [],
  started_at: "2026-09-04T18:00:00Z", completed_at: "2026-09-04T18:00:09Z",
};
const status = (change = {}, changeJob = {}, options = {}, count = 1) => inspectRun({
  cfg, req: async path => path.endsWith("/jobs")
    ? { total_count: count, jobs: [{ ...job, ...changeJob }] } : { ...run, ...change },
}, 18, options);

test("dispatch receipt must be an exact positive run ID, not a reusable workflow ID or URL", () => {
  for (const value of [null, undefined, { id: 18 }, { workflow_run_id: "18" }, { workflow_run_id: 0 },
    { workflow_run_id: 1.2 }, { workflow_run_id: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.equal(dispatchId(value), null);
  }
  assert.equal(dispatchId({ workflow_run_id: 18 }), 18);
});

test("only a matching runnerless job is attributed; no duration, billing or last-run heuristic", async () => {
  const result = await status();
  assert.equal(result.collectionKind, "runner");
  assert.doesNotMatch(result.message, /한도|결제|예산/);
  for (const change of [
    { id: 19 }, { head_branch: "feature" }, { event: "push" }, { status: "queued" },
    { status: "in_progress" }, { conclusion: "success" }, { conclusion: "cancelled" },
    { path: ".github/workflows/another.yml" },
  ]) assert.equal((await status(change))?.collectionKind, undefined);
  for (const change of [
    { run_attempt: 2 }, { run_id: 19 }, { name: "run" }, { head_branch: "feature" },
    { head_sha: "b".repeat(40) }, { runner_id: 123 }, { runner_name: "host" },
    { runner_id: null }, { steps: null }, { steps: undefined }, { status: "in_progress" },
  ]) assert.equal((await status({}, change)).collectionKind, "failed");
  assert.equal((await status({}, {}, {}, 2)).collectionKind, "failed");
  const step = { name: "fetch", conclusion: "failure" };
  assert.equal((await status({}, { steps: [step] })).collectionKind, "execution");
  step.name = "시세 데이터 품질 게이트(게시 후)";
  assert.equal((await status({}, { steps: [step] })).collectionKind, "quality");
});

test("market identity, workflow and job name are checked separately", async () => {
  for (const market of ["KR", "US"]) {
    const update = { path: ".github/workflows/market-heatmap.yml", display_title: "market heatmap " + market.toLowerCase() };
    assert.equal((await status(update, { name: "run" }, { market })).collectionKind, "runner");
    assert.equal((await status(update, {}, { market })).collectionKind, "failed");
    assert.equal(await status(update, { name: "run" }, { market: market === "KR" ? "US" : "KR" }), null);
  }
});

function setup() {
  let time = 0;
  const board = new GithubBoard(cfg, { now: () => time, sleep: async ms => { time += ms; await flush(); } });
  board.head = "original";
  board.json = async () => ({ asof: board.head === "updated" ? "2026-09-04T18:00:42Z" : "2026-09-04T18:00:01Z" });
  board.refresh = async sha => { board.head = sha; return true; };
  board.collecting = async () => false;
  const trace = { posts: 0, heads: 0, probes: 0, jobs: 0, newAt: Infinity };
  board.req = async path => {
    if (path.endsWith("/dispatches")) { trace.posts++; return { workflow_run_id: 18 }; }
    if (path.endsWith("/branches/board-data")) {
      return { commit: { sha: ++trace.heads >= trace.newAt ? "updated" : "original" } };
    }
    if (path.endsWith("/actions/runs/18")) { trace.probes++; return trace.probe ? trace.probe() : run; }
    if (path.endsWith("/actions/runs/18/jobs")) { trace.jobs++; return { total_count: 1, jobs: [job] }; }
    throw Error("unexpected route: " + path);
  };
  return { board, trace };
}

test("failed dispatch is not retried, old data retained, next request can recover", async () => {
  const { board, trace } = setup();
  const request = board.collect(() => {});
  assert.equal(board.collect(() => {}), request);
  await assert.rejects(request, { collectionKind: "runner" });
  assert.equal(board.now(), 6000);
  assert.equal(board.head, "original");
  assert.equal(trace.posts, 1);
  assert.equal(trace.heads, 2);
  assert.equal(trace.jobs, 1);
  trace.probe = () => ({ ...run, conclusion: "success" });
  trace.newAt = 6;
  assert.equal(await board.collect(() => {}), true);
  assert.equal(board.head, "updated");
  assert.equal(trace.posts, 2);
  assert.equal(trace.heads, 6);
  assert.equal(trace.jobs, 1);
});

test("publication wins even when an optional run lookup never resolves, fails or reports failure", async () => {
  for (const probe of [() => new Promise(() => {}), () => { throw Error("timeout"); }, () => run]) {
    const { board, trace } = setup();
    trace.newAt = 2;
    trace.probe = probe;
    assert.equal(await board.collect(() => {}), true);
    assert.equal(board.now(), 6000);
    assert.equal(trace.heads, 2);
    assert.equal(trace.posts, 1);
  }
});

test("heatmap dispatch version, legacy 204 and owner-only allowlist", async t => {
  const board = new GithubBoard(cfg, { sleep: async () => {} });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    if (calls.length === 1) return new Response(null, { status: 204 });
    if (url.endsWith("/dispatches")) return Response.json({ workflow_run_id: 18 });
    if (url.endsWith("/actions/runs/18")) return Response.json({
      ...run, path: ".github/workflows/market-heatmap.yml", display_title: "market heatmap us",
    });
    if (url.endsWith("/actions/runs/18/jobs")) return Response.json({ total_count: 1, jobs: [{ ...job, name: "run" }] });
    throw Error("unexpected path");
  });
  assert.equal(await new GithubBoard({ ...cfg, share: true }).requestMarketHeatmap("KR"), false);
  assert.equal(await board.requestMarketHeatmap("__proto__"), false);
  assert.equal(await board.requestMarketHeatmap("KR"), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers["X-GitHub-Api-Version"], "2026-03-10");
  assert.deepEqual(JSON.parse(calls[0].body), { ref: "main", inputs: { target: "kr" } });
  await assert.rejects(board.requestMarketHeatmap("US"), { collectionKind: "runner" });
  assert.equal(calls.length, 4);
  assert.equal(calls.filter(c => c.method === "POST").length, 2);
});
