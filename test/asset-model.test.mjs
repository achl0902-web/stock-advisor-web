import test from "node:test";
import assert from "node:assert/strict";
import { assetQuotesComplete, accountView, loadAssetModel, pickBoard, quoteStatus, state, valueAccount, viewOn } from "../assets/store.js";

test("loadAssetModel: 판단 기록 트리/실행 파일 없이 계좌와 시세만 읽는다", async () => {
  const calls = [];
  const accounts = { main: { label: "주 계좌", cash_usd: 100, holdings: [{ symbol: "QLD", qty: 2, currency: "USD", avg_price: 60 }] } };
  const snapshot = { asof: "2026-11-27T12:53:00+09:00", watch: [{ code: "QLD", last: 75, date: "2026-11-25", market: "US", name: "QLD" }], macro: [{ sym: "KRW=X", last: 1400 }], errors: [] };
  const worth = { t: ["2026-11-26", "2026-11-27"], v: { main: [100, 200] } };
  const repo = {
    headOnly: async () => { calls.push("head"); return { sha: "abc", date: "2026-11-27T03:53:00Z", message: "test" }; },
    raw: async path => { calls.push(path); return path === "config/accounts.json" ? accounts : null; },
    board: async (file, pick = x => x) => { calls.push(file); return file === "market--snapshot.json" ? pick(snapshot) : worth; },
    index: async () => { throw Error("자산 탭에서 전체 트리를 요청하면 안 됨"); },
    json: async () => { throw Error("자산 탭에서 판단 파일을 요청하면 안 됨"); },
  };
  const model = await loadAssetModel(repo);
  assert.equal(model.light, true);
  assert.equal(model.runs.length, 0);
  assert.equal(model.quotes.QLD.barDate, "2026-11-25");
  assert.equal(model.fx, 1400);
  assert.equal(model.worth, worth);
  assert.equal(calls.length, 6);
  const val = valueAccount(accounts.main, model.quotes, model.fx, null);
  assert.equal(val.total, (2 * 75 + 100) * 1400);
});

test("quoteStatus: 수집 시각과 마지막 가격일을 구분하고 실패를 우선 표시", () => {
  const board = pickBoard({ asof: "2026-11-27T12:53:00+09:00", watch: [{ code: "QLD", last: 70, date: "2026-11-25", market: "US" }], errors: ["005930.KS"] });
  assert.equal(board.quotes.QLD.barDate, "2026-11-25");
  const model = { boardAt: new Date(board.asof), boardErrors: board.errors };
  assert.deepEqual(quoteStatus(model, new Date("2026-11-27T13:05:00+09:00")), { asof: model.boardAt, ageMinutes: 12, errors: ["005930.KS"], stale: [], level: "error" });
  assert.equal(quoteStatus({ ...model, boardErrors: [] }, new Date("2026-11-27T13:30:00+09:00")).level, "old");
  assert.equal(quoteStatus({ boardAt: null }).level, "missing");
});

test("최신 수집 시각이어도 종목별 종가가 낡았으면 시세 지연으로 판정한다", () => {
  const board = pickBoard({
    asof: "2026-11-28T10:54:46+09:00",
    watch: [{ code: "QLD", last: 68.15, date: "2026-11-25", market: "US" }],
    errors: ["QLD"],
    stale_quotes: [{ sym: "QLD", date: "2026-11-25", expected: "2026-11-27" }],
  });
  const model = { boardAt: new Date(board.asof), boardErrors: board.errors, boardStale: board.stale };
  const status = quoteStatus(model, new Date("2026-11-28T10:58:00+09:00"));
  assert.equal(status.ageMinutes, 3);
  assert.equal(status.level, "error");
  assert.deepEqual(status.stale, [{ sym: "QLD", date: "2026-11-25", expected: "2026-11-27" }]);
  assert.equal(board.quotes.QLD.barDate, "2026-11-25");
  assert.equal(quoteStatus({ ...model, boardErrors: [] }, new Date("2026-11-28T10:58:00+09:00")).level, "error");
});

