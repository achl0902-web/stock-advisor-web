// 화면이 실제 자료와 어긋났던 경로: 일봉 읽기, 섞인 평가 기준, 계좌 키, 가족 보기 종목, 멈춘 알림.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const HEAD = "a".repeat(40), SNAP = "b".repeat(40), WORTH = "c".repeat(40), BARS = "d".repeat(40);
const asof = "2026-12-24T01:00:00Z";
const snapshot = { asof, history_asof: asof, history_source_asof: asof, quality: "ok", errors: [], stale_quotes: [] };
const worth = { asof, missing: [], t: ["2026-12-23", "2026-12-24"], v: { main: [90, 100] } };

function withBrowser(run) {
  const dom = new JSDOM("<!doctype html><main id='view'></main>", { url: "https://example.test/log.html#/today", pretendToBeVisual: true });
  const keys = ["window", "document", "location", "localStorage", "addEventListener", "removeEventListener", "fetch"];
  const old = Object.fromEntries(keys.map(k => [k, globalThis[k]]));
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, location: dom.window.location, localStorage: dom.window.localStorage,
    addEventListener: dom.window.addEventListener.bind(dom.window), removeEventListener: dom.window.removeEventListener.bind(dom.window) });
  dom.window.saFamily = false;
  return Promise.resolve(run(dom)).finally(() => {
    for (const [k, v] of Object.entries(old)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    dom.window.close();
  });
}

test("시세판 커밋의 일봉 파일을 읽고, 읽기 실패는 '없음'과 구별한다", () => withBrowser(async () => {
  const { Repo } = await import("../assets/data.js");
  const { noBoardText } = await import("../assets/store.js");
  localStorage.setItem("sa:settings", JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token: "synthetic" }));
  const blobs = { [SNAP]: snapshot, [WORTH]: worth, [BARS]: { sym: "^NDX", d: { t: ["2026-12-24"], c: [100] } } };
  const tree = [["market--snapshot.json", SNAP], ["networth--history.json", WORTH], ["bars--_NDX.json", BARS]].map(([path, sha]) => ({ path, sha, type: "blob" }));
  let status = 200;
  globalThis.fetch = async url => {
    const path = new URL(url).pathname, id = path.split("/").pop();
    if (status !== 200) return new Response("{}", { status });
    return new Response(JSON.stringify(path.includes("/branches/") ? { commit: { sha: HEAD } } : path.includes("/trees/") ? { sha: HEAD, tree } : blobs[id]), { status: 200 });
  };
  const cfg = { owner: "achl0902-web", repo: "stock-advisor", token: "synthetic" };
  const repo = new Repo(cfg);
  assert.deepEqual(await repo.board("bars--_NDX.json", d => d.d), { t: ["2026-12-24"], c: [100] });
  assert.equal(await repo.board("bars--NONE.json"), null);
  assert.equal(repo.boardError, null, "없는 일봉 하나가 시세판 실패로 바뀌지 않는다");
  assert.equal(noBoardText(repo), "시세 수집 이력 없음");
  status = 403;
  const blocked = new Repo(cfg);
  assert.equal(await blocked.board("market--snapshot.json"), null);
  assert.match(blocked.boardError, /stock-advisor-data 읽기 권한/);
  assert.equal(noBoardText(blocked), "시세를 읽지 못함");
}));

