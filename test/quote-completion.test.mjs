import test from "node:test";
import assert from "node:assert/strict";
import { GithubBoard } from "../src/github-board.js";

function collector() {
  let ms = 0;
  const client = new GithubBoard({ owner: "test", repo: "test", token: "synthetic" },
    { now: () => ms, sleep: async seconds => { ms += seconds; } });
  client.head = "first";
  client.collecting = async () => false;
  return client;
}

test("자산 이력 커밋은 수집 완료가 아니며 새 시세 시각에만 완료한다", async () => {
  const client = collector();
  const stamps = {
    first: "2026-11-27T13:00:01+09:00",
    history: "2026-11-27T13:00:01+09:00",
    quote: "2026-11-27T13:00:42+09:00",
  };
  const commits = ["history", "quote"];
  let polls = 0, dispatches = 0;
  client.json = async () => ({ asof: stamps[client.head] });
  client.req = async path => {
    if (path.endsWith("/dispatches")) { dispatches++; return null; }
    if (path.endsWith("/branches/board-data")) {
      polls++;
      client.nextHead = commits.shift();
      return { commit: { sha: client.nextHead } };
    }
    throw Error(`예상하지 못한 요청: ${path}`);
  };
  client.refresh = async () => { client.head = client.nextHead; return true; };
  assert.equal(await client.collect(() => {}, 300000), true);
  assert.equal(polls, 2);
  assert.equal(dispatches, 1);
});

test("시세가 바뀌지 않으면 이력 커밋만으로 성공하지 않는다", async () => {
  const client = collector();
  client.collecting = async () => true;
  client.json = async () => ({ asof: "2026-11-27T13:00:01+09:00" });
  client.req = async path => {
    if (path.endsWith("/branches/board-data")) return { commit: { sha: "history" } };
    throw Error(`예상하지 못한 요청: ${path}`);
  };
  client.refresh = async () => { client.head = "history"; return true; };
  await assert.rejects(client.collect(() => {}, 5000),
    /수집이 5분 안에 끝나지 않았어요/);
});

function stagedBoard(heads) {
  const board = collector();
  const at = "2026-12-15T23:00:00Z";
  const stamps = { first: at, history: at, otherZone: "2026-12-16T08:00:00+09:00",
    older: "2026-12-15T22:00:00Z", missing: undefined, broken: "not-a-time", new: "2026-12-15T23:00:01Z" };
  const files = sha => [{ path:"market--snapshot.json", type:"blob", sha }];
  board.seed({ head:"first", files:files("first"), snapshot:{asof:at} });
  const calls = { branches:0, dispatch:0, trees:[], blobs:[] };
  board.req = async path => {
    const key = path.split("/").at(-1);
    if (path.endsWith("/dispatches")) { calls.dispatch++; return null; }
    if (path.endsWith("/branches/board-data")) {
      const sha = heads[Math.min(calls.branches++, heads.length-1)];
      return {commit:{sha}};
    }
    if (path.includes("/trees/")) { calls.trees.push(key); return {tree:files(key)}; }
    if (path.includes("/blobs/")) { calls.blobs.push(key); return JSON.stringify({asof:stamps[key]}); }
    throw Error("Unexpected request: "+path);
  };
  return {board,calls};
}

test("시세 완료: 관측한 커밋만 읽고 같은 시각·역행·손상은 새 수집이 아니다", async () => {
  const heads = ["first", "history", "otherZone", "older", "missing", "broken", "broken", "new"];
  const { board, calls } = stagedBoard(heads);
  assert.deepEqual(await Promise.all([board.collect(()=>{}), board.collect(()=>{})]), [true, true]);
  assert.equal(calls.dispatch, 1);
  assert.equal(calls.branches, heads.length);
  assert.deepEqual(calls.trees, ["history", "otherZone", "older", "missing", "broken", "new"]);
  assert.deepEqual(calls.blobs, calls.trees);
  assert.equal(board.head, "new");
});

test("실패·시간 초과: 이전 유효 시세 보존, 폴링 상한 및 다시 시도", async () => {
  const { board, calls } = stagedBoard(["older", "missing"]);
  await assert.rejects(board.collect(()=>{}), /5분/);
  assert.equal(board.head, "first");
  assert.equal((await board.json("market","snapshot")).asof, "2026-12-15T23:00:00Z");
  assert.equal(calls.branches, 100);
  await assert.rejects(board.collect(()=>{}, 1000), /5분/);
  assert.equal(calls.dispatch, 2);
});

test("작업 조회 실패·한도 초과 시 중복 수집을 요청하지 않고 권한 오류를 구분한다", async t => {
  const board = new GithubBoard({owner:"fixture",repo:"fixture",token:"synthetic"});
  const methods = [];
  let status = 403, remaining = 10;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    methods.push(opts.method || "GET");
    return new Response("{}", {status,headers:{"x-ratelimit-remaining":String(remaining)}});
  });
  await assert.rejects(board.collect(()=>{}), /Actions/);
  remaining = 0;
  await assert.rejects(board.collect(()=>{}), /한도/);
  status = 503;
  await assert.rejects(board.collect(()=>{}), /503/);
  assert.ok(methods.length && methods.every(m => m==="GET"));
});

test("초기 수집 시각이 손상돼도 첫 유효 시세가 오면 복구한다", async () => {
  for (const asof of [undefined,"not-a-time"]) {
    const {board, calls} = stagedBoard(["missing", "broken", "new"]);
    board.seed({head:"first",files:[{path:"market--snapshot.json",type:"blob",sha:"first"}],snapshot:{asof}});
    assert.equal(await board.collect(()=>{}, 10000), true);
    assert.equal(board.head, "new");
    assert.equal(calls.branches, 3);
  }
});