test("assetQuotesComplete: 누락된 가격·환율이 있으면 예전 분석값 대체 경로를 유지", () => {
  const accounts = { main: { cash_usd: 50, holdings: [{ symbol: "QLD", qty: 2, currency: "USD" }] } };
  assert.equal(assetQuotesComplete(accounts, { QLD: { price: 70 } }, 1400), true);
  assert.equal(assetQuotesComplete(accounts, {}, 1400), false);
  assert.equal(assetQuotesComplete(accounts, { QLD: { price: 70 } }, null), false);
});

test("미장 종가가 오래되면 현재 평가액·수익률 계산에 사용하지 않는다", () => {
  const accounts = { main: { cash_usd: 10, holdings: [{ symbol: "NEW", qty: 10, avg_price: 100, currency: "USD" }] } };
  const board = pickBoard({ asof: "2026-11-28T10:00:00+09:00", watch: [
    { code: "NEW", yf: "NEW", last: 50, date: "2026-11-24", market: "US" }],
    required_quotes: { NEW: "2026-11-27" },
    errors: ["NEW"], stale_quotes: [{ sym: "NEW", date: "2026-11-24", expected: "2026-11-27" }] });
  const quotes = { ...board.quotes };
  assert.equal(quotes.NEW.invalid, true);
  assert.equal(assetQuotesComplete(accounts, quotes, 1400), false);
  const account = valueAccount(accounts.main, quotes, 1400, { total_krw: 500000 }, { requireVerified: true });
  assert.equal(account.total, 500000);
  assert.equal(account.live, false);
  assert.equal(account.rows[0].value, null);
  assert.equal(account.rows[0].pl, null);
});

test("오래된 환율·BTC 종가는 검증 실패로 보류하고 KIS 제공자는 표시한다", () => {
  const board = pickBoard({ asof: "2026-11-28T10:00:00+09:00",
    macro: [{ sym: "KRW=X", last: 1400, date: "2026-11-25" },
      { sym: "BTC-KRW", last: 100000000, date: "2026-11-26" }],
    watch: [{ code: "QLD", yf: "QLD", last: 75, date: "2026-11-27", market: "US" }],
    required_quotes: { "KRW=X": "2026-11-27", "BTC-KRW": "2026-11-27", QLD: "2026-11-27" },
    quote_fallbacks: [{ sym: "QLD", source: "KIS", date: "2026-11-27" }], errors: [] });
  assert.equal(board.fx, null);
  assert.equal(board.fxStale, true);
  assert.equal(board.quotes.BTC.invalid, true);
  assert.equal(board.quotes.QLD.source, "KIS");
  assert.equal(board.quotes.QLD.invalid, false);
});

test("자산 시세가 누락돼도 전체 판단 트리를 다시 읽지 않고 마지막 평가 이력을 활용한다", async () => {
  const calls = [];
  const accounts = { main: { label: "주 계좌", cash_usd: 100, holdings: [
    { symbol: "QLD", qty: 2, currency: "USD", avg_price: 60 },
  ] } };
  const worth = { t: ["2026-11-25", "2026-11-26"], v: { main: [500000, 520000] } };
  const repo = {
    headOnly: async () => ({ sha: "test", date: "2026-11-27" }),
    raw: async path => path === "config/accounts.json" ? accounts : null,
    board: async name => name === "networth--history.json" ? worth : null,
    index: async () => { calls.push("heavy index"); throw Error("전체 트리를 읽어서는 안 됩니다"); },
  };
  const model = await loadAssetModel(repo);
  assert.equal(model.light, true);
  assert.deepEqual(calls, []);
  state.model = model;
  try {
    const result = accountView("main");
    assert.equal(result.total, 520000);
    assert.equal(result.fallbackWorthDate, "2026-11-26");
    assert.equal(result.cash, null);
    assert.equal(result.cashPct, null);
    assert.equal(result.live, false);
  } finally { state.model = null; }
});