function model() {
  return {
    accounts: {
      main: { label: "주 계좌", holdings: [{ symbol: "US", qty: 1, avg_price: 50, currency: "KRW" }] },
      bio: { label: "바이오 전용 계좌", purpose: "첫 문장이다. 둘째 문장이다.", holdings: [{ symbol: "KR", qty: 1, avg_price: 50, currency: "KRW" }] },
    },
    quotes: { US: { price: 100, verified: true, invalid: true }, KR: { price: 77, verified: true } },
    names: {}, runs: [], openOrders: [], boardErrors: [], boardStale: [], boardAt: new Date(),
    worth: { t: ["2026-12-23", "2026-12-24"], v: { main: [90, 100], bio: [60, 70] }, f: { main: [0, 0], bio: [0, 0] }, fx: [1300, 1300],
      pos: { main: [[0, { US: 1 }, 0, 0]], bio: [[0, { KR: 1 }, 0, 0]] }, px: { US: [0, [90, 100]], KR: [0, [60, 70]] }, cur: { US: "KRW", KR: "KRW" } },
    alerts: { items: [
      { code: "KR", name: "바이오 종목", account: "bio", market: "KR", alerts: [{ id: "a", op: "<=", price: 60, msg: "하단: 확인" }] },
      { code: "US", name: "보유만 적힌 종목", account: "main", market: "KR", hold: 1, keep: 1, alerts: [] },
    ] },
    alertState: { fired: {}, checked_at: "2026-12-16T05:12:00+09:00" },
  };
}

test("한 계좌의 시세만 지연되면 모든 계좌를 같은 날 이력으로 맞춰 합계를 낸다", () => withBrowser(async () => {
  const { state, accountView, alignedViews } = await import("../assets/store.js");
  const { mergedView } = await import("../assets/portfolio-merge.js");
  state.model = model();
  assert.equal(mergedView(["main", "bio"].map(accountView)).total, null, "현재 값과 이력은 여전히 섞지 않는다");
  const merged = mergedView(alignedViews(["main", "bio"]));
  assert.equal(merged.total, 170, "현재 77이 아니라 같은 날 이력 70을 쓴다");
  assert.equal(merged.fallbackWorthDate, "2026-12-24");
  assert.equal(merged.live, false);
  state.model.worth.v.bio[1] = null;
  state.model.worth.px.KR[1] = [null, null];
  assert.equal(mergedView(alignedViews(["main", "bio"])).total, null, "같은 날 값이 없으면 합산하지 않는다");
  const none = mergedView([{ rows: [], a: {}, total: null, cash: null }, { rows: [], a: {}, total: null, cash: null }]);
  assert.deepEqual([none.unknownBasis, none.total], [true, null], "아무것도 못 읽은 것을 기준 불일치로 부르지 않는다");
  state.model = model();
  state.model.quotes.US.invalid = false;
  assert.equal(mergedView(alignedViews(["main", "bio"])).total, 177, "모두 최신이면 현재 값을 쓴다");
}));

test("관심가는 계좌 키로도 제 계좌에 놓이고, 빈 카드와 멈춘 알림 약속을 보이지 않는다", () => withBrowser(async dom => {
  const { state, levelItems, accountName } = await import("../assets/store.js");
  const { renderLevels, alertNote } = await import("../assets/view-assets.js");
  state.model = model();
  assert.deepEqual(levelItems().map(x => [x.code, x.account]), [["KR", "bio"], ["US", "main"]]);
  assert.equal(accountName("bio"), "바이오 전용 계좌");
  assert.equal(accountName("바이오 계좌"), "바이오 계좌");
  renderLevels();
  const text = dom.window.document.querySelector("#view").textContent;
  assert.match(text, /바이오 전용 계좌/);
  assert.doesNotMatch(text, /보유만 적힌 종목/);
  assert.match(text, /알림이 오지 않을 수 있습니다/);
  const at = "2026-12-24T05:12:00+09:00";
  assert.doesNotMatch(alertNote(at, Date.parse(at) + 3 * 86_400_000), /멈춰/);
}));

test("가족 보기는 공유하지 않는 계좌에만 있는 종목을 남기지 않는다", () => withBrowser(async () => {
  const { familyBoardPair } = await import("../assets/publication.js");
  const row = (code, ...accounts) => ({ code, accounts: accounts.map(account => ({ account, qty: 1 })) });
  const { snapshot: s } = familyBoardPair({ worth, snapshot: { watch: [row("BIO", "bio"), row("PEN", "pension"), row("BOTH", "main", "bio"), row("WATCH")] } });
  assert.deepEqual(s.watch.map(x => [x.code, x.accounts.map(a => a.account)]), [["BOTH", ["main"]], ["WATCH", []]]);
}));
