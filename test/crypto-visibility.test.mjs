// 비트코인 숨김 스위치(window.saHideCrypto) 확인. 실행: node --test test/crypto-visibility.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { boardWithoutCrypto, withoutCryptoAccounts, isCryptoRun, cryptoSymbols } from "../assets/crypto-visibility.js";
import { levelsModel } from "../assets/store.js";

const accounts = {
  main: { label: "주 계좌", holdings: [{ symbol: "QLD" }] },
  crypto: { label: "크립토 계좌", kind: "crypto", holdings: [{ symbol: "BTC", market: "CRYPTO" }] },
};
const snapshot = {
  macro: [{ sym: "^NDX" }, { sym: "BTC-KRW" }],
  watch: [{ code: "QLD", market: "US", accounts: [{ account: "main" }] }, { code: "BTC", market: "CRYPTO", accounts: [{ account: "crypto" }] }],
  crypto: { symbol: "BTC", goal: 0.5, qty: 0.49 },
};
const alerts = { items: [
  { code: "QLD", market: "US", account: "주 계좌", alerts: [] },
  { code: "BTC", market: "CRYPTO", account: "크립토 계좌", alerts: [] },
] };
const withFlag = (on, fn) => { globalThis.saHideCrypto = on; try { fn(); } finally { delete globalThis.saHideCrypto; } };

test("스위치가 꺼져 있으면 아무것도 빼지 않는다", () => withFlag(false, () => {
  assert.equal(boardWithoutCrypto(snapshot), snapshot);
  assert.equal(withoutCryptoAccounts(accounts), accounts);
  assert.deepEqual(Object.keys(levelsModel({ accounts, alerts }).accounts), ["main", "crypto"]);
}));

test("숨김이면 시세판의 비트코인 띠·코인 관심종목·목표 진행을 뺀다", () => withFlag(true, () => {
  const s = boardWithoutCrypto(snapshot);
  assert.deepEqual(s.macro.map(m => m.sym), ["^NDX"]);
  assert.deepEqual(s.watch.map(w => w.code), ["QLD"]);
  assert.equal(s.crypto, null);
  assert.equal(snapshot.macro.length, 2, "원본 스냅숏은 바꾸지 않는다");
}));

test("숨김이면 크립토 계좌·코인 관심가·코인 판단을 화면 모델에서 뺀다", () => withFlag(true, () => {
  const m = levelsModel({ accounts, alerts });
  assert.deepEqual(Object.keys(m.accounts), ["main"]);
  assert.deepEqual(m.alerts.items.map(i => i.code), ["QLD"]);
  const syms = cryptoSymbols(accounts);
  assert.equal(isCryptoRun("20261124-1824-BTC", syms), true);
  assert.equal(isCryptoRun("20261201-0930-QLD", syms), false);
}));


test("공유 자산만 비트코인 계좌를 포함하고 다른 계좌와 코인 관심가는 제외한다", () => withFlag(true, () => {
  const all = { ...accounts, bio: { holdings: [{ symbol: "PRIVATE_BIO" }] }, pension: { holdings: [{ symbol: "PRIVATE_DC" }] } };
  const shared = levelsModel({ accounts: all, alerts, sharedAssets: true });
  assert.deepEqual(Object.keys(shared.accounts), ["main", "crypto"]);
  assert.deepEqual(shared.alerts.items.map(i => i.code), ["QLD"]);
  assert.deepEqual(Object.keys(levelsModel({ accounts: all, alerts }).accounts), ["main", "bio", "pension"]);
  assert.equal(boardWithoutCrypto(snapshot).crypto, null);
  assert.equal(Object.keys(all).length, 4);
}));