test("달러 현금 환산에 필요한 환율이 없으면 부분 합계를 전체 현금으로 표시하지 않는다", () => {
  const a = { cash_krw: 10000, cash_usd: 100, holdings: [] };
  const result = valueAccount(a, {}, null, { total_krw: 150000 });
  assert.equal(result.total, 150000);
  assert.equal(result.cash, null);
  assert.equal(result.cashMissingFx, true);
  assert.equal(result.cashPct, null);
});


test("공유 자산 로딩은 BTC 평가액을 포함하고 개인 자산 및 다른 계좌는 제외한다", async () => {
  const accounts = { main: { holdings: [{ symbol: "QLD", qty: 2, currency: "USD" }] }, crypto: { kind: "crypto", holdings: [{ symbol: "BTC", qty: 0.25, currency: "KRW", market: "CRYPTO" }] }, bio: { holdings: [] }, pension: { holdings: [] } };
  const snapshot = { asof: "2026-12-08T09:00:00+09:00", watch: [{ code: "QLD", market: "US", last: 70, date: "2026-12-07" }], macro: [{ sym: "KRW=X", last: 1300 }, { sym: "BTC-KRW", last: 100000000, date: "2026-12-08" }] };
  const worth = { t: ["2026-12-07"], v: { main: [182000], crypto: [25000000] } };
  const repo = { headOnly: async () => ({}), raw: async path => path === "config/accounts.json" ? accounts : null, board: async (file, pick = x => x) => file === "market--snapshot.json" ? pick(snapshot) : worth };
  const prior = globalThis.saHideCrypto;
  globalThis.saHideCrypto = true;
  try {
    const shared = await loadAssetModel(repo, { sharedAssets: true });
    assert.deepEqual(Object.keys(shared.accounts), ["main", "crypto"]);
    assert.equal(valueAccount(shared.accounts.crypto, shared.quotes, shared.fx, null).total, 25000000);
    assert.equal(shared.worth.v.crypto[0], 25000000);
    const personal = await loadAssetModel(repo);
    assert.deepEqual(Object.keys(personal.accounts), ["main", "bio", "pension"]);
  } finally { if (prior === undefined) delete globalThis.saHideCrypto; else globalThis.saHideCrypto = prior; }
});


test("BTC 평단은 동일 수량의 과거 입금일 종가 평단을 현재와 과거 평가에 이어 쓴다", () => {
  const qty = 0.25, avg = 100000000, px = 60000000;
  const account = { kind: "crypto", holdings: [{ symbol: "BTC", market: "CRYPTO", currency: "KRW", qty }] };
  const worth = { t: ["2026-11-13", "2026-11-14", "2026-12-08"], pos: { crypto: [[0, {BTC:qty}, 0, 0, {BTC:avg}], [1, {BTC:qty}, 0, 0, {}]] }, v:{crypto:[25000000,15000000,15000000]}, px:{BTC:[0,[avg,px,px]]}, cur:{BTC:"KRW"} };
  const quotes = { BTC: {price:px, verified:true} };
  const prev = state.model;
  state.model = {accounts:{crypto:account}, worth, quotes, runs:[]};
  try {
    const current = accountView("crypto"), historical = viewOn("crypto", 1);
    for (const row of [current.rows[0], historical.rows[0]]) {
      assert.equal(row.h.avg_price, avg);
      assert.equal(row.pl, -40);
      assert.equal(row.value, 15000000);
    }
    assert.equal(account.holdings[0].avg_price, undefined, "원본 설정 불변");
    account.holdings[0].avg_price = 75000000;
    assert.ok(Math.abs(accountView("crypto").rows[0].pl + 20) < 1e-8, "실제 설정 평단 우선");
    delete account.holdings[0].avg_price;
    account.holdings[0].qty = 0.3;
    assert.equal(accountView("crypto").rows[0].pl, null, "새 입금의 평단 미확인 시 보류");
    account.holdings[0].qty = qty;
    worth.pos.crypto = [[0,{BTC:qty},0,0,{BTC:avg}],[1,{BTC:0.3},0,0,{}],[2,{BTC:qty},0,0,{}]];
    assert.equal(accountView("crypto").rows[0].pl, null, "같은 수량으로 되돌아와도 중간 변경은 건너뛰지 않음");
    assert.equal(viewOn("crypto",2).rows[0].pl, null);
  } finally {state.model = prev;}
});

