// 비트코인(코인) 숨김. 일반 보기와 시장에 적용한다. 가족 자산만 store.js에서 명시적으로 예외 처리한다.
// 데이터는 지우지 않고 화면에서만 뺀다. 다시 보이려면 그 줄을 false로 바꾸면 된다(시세판 번들을 다시 빌드할 필요 없음).
export const cryptoHidden = () => !!globalThis.saHideCrypto;

const isCryptoAccount = (key, a) => key === "crypto" || a?.kind === "crypto";

// 숨길 코인 종목 기호(크립토 계좌 보유 종목 + BTC)
export function cryptoSymbols(accounts) {
  const syms = new Set(["BTC"]);
  for (const [k, a] of Object.entries(accounts || {})) {
    if (isCryptoAccount(k, a)) for (const h of a?.holdings || []) if (h?.symbol) syms.add(h.symbol);
  }
  return syms;
}

// 계좌 설정에서 크립토 계좌를 뺀다
export function withoutCryptoAccounts(accounts) {
  if (!cryptoHidden() || !accounts) return accounts;
  return Object.fromEntries(Object.entries(accounts).filter(([k, a]) => !isCryptoAccount(k, a)));
}

// 판단 실행 id(예: 20261124-1824-BTC)가 코인 판단인지
export const isCryptoRun = (id, syms) => syms.has(String(id || "").split("-").slice(2).join("-"));

// 시세판 스냅숏에서 비트코인 띠·코인 관심종목·목표 진행을 뺀다
export function boardWithoutCrypto(s) {
  if (!cryptoHidden() || !s) return s;
  return {
    ...s,
    macro: (s.macro || []).filter(m => !/^BTC-/.test(m.sym || "")),
    watch: (s.watch || []).filter(w => w.market !== "CRYPTO" && !(w.accounts || []).some(a => a.account === "crypto")),
    crypto: null,
  };
}
