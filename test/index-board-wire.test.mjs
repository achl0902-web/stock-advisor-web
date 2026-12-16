import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GithubBoard } from "../src/github-board.js";
import { indexBlobSha, stagingRepository, stagingRegion, verifiedIndexRows, INDEX_FEED_SETTING, INDEX_VIEW_BYTES } from "../src/index-board-wire.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/index-heat-wire.json", import.meta.url)));
const now = Date.parse("2026-12-16T03:00:00Z");
const cfg = { owner: "Staging-User", repo: "Private-Review", token: "synthetic-only" };
const setting = value => ({ getItem: name => name === INDEX_FEED_SETTING ? JSON.stringify(value) : null });
function us() {
  const indexes = structuredClone(fixture.indexes);
  delete indexes.kospi200;
  delete indexes.kosdaq150;
  for (const point of Object.values(indexes)) point.valid_until = "2026-12-16T14:30:00Z";
  return { schema: 1, indexes };
}

test("private index staging requires explicit exact repository opt-in, not a family or missing token", () => {
  const allow = { owner: "staging-user", repo: "private-review", enabled: true };
  assert.equal(stagingRepository(cfg, setting(allow)), "staging-user/private-review");
  assert.equal(stagingRegion(cfg, setting(allow)), null);
  assert.equal(stagingRegion(cfg, setting({ ...allow, region: "KR" })), "KR");
  assert.equal(stagingRepository(cfg, setting({ ...allow, region: "KR" })), "staging-user/private-review");
  for (const invalid of [null, {}, { ...allow, enabled: "true" }, { ...allow, repo: "another" },
    ...["US", "kr", "*", null, []].map(region => ({ ...allow, region }))])
    assert.equal(stagingRepository(cfg, setting(invalid)), null);
  assert.equal(stagingRepository({ ...cfg, share: true }, setting(allow)), null);
  assert.equal(stagingRepository({ ...cfg, token: "" }, setting(allow)), null);
  assert.equal(stagingRepository({ ...cfg, owner: "../elsewhere" }, setting(allow)), null);
});

test("separate wire must belong to its region and include a non-regressing unexpired observation", () => {
  const raw = us();
  const rows = verifiedIndexRows(raw, "US", now);
  assert.equal(rows.length, 2);
  assert.equal(verifiedIndexRows(raw, "KR", now).length, 0);
  assert.equal(verifiedIndexRows(raw, "US", Date.parse("2026-12-16T14:30:00Z")).length, 0);
  assert.equal(verifiedIndexRows(fixture, "US", now).length, 0);
  for (const mutate of [
    point => delete point.valid_until,
    point => point.valid_until = "2026-12-16T03:00:00Z",
    point => point.valid_until = "2026-02-30T17:00:00Z",
    point => point.valid_until = "2026-12-16 14:30",
    point => { point.as_of = "2026-12-14T21:00:00Z"; point.trade_date = "2026-12-14"; point.previous_trade_date = "2026-12-11"; },
    point => point.valid_until = "2026-12-16T15:30:00Z", // don't prolong the same observation on re-read
    point => point.membership.effective_date = "2026-11-01",
  ]) {
    const candidate = us();
    mutate(candidate.indexes.sp500);
    const accepted = verifiedIndexRows(candidate, "US", now, new Map(rows.map(row => [row.id, row])));
    assert.equal(accepted.length, 1, String(mutate));
    assert.equal(accepted[0].id, "nasdaq100");
  }
  const mixed = us();
  mixed.indexes.kospi200 = fixture.indexes.kospi200;
  assert.deepEqual(verifiedIndexRows(mixed, "US", now), []);
});