test("수집분 반영은 다시 읽기와 같은 환율·총액·지연 판정을 사용하고 장부와 이력을 보존한다", async () => {
  const { adoptMarketSnapshot, levelsModel } = await import("../assets/store.js");
  const accounts = {main: {cash_krw:100, cash_usd:5, holdings:[
    {symbol:"AAA",qty:2,currency:"USD",avg_price:10}, {symbol:"KR",qty:3,currency:"KRW",avg_price:90}
  ]}};
  const snapshot = {asof:"2026-12-16T00:00:00Z",watch:[
    {code:"AAA",last:11,market:"US",date:"2026-12-15"}, {code:"KR",last:100,market:"KR",date:"2026-12-16"}],
    macro:[{sym:"KRW=X",last:1300,date:"2026-12-15"}]};
  const model = {...levelsModel({accounts}), runs:[], worth:{t:["2026-12-15"]}, openOrders:[{id:"example"}]};
  const ledgers = structuredClone([model.accounts, model.worth, model.openOrders]);
  const value = () => valueAccount(accounts.main, model.quotes, model.fx, null, {requireVerified:true});
  assert.equal(adoptMarketSnapshot(model, snapshot), true);
  assert.equal(value().total, 100 + 3*100 + (5+2*11)*1300);
  assert.equal(value().rows[0].pl.toFixed(1), "10.0");
  assert.equal(adoptMarketSnapshot(model,{...snapshot,asof:"2026-12-15T00:00:00Z",macro:[]}), false);
  assert.equal(model.fx,1300);
  const stale = {...snapshot, asof:"2026-12-16T00:00:01Z",required_quotes:{"KRW=X":"2026-12-15"},
    quote_valid_until:{"KRW=X":"2000-01-01T00:00:00Z"},errors:["KR"]};
  assert.equal(adoptMarketSnapshot(model, stale), true);
  assert.equal(model.fx,null);
  assert.equal(model.quotes.KR.invalid,true);
  assert.equal(value().total,null);
  assert.deepEqual([model.accounts, model.worth, model.openOrders],ledgers);
});

test("이력 재사용은 새 board 트리와 동일한 개인 연결을 모두 확인한 경우로 한정한다", async () => {
  const { Repo } = await import("../assets/data.js");
  const cfg={owner:"example",repo:"example",token:"synthetic"};
  const calls=[];
  const read=async (previous, sha, other={})=>{
    const repo=new Repo({...cfg,...other}, previous);
    repo.req=async path=>{
      calls.push(path);
      if (path.endsWith("/branches/board-data")) return {commit:{sha:"head-"+sha}};
      if (path.endsWith("/trees/head-"+sha)) return {tree:[{path:"networth--history.json",sha}]};
      if (path.endsWith("/blobs/"+sha)) return JSON.stringify({v:[sha]});
      throw Error("Unexpected read");
    };
    const doc=await repo.board("networth--history.json");
    assert.deepEqual(doc.v,[sha]); doc.v[0]="mutated";
    return repo;
  };
  const a=await read(null,"v1");
  const b=await read(a,"v1");
  await read(b,"v2");
  await read(b,"v1",{token:"changed"});
  await read(b,"v1",{owner:"other"});
  const shared=await read(b,"v1",{share:true});
  assert.equal(shared.lastWorth,undefined);
  assert.equal(calls.filter(p=>p.includes("/branches/")).length,6);
  assert.equal(calls.filter(p=>p.includes("/trees/")).length,6);
  assert.equal(calls.filter(p=>p.includes("/blobs/")).length,5);
});
