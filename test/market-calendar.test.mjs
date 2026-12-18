import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readCalendar, marketEvents, calendarNotice, send, CALENDAR_STALE_MS } from "../assets/publication.js";

// 합성 데이터만 쓴다. 토큰은 자격 증명이 아니다.
const TOKEN = "synthetic-not-a-credential";
const sha = text => createHash("sha1").update(text).digest("hex");
const DATA = "/repos/achl0902-web/stock-advisor-data";
const PUBLISHED = "2026-12-18T10:15:22+00:00";
const NOW = Date.parse(PUBLISHED);
const events = { asof: "2026-12-18T19:13+09:00", from: "2026-11-18", to: "2027-01-17", errors: [], discovery_status: "file",
  sources: { macro: { status: "ok", count: 1 } }, items: [{ date: "2026-12-20", kind: "cpi", title: "합성 물가 발표" }] };
const manifest = { schema: 1, published_at: PUBLISHED, events_asof: events.asof,
  approved_source_sha: "a".repeat(40), data_sha: "b".repeat(40) };

function github(files) {
  const blobs = new Map(), calls = [];
  const rows = Object.entries(files).map(([path, doc]) => {
    const text = JSON.stringify(doc), id = sha(path + text);
    blobs.set(id, text);
    return { path, type: "blob", sha: id };
  });
  const head = sha(JSON.stringify(rows));
  globalThis.localStorage = { getItem: () => JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token: TOKEN }) };
  globalThis.fetch = async url => {
    const path = url.replace("https://api.github.com", "");
    calls.push(path);
    const json = (status, body) => new Response(JSON.stringify(body), { status });
    if (path === DATA + "/branches/market-calendar") return json(200, { commit: { sha: head } });
    if (path === DATA + "/git/trees/" + head) return json(200, { tree: rows });
    if (path.startsWith(DATA + "/git/blobs/")) return new Response(blobs.get(path.split("/").pop()), { status: 200 });
    return json(404, {});
  };
  return calls;
}

test("개인 보기는 market-calendar의 events.json을 읽고 게시 시각을 함께 받는다", async () => {
  github({ "events.json": events, "manifest.json": manifest, "audit.json": {}, "candidates.json": null });
  const doc = await readCalendar(TOKEN, { kind: "owner", now: NOW + 3_600_000 });
  assert.deepEqual(doc.items, events.items);
  assert.deepEqual(doc.publication, { published_at: PUBLISHED, stale: false });
  assert.equal(calendarNotice(doc), "");
});

test("게시가 36시간 넘게 멈추면 경고하고, 그 전에는 조용하다", async () => {
  github({ "events.json": events, "manifest.json": manifest });
  assert.equal((await readCalendar(TOKEN, { kind: "owner", now: NOW + CALENDAR_STALE_MS })).publication.stale, false);
  const old = await readCalendar(TOKEN, { kind: "owner", now: NOW + CALENDAR_STALE_MS + 60_000 });
  assert.equal(old.publication.stale, true);
  assert.match(calendarNotice(old), /36시간 넘게 갱신되지 않았습니다 · 마지막 게시 12\. 18\. 19:15/);
});

test("manifest와 일정의 기준 시각이 다르면 거부하고, 이전 일정 파일로 대신한 사실을 알린다", async () => {
  github({ "events.json": events, "manifest.json": { ...manifest, events_asof: "2026-12-17T07:12+09:00" } });
  await assert.rejects(readCalendar(TOKEN, { kind: "owner", now: NOW }), /형식이 올바르지 않아요/);
  const doc = await marketEvents(TOKEN, async () => ({ items: [], errors: [] }), { kind: "owner", now: NOW });
  assert.deepEqual(doc.publication, { fallback: true });
  assert.match(calendarNotice(doc), /이전 일정 파일/);
});

test("manifest가 없거나 승인 SHA가 없으면 게시 일정으로 쓰지 않는다", async () => {
  github({ "events.json": events });
  await assert.rejects(readCalendar(TOKEN, { kind: "owner", now: NOW }), /필수 게시 파일이 없어요/);
  github({ "events.json": events, "manifest.json": { ...manifest, approved_source_sha: "main" } });
  await assert.rejects(readCalendar(TOKEN, { kind: "owner", now: NOW }), /형식이 올바르지 않아요/);
});

test("가족 보기는 시장 일정을 요청하지 않는다", async () => {
  const calls = github({ "events.json": events, "manifest.json": manifest });
  await assert.rejects(readCalendar(TOKEN, { kind: "family", now: NOW }), /가족 보기/);
  assert.deepEqual(calls, []);
});

test("허용 경로는 market-calendar 브랜치까지만 넓어진다", async () => {
  const calls = github({});
  for (const path of [DATA + "/branches/main", DATA + "/branches/readme", DATA + "/contents/events.json?ref=market-calendar",
    "/repos/achl0902-web/stock-advisor/branches/event-candidates"])
    await assert.rejects(send(TOKEN, path, { kind: "owner" }), /허용하지 않은 GitHub 경로/);
  assert.deepEqual(calls, []);
});
