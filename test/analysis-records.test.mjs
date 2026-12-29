import test from "node:test";
import assert from "node:assert/strict";
import { parseAnalysis, loadModel, scoreGroups, usualMove, bigMoves, stoppedWatches, WATCH_STALE_MS } from "../assets/store.js";
import { markdown } from "../assets/md.js";

const ID = "20261225-1159-SYN";
const TEXT = `<!-- {"symbol":"SYN","market":"US","account":"main","at":"2026-12-25T11:59:37+09:00","decision":"hold","price":77.81} -->\n# 합성 분석\n본문`;

test("분석 글: 결론 주석이 있으면 판단으로, 없거나 깨졌으면 분석으로 읽고 글은 남긴다", () => {
  const r = parseAnalysis(ID, TEXT);
  assert.deepEqual([r.symbol, r.dec.decision, r.price, r.currency, r.account.id, r.at.toISOString()], ["SYN", "hold", 77.81, "USD", "main", "2026-12-25T02:59:37.000Z"]);
  assert.equal(r.text, "# 합성 분석\n본문");
  const plain = parseAnalysis("20261226-0900-005930", "# 글");
  assert.deepEqual([plain.symbol, plain.dec.decision, plain.price, plain.currency, plain.text], ["005930", "note", null, "KRW", "# 글"]);
  assert.equal(parseAnalysis(ID, "<!-- {깨짐} -->\n글").dec.decision, "note");
});

test("판단 목록: 분석 글이 실행 기록과 시간순으로 섞이고 참고용 건수를 바꾸지 않는다", async () => {
  const files = { "config/accounts.json": { main: { label: "A", holdings: [] } }, [`analyses/${ID}.md`]: TEXT, "analyses/README.md": "안내" };
  for (const id of ["20261224-1000-OLD", "20261226-1000-NEW"]) Object.assign(files, { [`runs/${id}/final_decision.json`]: { decision: "buy" }, [`runs/${id}/brief.json`]: { meta: {} } });
  const repo = { index: async () => ({}), has: p => p in files, list: p => Object.keys(files).filter(x => x.startsWith(p)),
    json: async (p, tag, pick = x => x) => files[p] ? pick(files[p]) : null, text: async p => files[p] ?? null, board: async () => null, usePack: async () => {}, watchedAt: async () => "2026-12-17T04:39+09:00" };
  const m = await loadModel(repo);
  assert.deepEqual(m.doneIds, ["20261226-1000-NEW", ID, "20261224-1000-OLD"]);
  assert.equal(m.refCount, 0);
  assert.equal(m.byId.get(ID).accountKey, "main");
  assert.equal(m.disclosureAt, "2026-12-17T04:39+09:00");
});

test("공시 감시 시각: 옛 파일이 있으면 그것을, 없으면 데이터 저장소를 읽고, 못 읽으면 모른다고 둔다", async () => {
  const token = "synthetic-not-a-credential", calls = [];
  let status = 200;
  globalThis.localStorage = { getItem: k => k === "sa:settings" ? JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token }) : null, setItem() {}, removeItem() {} };
  globalThis.fetch = async url => { calls.push(url.split("/repos/achl0902-web/")[1]); return new Response(JSON.stringify({ checked_at: "2026-12-28T04:00+09:00" }), { status }); };
  const { Repo } = await import("../assets/data.js");
  const repo = new Repo({ owner: "achl0902-web", repo: "stock-advisor", token });
  repo.files = new Map();
  assert.equal(await repo.watchedAt(), "2026-12-28T04:00+09:00");
  assert.deepEqual(calls, ["stock-advisor-data/contents/etf_watch.json?ref=disclosure-watch"]);
  status = 404;
  assert.equal(await repo.watchedAt(), null);
  repo.files.set("reports/etf_watch.json", { sha: "x" });
  repo.blob = async () => JSON.stringify({ checked_at: "2026-12-17T04:40+09:00", events: {} });
  assert.equal(await repo.watchedAt(), "2026-12-17T04:40+09:00");
  assert.equal(calls.length, 2);
});

test("출처 주소만 적힌 줄도 링크가 되고 이미 만든 링크는 그대로다", () => {
  const html = markdown("- https://www.example.com/a?b=1&c=2\n- [이름](https://example.com/x)");
  assert.equal(html.match(/<a /g).length, 2);
  assert.match(html, /href="https:\/\/www\.example\.com\/a\?b=1&amp;c=2"[^>]*>example\.com\/a\?b=1&amp;c=2<\/a>/);
  assert.doesNotMatch(markdown("- https://a.com/<script>"), /<script/);
});

test("성적 묶음: 산 쪽은 최저, 판 쪽은 최고가 나쁜 결과이고 관망에는 없다", () => {
  const row = (symbol, decision, excess) => ({ s: { symbol, decision }, x: excess === null ? null : { excess } });
  const g = Object.fromEntries(scoreGroups([row("Q", "buy", .1), row("Q", "split_buy", -.2), row("Q", "buy", null), row("Q", "hold", .3), row("Z", "trim", .05), row("Z", "sell", -.1)]).map(x => [x.key, x]));
  assert.deepEqual([g["Q|buy"].n, g["Q|buy"].compared, g["Q|buy"].worst], [3, 2, -.2]);
  assert.ok(Math.abs(g["Q|buy"].mean + .05) < 1e-12);
  assert.equal(g["Q|hold"].worst, null);
  assert.equal(g["Z|sell"].worst, .05);
});

test("크게 움직인 종목: 평소의 2배 또는 전체 자산의 1%, 지연·오래된 가격은 뺀다", () => {
  assert.equal(usualMove([1, 2, 3]), null);
  const zig = Array.from({ length: 31 }, (_, i) => i % 2 ? 101 : 100);
  assert.ok(Math.abs(usualMove(zig) - .995) < .01);
  const row = (symbol, value, chg, usual, q = {}) => ({ h: { symbol, currency: "KRW" }, value, q: { chg, usual, price: 1, verified: true, barDate: "2026-12-29", ...q } });
  const views = [{ live: true, total: 1000, rows: [row("BIG", 440, 10, 9), row("ODD", 10, -3, 1), row("CALM", 300, 1, 1), row("OLD", 100, 50, 1, { barDate: "2026-12-24" }), row("LATE", 100, 50, 1, { invalid: true })] },
    { live: true, total: 1000, rows: [row("BIG", 110, 10, 9)] }];
  const got = bigMoves({}, views, "2026-12-29");
  assert.deepEqual(got.map(x => x.code), ["BIG", "ODD"]);
  assert.ok(Math.abs(got[0].effect - 50) < 1e-9, "계좌를 합친 하루 손익");
  // 일부 계좌가 확인되지 않으면 전체 자산 대비 기준은 쓰지 않는다
  assert.deepEqual(bigMoves({}, [views[0], { live: false, total: null, rows: [] }], "2026-12-29").map(x => x.code), ["ODD"]);
});

test("멈춘 감시: 나흘을 넘긴 것만, 시각을 모르면 말하지 않는다", () => {
  const now = Date.parse("2026-12-29T12:00:00+09:00"), at = ms => new Date(now - ms).toISOString();
  assert.deepEqual(stoppedWatches({ alertState: { checked_at: at(WATCH_STALE_MS + 1) }, disclosureAt: at(WATCH_STALE_MS) }, now).map(x => x.name), ["가격·날짜 알림"]);
  assert.deepEqual(stoppedWatches({}, now), []);
});