test("reader uses fixed private repo metadata and the selected manifest blob only, with redirects disabled", async () => {
  const sha = "a".repeat(40), kr = "b".repeat(40), paths = new Map([
    ["index-heatmap-us.json", sha], ["index-heatmap-kr.json", kr], ["market--snapshot.json", "c".repeat(40)],
  ]);
  const originalFetch = globalThis.fetch;
  const auth = globalThis.localStorage;
  try {
    globalThis.localStorage = setting({ owner: cfg.owner, repo: cfg.repo, enabled: true });
    let calls = [], permitted = false, oversized = false;
    globalThis.fetch = async (uri, options) => {
      assert.ok(uri.startsWith("https://api.github.com/repos/staging-user/"));
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer " + cfg.token);
      calls.push(uri);
      return uri.includes("/git/blobs/") ? new Response(oversized ? "한".repeat(200_000) : JSON.stringify(us()))
        : new Response(JSON.stringify({ private: permitted, visibility: permitted ? "private" : "public",
          full_name: uri.split("/repos/")[1] }));
    };
    let board = new GithubBoard(cfg);
    board.files = paths;
    assert.equal(indexBlobSha(paths, "us"), null);
    assert.equal(indexBlobSha(new Map([["index-heatmap-us.json", "../../not-a-sha"]]), "US"), null);
    assert.equal(await board.readIndexHeatmap("OTHER", sha), null);
    assert.equal(await board.readIndexHeatmap("KR", sha), null);
    assert.deepEqual(calls, []);
    assert.equal(await board.readIndexHeatmap("US", sha), null);
    assert.equal(calls.length, 1, "public repository is not a data source");

    board = new GithubBoard(cfg); board.files = paths; permitted = true; calls = [];
    assert.deepEqual(await board.readIndexHeatmap("US", sha), us());
    assert.deepEqual(await board.readIndexHeatmap("US", sha), us());
    assert.equal(calls.length, 2); // metadata plus selected blob once, no other region/provider
    assert.ok(calls.at(-1).endsWith(sha));
    assert.ok(!calls.some(u => u.endsWith(kr)));

    const changed = "d".repeat(40);
    board.files = new Map(paths).set("index-heatmap-us.json", changed);
    assert.deepEqual(await board.readIndexHeatmap("US", changed), us());
    assert.deepEqual([...board.indexBlobs.keys()], [changed], "previous board blobs are dropped");
    assert.equal(calls.length, 3);

    // A different configured repository takes a new privacy check. UTF-8 byte
    // cap applies even when the character count sits below the budget.
    board.cfg = { ...cfg, repo: "Another-Private" };
    globalThis.localStorage = setting({ owner: cfg.owner, repo: board.cfg.repo, enabled: true });
    oversized = true;
    assert.equal(await board.readIndexHeatmap("US", changed), null);
    assert.equal(calls.length, 5);
    assert.ok(calls[3].endsWith("/staging-user/another-private"));
    globalThis.localStorage = setting({ enabled: false });
    assert.equal(await board.readIndexHeatmap("US", changed), null);
    assert.equal(calls.length, 5);
  } finally {
    globalThis.fetch = originalFetch;
    if (auth === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = auth;
  }
});

test("한국 한정 선택은 두 파일이 있어도 US 직접 읽기를 네트워크 전에 차단한다", async () => {
  const kr = "b".repeat(40), us = "a".repeat(40);
  const previousFetch = globalThis.fetch, previousStorage = globalThis.localStorage;
  const calls = [];
  try {
    globalThis.localStorage = setting({ owner:cfg.owner, repo:cfg.repo, enabled:true, cohort:true, region:"KR" });
    globalThis.fetch = async uri => {
      calls.push(uri);
      return new Response(JSON.stringify(uri.endsWith(kr) ? {schema:2,indexes:{}} : {
        private:true, visibility:"private", full_name:"staging-user/private-review",
      }));
    };
    const board = new GithubBoard(cfg);
    board.files = new Map([["index-heatmap-us.json", us], ["index-heatmap-kr.json", kr]]);
    assert.equal(board.indexFile("US"), null);
    assert.equal(await board.readIndexHeatmap("US", us), null);
    assert.equal(await board.readIndexHeatmap("KR", us), null);
    assert.deepEqual(calls, []);
    assert.equal(board.indexFile("KR"), kr);
    assert.deepEqual(await board.readIndexHeatmap("KR", kr), {schema:2,indexes:{}});
    assert.equal(calls.length, 2);
    assert.ok(calls.every(url => !url.endsWith(us)));
  } finally {
    globalThis.fetch = previousFetch;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

test("503 synthetic securities occupy less than the independent web limit", () => {
  const raw = us(), obj = raw.indexes.sp500;
  for (let i = 0; i < 500; i++) {
    const sym = "SX" + String(i).padStart(4, "0");
    obj.rows.push({ id: "US/XNYS/" + sym + "/USD", sym, market: "US", listing: "XNYS",
      name: "실제 시세가 아닌 가상 구성 증권 " + sym, sector: "가상 기술", chg_pct: 1.1, weight: 50 + i });
  }
  obj.membership.instrument_count = 503;
  obj.eligible = 502;
  obj.counts.up = 501;
  assert.equal(verifiedIndexRows(raw, "US", now).find(x => x.id === "sp500").raw.eligible, 502);
  const bytes = new TextEncoder().encode(JSON.stringify(raw)).byteLength;
  assert.ok(bytes <= INDEX_VIEW_BYTES);
  console.log("synthetic US region with 503 constituent slots:", bytes, "UTF-8 bytes");
});
