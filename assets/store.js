// 화면이 쓰는 데이터 모델. 저장소 파일을 읽어 판단·계좌·시세·관심가를 한 모양으로 맞춘다.
// 아래 순수 함수(mergeLevels·nearest·upcoming·valueAccount)는 test/store.test.mjs가 확인한다.
import { cryptoHidden, cryptoSymbols, withoutCryptoAccounts, isCryptoRun } from "./crypto-visibility.js";
import { applyQuoteExpiry } from "./freshness.js";
import { activePlanLines } from "./plan-lines.js";
import { shiftDay } from "./calendar-day.js";

export const DEC = {
  buy: { label: "매수", mark: "매수", seal: ["매", "수"], tone: "up", group: "buy" },
  split_buy: { label: "분할 매수", mark: "분할", seal: ["분", "할", "매", "수"], tone: "up", group: "buy" },
  hold: { label: "관망", mark: "관망", seal: ["관", "망"], tone: "flat", group: "hold" },
  trim: { label: "비중 축소", mark: "축소", seal: ["축", "소"], tone: "down", group: "sell" },
  sell: { label: "매도", mark: "매도", seal: ["매", "도"], tone: "down", group: "sell" },
  note: { label: "분석", mark: "분석", seal: ["분", "석"], tone: "flat", group: "note" }, // 결론 칸 없이 저장한 분석
};
export const ACCOUNT_ORDER = ["main", "bio", "pension", "crypto"];
const ACCOUNT_FALLBACK = { main: "주 계좌", bio: "바이오 계좌", pension: "퇴직연금", crypto: "크립토 계좌" };
const ACCOUNT_SHORT = { main: "주 계좌", bio: "바이오", pension: "퇴직연금", crypto: "크립토", toss: "토스증권", namu: "나무증권" };
// History-only brokers are an explicit allowlist, never part of the active account configuration.
export const HISTORICAL_BROKERS = ["toss", "namu"];
export function historicalAccountKeys(worth) {
  return HISTORICAL_BROKERS.filter(k => worth?.historical_accounts?.[k]?.terminal_zero === true &&
    Array.isArray(worth.v?.[k]) && worth.v[k].at(-1) === 0 &&
    accountLifecycle(worth,k)?.configuredNow === false);
}

// The archive group is atomic: never silently include just one broker.
export function historicalScopeKeys(worth, include = false, shared = false) {
  if (!include || shared) return [];
  const keys = historicalAccountKeys(worth);
  return keys.length === HISTORICAL_BROKERS.length ? keys : [];
}
export const state = { repo: null, model: null, strategy: null, loadedAt: 0 };

const KST = { timeZone: "Asia/Seoul" };
export const todayKST = () => new Date().toLocaleDateString("sv-SE", KST);

/* ---------- 큰 파일에서 화면에 쓰는 부분만 추리기 (data.js가 이 결과만 캐시한다) ---------- */
const sentences = (s, n) => String(s || "").split(/(?<=다\.)\s+/).slice(0, n).join(" ");
const pickBrief = b => ({
  meta: b.meta && { symbol: b.meta.symbol, name: b.meta.name, market: b.meta.market, currency: b.meta.currency, exchange: b.meta.exchange, collected_at: b.meta.collected_at },
  price: b.quote?.price ?? b.technical?.price_used ?? null,
  quote_at: b.quote?.asof ?? null,
  fx: b.fx?.usdkrw ?? null,
  portfolio: b.portfolio && {
    total_krw: b.portfolio.total_krw, cash_krw: b.portfolio.cash_krw, cash_usd: b.portfolio.cash_usd,
    effective_exposure_pct: b.portfolio.effective_exposure_pct,
    holdings: (b.portfolio.holdings || []).map(h => ({ symbol: h.symbol, weight_pct: h.weight_pct })),
  },
});
const pickDecision = d => ({ decision: d.decision, confidence: d.confidence, gist: sentences(d.rationale, 2) });
const pickAccount = a => ({ id: a.id, purpose: a.purpose, holdings: (a.holdings || []).map(h => ({ symbol: h.symbol })) });
// 평소 하루 변동(%): 마지막 날을 뺀 최근 종가들의 하루 등락 크기 평균. 20일이 안 되면 말하지 않는다.
export function usualMove(closes) {
  const c = Array.isArray(closes) ? closes.slice(0, -1) : [];
  if (c.length < 21 || !c.every(x => Number.isFinite(x) && x > 0)) return null;
  return c.slice(1).reduce((sum, x, i) => sum + Math.abs(x / c[i] - 1), 0) / (c.length - 1) * 100;
}
export const pickBoard = s => {
  const required = s.required_quotes || {};
  const delayed = new Set((s.stale_quotes || []).map(x => x.sym));
  const failed = new Set(s.errors || []);
  const fallbacks = new Set((s.quote_fallbacks || []).filter(x => x.source === "KIS").map(x => x.sym));
  const quotes = {};
  const invalid = (sym, date) => delayed.has(sym) || failed.has(sym) || !!(required[sym] && (!date || date < required[sym]));
  for (const w of s.watch || []) {
    const sym = w.yf || w.code;
    quotes[w.code] = { price: w.last, chg: w.chg_pct, usual: usualMove(w.spark), name: w.name, barDate: w.date || null,
      expectedDate: required[sym] || null, invalid: invalid(sym, w.date) || failed.has(w.code),
      verified: true, source: fallbacks.has(sym) ? "KIS" : "board", currency: w.market === "US" ? "USD" : "KRW" };
  }
  let fx = null;
  let fxStale = false, fxDate = null, fxExpectedDate = null;
  for (const m of s.macro || []) {
    if (m.sym === "KRW=X") {
      fxStale = invalid(m.sym, m.date);
      fx = fxStale ? null : m.last;
      fxDate = m.date || null;
      fxExpectedDate = required[m.sym] || null;
    }
    if (m.sym === "BTC-KRW" && !quotes.BTC) quotes.BTC = {
      price: m.last, chg: m.chg_pct, usual: usualMove(m.spark), name: m.name, barDate: m.date || null,
      expectedDate: required[m.sym] || null, invalid: invalid(m.sym, m.date),
      verified: true, source: "board", currency: "KRW" };
  }
  const stale = (Array.isArray(s.stale_quotes) ? s.stale_quotes : [])
    .filter(x => x && typeof x.sym === "string")
    .map(x => ({ sym: x.sym, date: x.date || null, expected: x.expected || null }));
  return { asof: s.asof, fx, fxStale, fxDate, fxExpectedDate, quotes, planLines: s.plan_lines || {}, errors: Array.isArray(s.errors) ? s.errors : [], stale };
};

function parseRunTime(id) {
  const m = id.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) : null;
}

function accountOf(run, accounts) {
  const entries = Object.entries(accounts || {}).filter(([, v]) => v && typeof v === "object" && Array.isArray(v.holdings));
  if (run.account?.id && accounts?.[run.account.id]) return run.account.id;
  if (run.account?.holdings) {
    const syms = new Set(run.account.holdings.map(h => h.symbol));
    let best = null, bestScore = 0;
    for (const [k, v] of entries) {
      const s = v.holdings.filter(h => syms.has(h.symbol)).length / Math.max(syms.size, v.holdings.length);
      if (s > bestScore) { best = k; bestScore = s; }
    }
    if (best) return best;
    const p = run.account.purpose || "";
    if (p.includes("퇴직연금")) return "pension";
    if (p.includes("바이오")) return "bio";
  }
  for (const [k, v] of entries) if (v.holdings.some(h => h.symbol === run.symbol)) return k;
  return "main";
}

// 판단은 최근 것부터 나눠 읽는다. 처음 FIRST_PAGE건, "더 불러오기"마다 MORE_PAGE건.
export const FIRST_PAGE = 20;
export const MORE_PAGE = 50;

// facts save가 analyses/에 남긴 분석. 첫 줄 주석에 결론이 있으면 판단으로, 없으면 분석 글로 읽는다.
export const analysisPath = id => `analyses/${id}.md`;
export function parseAnalysis(id, text) {
  const m = /^<!-- (\{.*\}) -->\r?\n/.exec(text || "");
  let x = {};
  try { x = m ? JSON.parse(m[1]) : {}; } catch { /* 결론을 못 읽어도 글은 보여 준다 */ }
  const at = x.at ? new Date(x.at) : parseRunTime(id);
  const symbol = x.symbol || id.split("-").slice(2).join("-");
  const market = x.market || (/^\d/.test(symbol) ? "KR" : "US");
  return {
    id, at, analysis: true, text: m ? text.slice(m[0].length) : text || "",
    brief: null, dec: { decision: DEC[x.decision] ? x.decision : "note" }, plan: null, premortem: null,
    account: x.account ? { id: x.account } : null,
    symbol, name: null, currency: market === "US" ? "USD" : "KRW",
    price: Number.isFinite(x.price) ? x.price : null, quoteAt: at,
  };
}
const isAnalysis = (repo, id) => repo.has(analysisPath(id)) && !repo.has(`runs/${id}/final_decision.json`);

export async function loadRun(repo, id) {
  if (isAnalysis(repo, id)) return parseAnalysis(id, await repo.text(analysisPath(id)));
  const p = f => `runs/${id}/${f}`;
  const [brief, dec, plan, account, pm] = await Promise.all([
    repo.json(p("brief.json"), "brief2", pickBrief),
    repo.json(p("final_decision.json"), "dec1", pickDecision),
    repo.json(p("plan.json")),
    repo.has(p("account.json")) ? repo.json(p("account.json"), "acc1", pickAccount) : null,
    repo.has(p("premortem.json")) ? repo.json(p("premortem.json"), "pm1", x => ({ verdict: x.verdict })) : null,
  ]);
  const meta = brief?.meta || {};
  const at = meta.collected_at ? new Date(meta.collected_at) : parseRunTime(id);
  return {
    id, at, brief, dec, plan, account, premortem: pm,
    symbol: meta.symbol || id.split("-").slice(2).join("-"),
    name: meta.name || null,
    exchange: meta.exchange,
    currency: meta.currency || (meta.market === "KR" ? "KRW" : "USD"),
    price: brief?.price ?? plan?.price_now ?? null,
    quoteAt: brief?.quote_at ? new Date(brief.quote_at) : at,
  };
}

// 종목별 가장 최근 시세만 남긴다: 판단 시점, 가격 알림 점검, 시세판 수집 중 가장 늦은 것
function putQuote(quotes, sym, q) {
  if (q.price != null && (!quotes[sym] || (q.at && q.at > quotes[sym].at))) quotes[sym] = q;
}

// 새로 읽은 판단을 모델에 넣는다. 이름은 시세판·알림 설정의 한글 이름이 있으면 그것을 쓴다.
function absorb(m, runs) {
  for (const r of runs) {
    if (m.byId.has(r.id)) continue;
    if (r.name && !m.names[r.symbol]) m.names[r.symbol] = r.name;
    r.name = m.names[r.symbol] || r.symbol;
    r.accountKey = accountOf(r, m.accounts);
    putQuote(m.quotes, r.symbol, { price: r.price, at: r.quoteAt, currency: r.currency });
    m.byId.set(r.id, r);
  }
  m.runs = [...m.byId.values()].sort((a, b) => b.id.localeCompare(a.id));
}

// 계좌·관심가·시세(이름 포함). 판단 일지와 시세판 홈이 같이 쓴다. 이름은 시세판 < 알림 설정 순으로 덮어쓴다(뒤쪽이 한글 이름).
export function levelsModel({ accounts, alerts, alertState, board, sharedAssets = false }) {
  // 비트코인 숨김이면 크립토 계좌와 코인 관심가를 화면 모델에서 뺀다(원본 파일은 그대로)
  if (cryptoHidden()) {
    const syms = cryptoSymbols(accounts);
    const cryptoLabels = new Set(Object.values(accounts || {}).filter(a => a?.kind === "crypto").map(a => a.label));
    if (!sharedAssets) accounts = withoutCryptoAccounts(accounts);
    if (alerts?.items) alerts = { ...alerts, items: alerts.items.filter(it => it.market !== "CRYPTO" && !syms.has(it.code) && !cryptoLabels.has(it.account) && it.account !== "crypto") };
  }
  // Shared assets allow only the main and Bitcoin accounts; the market and journal keep the global crypto filter.
  if (sharedAssets) accounts = Object.fromEntries(Object.entries(accounts || {}).filter(([key]) => key === "main" || key === "crypto"));
  const names = {};
  for (const [code, q] of Object.entries(board?.quotes || {})) if (q.name) names[code] = q.name;
  for (const it of alerts?.items || []) names[it.code] = it.name;
  const quotes = {};
  const checked = alertState?.checked_at ? new Date(alertState.checked_at) : null;
  const marketByCode = new Map((alerts?.items || []).map(it => [it.code,it.market]));
  for (const [code, q] of Object.entries(alertState?.quotes || {})) {
    const market = marketByCode.get(code);
    const currency = market === "US" ? "USD" : board?.quotes?.[code]?.currency || "KRW";
    putQuote(quotes, code, { price: q?.price, at: checked, currency, source: "alert", verified: false });
  }
  const boardAt = board?.asof ? new Date(board.asof) : null;
  for (const [code, q] of Object.entries(board?.quotes || {})) putQuote(quotes, code, { ...q, at: boardAt });
  // 알림 시세·옛 판단 시세가 더 최근에 수집됐더라도, 검증 실패한 종가를
  // '현재 평가액'에 다시 투입할 수는 없다.
  for (const [code, q] of Object.entries(board?.quotes || {})) {
    if (q.invalid) quotes[code] = { ...quotes[code], invalid: true, verified: false, barDate: q.barDate };
  }
  return { accounts: accounts || {}, alerts, alertState, names, quotes, boardAt,
    planLines: sharedAssets ? {} : board?.planLines || {},
    boardErrors: board?.errors || [], boardStale: board?.stale || [], fx: board?.fx || null,
    fxStale: !!board?.fxStale, fxDate: board?.fxDate || null, fxExpectedDate: board?.fxExpectedDate || null };
}

// 같은 문서의 시장이 이미 받은 시세를 자산·오늘에도 적용한다. 계좌·주문·이력은 그대로 두고
// 기존 읽기와 똑같은 우선순위(시세·알림·판단), 환율 및 지연 검증을 다시 거친다.
export function adoptMarketSnapshot(model, snapshot, {sharedAssets=false}={}) {
  if (!model || !snapshot || !(Date.parse(snapshot.asof) > (+model.boardAt || 0))) return false;
  const board = pickBoard(applyQuoteExpiry(snapshot));
  const refreshed = { ...levelsModel({ ...model, board, sharedAssets }), byId: new Map() };
  absorb(refreshed, model.runs.map(run => ({ ...run })));
  Object.assign(model, refreshed, { boardError: null });
  return true;
}

// 못 받은 것을 '없음'으로 적지 않는다.
export const noBoardText = model => model?.boardError ? "시세를 읽지 못함" : "시세 수집 이력 없음";

// 수집 시각은 마지막 거래 시각이 아니다. 휴장일에도 올바르게 설명하도록 나누어 반환한다.
export function quoteStatus(model, now = new Date()) {
  const asof = model?.boardAt instanceof Date && Number.isFinite(model.boardAt.getTime()) ? model.boardAt : null;
  const ageMinutes = asof ? Math.max(0, Math.floor((now.getTime() - asof.getTime()) / 60_000)) : null;
  const errors = Array.isArray(model?.boardErrors) ? model.boardErrors : [];
  const stale = Array.isArray(model?.boardStale) ? model.boardStale : [];
  return { asof, ageMinutes, errors, stale,
    level: errors.length || stale.length ? "error" : ageMinutes == null ? "missing" : ageMinutes >= 30 ? "old" : "ok" };
}

export async function loadModel(repo, onProgress = () => {}, count = FIRST_PAGE) {
  const head = await repo.index();
  const ids = [...new Set(repo.list("runs/").map(p => p.split("/")[1]))].filter(id => id && !/test/i.test(id)).sort().reverse();
  // 판단까지 간 실행만 목록에 둔다(데이터 수집만 한 실행, 궁금해서 돌린 참고용 판단은 뺀다). 파일 목록만 보면 알 수 있어 읽지 않는다.
  const finished = ids.filter(id => repo.has(`runs/${id}/final_decision.json`));
  const isRef = id => repo.has(`runs/${id}/reference.json`);
  const analyses = repo.list("analyses/").map(p => /^analyses\/(\d{8}-\d{4}-[^/]+)\.md$/.exec(p)?.[1]).filter(id => id && isAnalysis(repo, id));
  const [accounts, alerts, alertState, scorecard, notes, openOrders, disclosureAt, board, worth] = await Promise.all([
    repo.json("config/accounts.json"),
    repo.json("config/price_alerts.json"),
    repo.json("reports/alerts_state.json"),
    repo.json("reports/scorecard.json"),
    repo.json("config/scorecard_notes.json"),
    repo.json("config/open_orders.json"),
    repo.watchedAt?.() ?? null,
    repo.board("market--snapshot.json", pickBoard),
    repo.board("networth--history.json"),
    repo.usePack("reports/runs_pack.json"),
  ]);
  // 비트코인 숨김이면 코인 판단도 기록·성적에서 뺀다
  const syms = cryptoHidden() ? cryptoSymbols(accounts) : new Set();
  const hiddenRun = id => cryptoHidden() && isCryptoRun(id, syms);
  const runIds = finished.filter(id => !isRef(id) && !hiddenRun(id));
  const doneIds = [...runIds, ...analyses.filter(id => !hiddenRun(id))].sort().reverse();
  const first = doneIds.slice(0, count);
  let loaded = 0;
  onProgress(0, first.length);
  const runs = await Promise.all(first.map(id => loadRun(repo, id).then(r => (onProgress(++loaded, first.length), r))));
  // 판단 기록의 이름은 시세판·알림 설정 이름이 둘 다 없을 때만
  const m = {
    ...levelsModel({ accounts, alerts, alertState, board }),
    boardError: repo.boardError || null,
    head, doneIds, shown: first.length, collectOnly: ids.length - finished.length, refCount: finished.length - runIds.length,
    runs: [], byId: new Map(),
    // 성적표가 아직 다시 채점되기 전이어도 참고용 판단은 성적에서 뺀다
    scorecard: (scorecard || []).filter(s => !isRef(s.run) && !hiddenRun(s.run)), byRun: Object.fromEntries((scorecard || []).map(s => [s.run, s])),
    disclosureAt,
    notes: notes || {}, openOrders: (openOrders?.orders || []).filter(o => !(cryptoHidden() && (o.market === "CRYPTO" || syms.has(o.code)))), worth,
  };
  absorb(m, runs); // 최근 것부터 넣어 같은 종목이면 최근 판단의 이름이 남는다(시세는 시각으로 고른다)
  // 옛 판단의 환율은 자산 '현재' 원화 환산에 사용하지 않는다.
  return m;
}

// 자산 탭 전용 경량 로딩. 수천 개의 runs 파일 트리와 최근 판단 20건은 기록 탭을 열 때만 읽는다.
export async function loadAssetModel(repo, { sharedAssets = false } = {}) {
  // Complete the entire read batch before surfacing a connection failure.
  // Retrying or reloading while old parallel board requests are still in flight
  // can leave obsolete reads running alongside the next connection.
  const results = await Promise.allSettled([
    repo.headOnly(),
    repo.raw("config/accounts.json"),
    repo.raw("config/price_alerts.json"),
    repo.raw("reports/alerts_state.json"),
    repo.board("market--snapshot.json", pickBoard),
    repo.board("networth--history.json"),
  ]);
  const failed = results.find(x=>x.status==="rejected");
  if (failed) throw failed.reason;
  const [head, accounts, alerts, alertState, board, worth] = results.map(x=>x.value);
  const base = levelsModel({ accounts, alerts, alertState, board, sharedAssets });
  // 일부 시세가 빠졌다고 수천 개 판단 파일 트리와 최근 20건을 내려받지 않는다.
  // 계좌의 마지막 평가 이력(worth.v)을 대체 총액으로 쓰며, 없다면 미확인으로 표시한다.
  return {
    ...base,
    boardError: repo.boardError || null,
    head, worth, light: true,
    doneIds: [], shown: 0, collectOnly: 0, refCount: 0,
    runs: [], byId: new Map(), scorecard: [], byRun: {}, notes: {}, openOrders: [],
  };
}

// 목록에 보이는 판단: 최근부터 끊김 없이 읽은 만큼
export const shownRuns = () => {
  const m = state.model;
  return m.doneIds.slice(0, m.shown).map(id => m.byId.get(id)).filter(Boolean);
};
export const moreLeft = () => state.model.doneIds.length - state.model.shown;

export async function loadMoreRuns(n = MORE_PAGE) {
  const m = state.model;
  const next = m.doneIds.slice(m.shown, m.shown + n);
  absorb(m, await Promise.all(next.filter(id => !m.byId.has(id)).map(id => loadRun(state.repo, id))));
  m.shown += next.length;
}

// 성적표 등에서 아직 읽지 않은 판단 하나를 열 때(참고용 판단도 주소로는 열린다). 판단까지 가지 않은 실행이면 null.
export async function ensureRun(id) {
  const m = state.model, repo = state.repo;
  if (m.byId.has(id)) return m.byId.get(id);
  if (!repo.has(`runs/${id}/final_decision.json`) && !isAnalysis(repo, id)) return null;
  absorb(m, [{ ...await loadRun(repo, id), reference: repo.has(`runs/${id}/reference.json`) }]);
  return m.byId.get(id);
}

/* ---------- 계좌 ---------- */
export const accountLabel = k => state.model?.accounts?.[k]?.label || ACCOUNT_FALLBACK[k] || ACCOUNT_SHORT[k] || k;
// 자산 탭의 묶음: 바로 쓸 수 있는 돈(계좌)과 묶여 있는 장기 자금(연금·코인). 퇴직연금은 55세 전에 못 빼고,
// 코인은 목표 수량까지 모으는 장기 자산이라 유동 자산 합계에 넣지 않는다.
export const LONG_TERM = ["pension", "crypto"];
export const accountGroup = (accounts, long) => accountKeys(accounts).filter(k => LONG_TERM.includes(k) === long);

// 주문·관심가 원본의 계좌 칸은 계좌 키(bio)일 수도, 이름일 수도 있다.
export const accountName = v => state.model?.accounts?.[v] || ACCOUNT_ORDER.includes(v) ? accountLabel(v) : v || "";
// 칩·좁은 칸에 쓰는 짧은 이름
export const accountShort = k => ACCOUNT_SHORT[k] || accountLabel(k);
export function accountKeys(accounts) {
  return [...ACCOUNT_ORDER.filter(k => accounts[k]?.holdings), ...Object.keys(accounts).filter(k => !ACCOUNT_ORDER.includes(k) && accounts[k]?.holdings)];
}

// 계좌 평가: 모든 보유 종목의 시세(와 달러면 환율)가 있으면 지금 시세로, 하나라도 없으면 최근 분석 시점 값으로.
export function valueAccount(a, quotes, fx, snapshot, { requireVerified = false } = {}) {
  const rows = a.holdings.map(h => {
    const q = quotes[h.symbol] || null;
    const usable = q && Number.isFinite(q.price) && q.price > 0 && !q.invalid && (!requireVerified || q.verified);
    const k = h.currency === "USD" ? (Number.isFinite(fx) && fx > 0 ? fx : null) : 1;
    return {
      h, q,
      value: h.qty === 0 ? 0 : usable && k && Number.isFinite(h.qty * q.price * k) && Number.isFinite(h.qty) ? h.qty * q.price * k : null,
      pl: usable && Number.isFinite(h.avg_price) && h.avg_price > 0 ? (q.price / h.avg_price - 1) * 100 : null,
    };
  });
  const validFx = Number.isFinite(fx) && fx > 0;
  const cashMissingFx = !!a.cash_usd && !validFx;
  // Optional omitted currency balances retain the existing zero convention.
  const cashValue = (a.cash_krw ?? 0) + (a.cash_usd ?? 0) * (validFx ? fx : 0);
  const cash = cashMissingFx || !Number.isFinite(a.cash_krw ?? 0) || !Number.isFinite(a.cash_usd ?? 0) || !Number.isFinite(cashValue) ? null : cashValue;
  const calculated = rows.every(r => Number.isFinite(r.value)) && cash != null ? rows.reduce((s, r) => s + r.value, 0) + cash : null;
  const live = Number.isFinite(calculated);
  const total = live ? calculated : Number.isFinite(snapshot?.total_krw) ? snapshot.total_krw : null;
  for (const r of rows) {
    r.weight = live && total ? r.value / total * 100 : snapshot?.holdings?.find(x => x.symbol === r.h.symbol)?.weight_pct ?? null;
  }
  return { rows, cash, total, live, cashMissingFx, cashPct: cash != null && total ? cash / total * 100 : null };
}

// A v1 producer contract is authoritative only if the entire account timeline is valid.
const lifecycleMemo = new WeakMap();
export function accountLifecycle(worth, key) {
  if (!worth?.lifecycle) return null; // legacy producer
  if (!lifecycleMemo.has(worth)) lifecycleMemo.set(worth, new Map());
  const memo = lifecycleMemo.get(worth);
  if (memo.has(key)) return memo.get(key);
  const raw = worth.lifecycle.accounts?.[key], n = worth.t?.length || 0;
  const segments = raw?.segments;
  let result = { invalid: true };
  if (worth.lifecycle.version === 1 && Array.isArray(segments) && segments.length &&
      segments[0]?.[0] === 0 && segments.every((r,i)=>Array.isArray(r) && Number.isInteger(r[0]) &&
        r[0]>=0 && r[0]<n && (!i || r[0]>segments[i-1][0]) &&
        ["config","trade_history","unobserved"].includes(r[1]))) {
    const sources = Array(n);
    segments.forEach(([start,source],i)=>sources.fill(source,start,segments[i+1]?.[0] ?? n));
    const first = sources.findIndex(x=>x!=="unobserved"), last = sources.findLastIndex(x=>x!=="unobserved");
    if ((first<0?null:first)===raw.first_observed_index && (last<0?null:last)===raw.last_observed_index &&
        typeof raw.configured_now==="boolean") result={sources,first,last,configuredNow:raw.configured_now};
  }
  memo.set(key,result);
  return result;
}
// Date strings are producer observations, never inferred from the valuation slot.
function observationDate(value, maxDay) {
  return typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value && value<=maxDay ? value : null;
}
function historicalFx(w,i) {
  for(let j=i;j>=0;j--){
    const fx=w.fx?.[j];
    if(Number.isFinite(fx)&&fx>0){
      const fxSlotDate=w.t[j],fxDate=w.price_basis?.version===1?observationDate(w.price_basis.fx?.[j],fxSlotDate):null;
      return {fx,fxDate,fxSlotDate};
    }
  }
  return {fx:null,fxDate:null,fxSlotDate:null};
}
// BTC 입금일 종가로 계산된 과거 평단을 동일 수량 구간에서만 이어 쓴다.
// 실제 평단, 수량 변경, 미관측 구간은 덮거나 건너뛰지 않는다.
function btcHistoryAverage(w, i, qty) {
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isInteger(i) || i < 0) return null;
  const rows = w?.pos?.crypto;
  if (!Array.isArray(rows)) return null;
  const life = accountLifecycle(w, "crypto");
  if (life?.invalid || life?.sources[i] === "unobserved") return null;
  const firstObserved = life ? life.sources.lastIndexOf("unobserved", i) + 1 : 0;
  for (let j = rows.length - 1; j >= 0; j--) {
    const p = rows[j];
    if (p[0] > i) continue;
    if (p[0] < firstObserved || p[1]?.BTC !== qty) return null;
    const avg = p[4]?.BTC;
    if (Number.isFinite(avg) && avg > 0) return avg;
  }
  return null;
}

export function accountView(key) {
  const m = state.model;
  const config = m.accounts[key];
  if (!config && historicalAccountKeys(m.worth).includes(key)) {
    return {key,a:{label:accountShort(key),holdings:[],cash_krw:0,cash_usd:0},rows:[],cash:0,total:0,
      live:true,fx:m.fx,cashPct:null,snap:null,historyOnlyZero:true};
  }
  const a = key === "crypto" ? {...config, holdings: config.holdings.map(h => {
    if (h.symbol !== "BTC" || h.currency !== "KRW" || (Number.isFinite(h.avg_price) && h.avg_price > 0)) return h;
    const avg = btcHistoryAverage(m.worth, (m.worth?.t?.length || 0) - 1, h.qty);
    return avg == null ? h : {...h, avg_price: avg};
  })} : config;
  const snap = m.runs.find(r => r.accountKey === key && r.brief?.portfolio?.holdings?.length);
  const history = m.worth?.v?.[key];
  const life = accountLifecycle(m.worth,key);
  const last = life?.invalid || life?.sources.at(-1)==="unobserved" ? -1 : history?.findLastIndex(v => Number.isFinite(v)) ?? -1;
  const fallback = life?.invalid || life?.sources.at(-1)==="unobserved" ? null : last >= 0 ? { total_krw: history[last] } : snap?.brief.portfolio;
  const value = valueAccount(a, m.quotes, m.fx, fallback, { requireVerified: true });
  if (value.live) return {key,a,snap,...value,fx:m.fx};
  if (last >= 0) {
    const date=m.worth.t[last], total=history[last], historical=viewOn(key,last);
    // Reuse an internally consistent historical composition only. Published
    // net worth is rounded to KRW; do not combine it with current holdings.
    if (historical && !historical.compositionUnavailable && Number.isFinite(historical.total) &&
        Number.isFinite(historical.cash) && historical.rows.every(r=>Number.isFinite(r.value))) {
      return {...historical,total,fallbackWorthDate:date,snap:null};
    }
    const fx=historical?.fx ?? historicalFx(m.worth,last).fx;
    return {key,a:{...a,holdings:[],cash_krw:0,cash_usd:0},rows:[],cash:null,cashPct:null,
      total,live:false,snap:null,fallbackWorthDate:date,fx,historyMissing:true,compositionUnavailable:true};
  }
  // A legacy decision snapshot has no verified historical FX or matched positions.
  return {key,a:{...a,holdings:[],cash_krw:0,cash_usd:0},rows:[],cash:null,cashPct:null,
    total:value.total,live:false,snap,fx:null,historyMissing:true,compositionUnavailable:true};
}

// 한 계좌만 시세가 지연돼 마지막 평가 이력으로 물러나면, 함께 보는 계좌도 같은 날 이력으로 맞춘다.
// 현재 값과 이력을 섞지 않으면서 합계를 비워 두지 않는다. 같은 날 값이 없는 계좌가 있으면 그대로 둔다.
export function alignedViews(keys) {
  const views = keys.map(accountView);
  const dates = new Set(views.filter(v => v.fallbackWorthDate).map(v => v.fallbackWorthDate));
  if (dates.size !== 1 || !views.some(v => v.live && !v.historyOnlyZero)) return views;
  const [date] = dates, i = state.model.worth.t.indexOf(date);
  const aligned = views.map(v => {
    if (!v.live || v.historyOnlyZero) return v;
    const past = viewOn(v.key, i);
    return Number.isFinite(past?.total) ? { ...past, fallbackWorthDate: date } : null;
  });
  return aligned.every(Boolean) ? aligned : views;
}

// 지난 어느 날(worth.t의 i번째)의 계좌 구성: networth의 pos(바뀐 날마다 보유 수량·현금)와 px(그날 종가)로 다시 잰다.
// 평단·수익률도 그날 값(pos의 넷째 칸). 그날 아직 없던 계좌는 빈 구성. 기록에 보유가 없으면(예전 자료) null
export function viewOn(key, i) {
  const m = state.model, w = m.worth, rows = w?.pos?.[key];
  if (!rows) return null;
  const cfg = m.accounts[key] || { label: w.labels?.[key] || key, holdings: [] };
  const life = accountLifecycle(w,key);
  if (life?.invalid || life?.sources[i]==="unobserved") {
    return {key,a:{...cfg,holdings:[],cash_krw:0,cash_usd:0},rows:[],cash:null,total:null,live:false,on:w.t[i],historyMissing:true,lifecycleSource:"unobserved"};
  }
  let p = null;
  for (const r of rows) { if (r[0] <= i) p = r; else break; }
  const {fx,fxDate,fxSlotDate}=historicalFx(w,i);
  const price = s => {
    const e = w.px?.[s];
    if (!e || !Array.isArray(e[1])) return null;
    for (let j = Math.min(i - e[0], e[1].length - 1); j >= 0; j--) {
      const x = e[1][j];
      if (Number.isFinite(x) && x > 0) {
        const slotDate=w.t[e[0]+j] || null, basis=w.price_basis?.px?.[s];
        const barDate=w.price_basis?.version===1 && basis?.[0]===e[0] ?
          observationDate(basis[1]?.[j],slotDate) : null;
        return { price:x, barDate, slotDate };
      }
    }
    return null;
  };
  const order = s => { const k = (cfg.holdings || []).findIndex(h => String(h.symbol) === s); return k < 0 ? 1e9 : k; };
  const out = Object.entries(p?.[1] || {}).sort((x, y) => order(x[0]) - order(y[0])).map(([s, qty]) => {
    const conf = (cfg.holdings || []).find(h => String(h.symbol) === s) || {};
    const currency = w.cur?.[s] || conf.currency || (/^\d/.test(s) ? "KRW" : "USD");
    const q = price(s), px = q?.price, k = currency === "USD" ? fx : 1;
    const recordedAvg = p[4]?.[s];
    const avg = Number.isFinite(recordedAvg) && recordedAvg > 0 ? recordedAvg :
      key === "crypto" && s === "BTC" && currency === "KRW" ? btcHistoryAverage(w, i, qty) : null; // 받은 날 종가 기반 평단 포함
    return { h: { ...conf, symbol: s, qty, currency, avg_price: avg }, q, value: px != null && k && Number.isFinite(qty * px * k) ? qty * px * k : null, pl: px != null && Number.isFinite(avg) && avg > 0 ? (px / avg - 1) * 100 : null };
  });
  const cashMissingFx = !!p?.[3] && !fx;
  const cashValue = p && p[2] == null ? null : p ? p[2] + (p[3] ? p[3] * fx : 0) : 0;
  const cash = cashMissingFx || !Number.isFinite(cashValue) ? null : cashValue;
  const calculated = cash != null && out.every(r => Number.isFinite(r.value)) ? cash + out.reduce((t, r) => t + r.value, 0) : null;
  const published=w.v?.[key]?.[i];
  const total = !p || (life && !Number.isFinite(published)) ? null : Number.isFinite(published) ? published : Number.isFinite(calculated) ? calculated : null;
  // Source networth.py rounds total/KRW cash to whole won, USD cash and FX
  // to cents, and prices >=1000 to integers (otherwise cents). Bound the
  // product error using the sum of individual rounding errors, including
  // the cross term. A rounded quote of 1000 may originate on either side.
  let roundingBound=1;
  if(p && Number.isFinite(fx) && fx>0) roundingBound+=Math.abs(p[3]||0)*0.005+0.005*(fx+0.005);
  for(const r of out){
    const px=r.q?.price, qty=r.h.qty;
    if(!Number.isFinite(px)||!Number.isFinite(qty)) continue;
    const dp=px>=999.5?0.5:0.005;
    roundingBound+=Math.abs(qty)*(r.h.currency==="USD"&&fx ? dp*fx+Math.abs(px)*0.005+dp*0.005 : dp);
  }
  const compositionUnavailable = !Number.isFinite(calculated) || !Number.isFinite(total) ||
    !Number.isFinite(roundingBound) || Math.abs(calculated-total)>roundingBound;
  const compositionApproximate = !compositionUnavailable && Math.abs(calculated-total)>1;
  out.forEach(r => { r.weight = !compositionUnavailable && total && r.value != null ? r.value / total * 100 : null; });
  return { key, a: { ...cfg, cash_krw: p?.[2] || 0, cash_usd: p?.[3] || 0 }, rows: out, cash, cashMissingFx, cashPct: !compositionUnavailable && cash != null && total ? cash / total * 100 : null, compositionUnavailable, compositionApproximate, roundingBound, total, live: false, snap: null, on: w.t[i], fx, fxDate, fxSlotDate, lifecycleSource:life?.sources[i] || null };
}

/* ---------- 평가액 추이 (board-data networth--history.json, 시세판을 열 때마다 다시 계산) ----------
   worth.v[계좌][i] = 그날 평가액, worth.f[계좌][i] = 그날 순입출금(입금 +, 출금·증여 −).
   투자손익 = 기말 − 기초 − 그 사이 순입출금, 투자원금 = 기초 + 순입출금, 투자수익률 = 투자손익 ÷ 투자원금(증권사 투자성과와 같은 식). */

// key: 계좌 하나, 계좌 목록(합계), "all". win: {from, to} 날짜(없으면 처음·끝). now({계좌: 지금 평가액})를 주면 끝이 오늘일 때 지금 값을 붙인다.
// 계좌가 기간 중에 처음 생기면 그날 평가액을 입금으로 본다(합계에 계좌가 더해져도 손익이 되지 않게).
// 달러 기준 추이: 그날 환율로 평가액·입출금을 달러로 바꾼다. 실현손익·배당은 달러 원가로 다시 잰 값(networth의 *_usd).
// 환율이 없는 날은 앞 날 환율. 기록에 환율이 없으면(예전 자료) null
const usdMemo = new WeakMap();

// 오늘 입출금/신규 매수 정보가 아직 history에 반영되지 않았으면 평가액 차이를
// 전부 투자손익으로 오해한다. 마지막 이력의 보유 수량과 현금이 현재 설정과
// 일치하는 계좌만 '지금' 평가액을 추이에 추가한다.
export function livePositionsMatch(worth, accounts, keys) {
  if (!worth?.t?.length || !worth.pos) return false;
  const end = worth.t.length - 1;
  const equal = (a, b, tolerance = 1e-7) => Number.isFinite(+a) && Number.isFinite(+b) && Math.abs(+a - +b) <= tolerance;
  return keys.every(k => {
    const life = accountLifecycle(worth,k);
    if (historicalAccountKeys(worth).includes(k)) {
      const record = worth.pos[k]?.at(-1);
      return !!record && record[0] <= end && !Object.values(record[1] || {}).some(Boolean) &&
        record[2] === 0 && record[3] === 0 && !life?.invalid && life?.sources[end] !== "unobserved";
    }
    if (life?.invalid || life?.sources[end]==="unobserved" || life?.configuredNow===false) return false;
    const records = worth.pos[k], account = accounts?.[k];
    if (!records?.length || !account?.holdings) return false;
    const record = [...records].reverse().find(x => x[0] <= end);
    if (!record) return false;
    const held = Object.fromEntries(account.holdings.filter(h => h.qty).map(h => [h.symbol, h.qty]));
    const prev = Object.fromEntries(Object.entries(record[1] || {}).filter(([, qty]) => qty));
    if (Object.keys(held).length !== Object.keys(prev).length ||
        !Object.entries(held).every(([sym, qty]) => equal(qty, prev[sym]))) return false;
    return equal(account.cash_krw || 0, record[2] || 0, 1) && equal(account.cash_usd || 0, record[3] || 0, 0.01);
  });
}
export function inUsd(worth) {
  if (!worth?.fx?.some(x => x)) return null;
  if (usdMemo.has(worth)) return usdMemo.get(worth);
  // Invalid non-null cash flows must not become null (and then implicit zero)
  // during FX conversion. Preserve the original arithmetic contract by withholding USD.
  if (Object.values(worth.f || {}).some(a=>!Array.isArray(a) || a.some(x=>x!=null && !Number.isFinite(x)))) return null;
  let last = null;
  const fx = worth.t.map((_, i) => { const x = worth.fx[i]; if (Number.isFinite(x) && x > 0) last = x; return last; });
  const conv = o => Object.fromEntries(Object.entries(o || {}).map(([k, a]) => [k, a.map((x, i) => Number.isFinite(x) && fx[i] ? x / fx[i] : null)]));
  // Missing leading FX cannot turn an existing account into a fictitious new one.
  if (Object.values(worth.v || {}).some(a => a.some((x, i) => Number.isFinite(x) && !fx[i]))) return null;
  const out = { ...worth, v: conv(worth.v), f: conv(worth.f), realized: worth.realized_usd, income: worth.income_usd };
  usdMemo.set(worth, out);
  return out;
}

export function worthSeries(worth, key, win = {}, now = null, today = todayKST(), { verifiedLive = false } = {}) {
  const empty = { points: [], marks: [], sum: null };
  if (!worth?.t?.length) return empty;
  const keys = Array.isArray(key) ? [...new Set(key)] : key === "all" ? Object.keys(worth.v || {}) : [key];
  // Never present a subset as the return of the selected scope. Leading nulls
  // within an existing series still represent the existing new-account policy.
  const missing = keys.filter(k => !Array.isArray(worth.v?.[k]) || !worth.v[k].some(Number.isFinite));
  if (!keys.length || missing.length) return { ...empty, missing };
  const first = Object.fromEntries(keys.map(k => [k, worth.v[k].findIndex(Number.isFinite)]));
  const end = win.to || worth.t.at(-1);
  if (win.from && (win.from > end || win.from > worth.t.at(-1))) return empty;
  // 기간을 움직일 때 수년 치 모든 날짜의 객체를 매번 생성하지 않는다.
  // 시작일 직전 종가 한 건은 기초 평가액 계산을 위해 유지한다.
  const startAt = win.from ? Math.max(0, worth.t.findIndex(t => t >= win.from) - 1) : 0;
  // Where positions prove the account already existed, leading missing
  // valuations are data loss, not evidence of an account opening.
  const lifecycle = Object.fromEntries(keys.map(k=>[k,accountLifecycle(worth,k)]));
  const historical = new Set(historicalAccountKeys(worth));
  const archiveGaps = new Set();
  const endIndex = worth.t.findLastIndex(t => t <= end);
  const incomplete = keys.filter(k => {
    const life = lifecycle[k];
    if (life?.invalid) return true;
    if (life) {
      for (let i=startAt;i<worth.t.length && worth.t[i]<=end;i++) {
        const observed=life.sources[i]!=="unobserved";
        // A leading unobserved period may predate the data. It is not a
        // verified opening; never bridge later absences or missing valuations.
        if (observed && !Number.isFinite(worth.v[k][i])) {
          // Verified archive cash flows allow endpoint P&L despite interior
          // missing market bars. No invented quote; chart keeps a gap.
          if (!historical.has(k) || i === startAt || i === endIndex || i === life.first) return true;
          archiveGaps.add(k);
        }
        if (!observed && (Number.isFinite(worth.v[k][i]) || (life.first>=0 && i>=life.first))) return true;
      }
      if (life.first<0 || worth.t[life.first]>end) return true;
    }
    const positionStart = worth.pos?.[k]?.[0]?.[0];
    return Number.isInteger(positionStart) && positionStart < first[k] &&
      first[k] > startAt && worth.t[Math.max(positionStart,startAt)] <= end;
  });
  if (incomplete.length) return { ...empty, missing: incomplete };
  let rows = [];
  for (let i = startAt; i < worth.t.length && worth.t[i] <= end; i++) {
    const t = worth.t[i];
    const by = {}, fl = {};
    for (const k of keys) {
      if (first[k] < 0 || i < first[k]) continue; // 아직 설정에 없던 계좌
      by[k] = Number.isFinite(worth.v[k][i]) ? worth.v[k][i] : null;
      // 처음 생긴 날은 그날 평가액 전부가 들어온 돈(그날 거래내역 입출금은 그 안에 있다)
      const flow = worth.f?.[k]?.[i];
      // The producer emits numeric flows even on zero-flow days. Missing or
      // null means unknown, never zero. Do not manufacture investment gain.
      if (!Number.isFinite(flow)) return { ...empty, invalid: true, missingFlow: [k] };
      fl[k] = i === first[k] ? worth.v[k][i] : flow;
    }
    rows.push({ t, by, fl });
  }
  // 기초는 시작일 전날 마감 값(증권사 투자성과와 같이 시작일 하루치 손익도 기간에 넣는다)
  const lead = rows.findIndex(r => Object.keys(r.by).length);
  if (lead < 0) return empty;
  rows = rows.slice(lead);
  // 최신 계좌 평가액이 하나라도 누락되면 과거 총액과 섞지 않는다.
  let liveEnd = false; // Existing endpoint uses current quotes, even if it has today's dated slot.
  if (verifiedLive && now && end >= worth.t.at(-1) && keys.length &&
      keys.every(k => Number.isFinite(now[k]))) {
    const by = Object.fromEntries(keys.map(k => [k, now[k]]));
    if (rows.at(-1).t === today) rows.at(-1).by = { ...rows.at(-1).by, ...by };
    else rows.push({ t: "지금", by, fl: {} });
    liveEnd = true;
  }
  // 생긴 계좌 중 하나라도 그날 값이 비면 그날 합계도 비운다
  const total = by => { const v = Object.values(by); const sum = v.reduce((a, b) => a + b, 0); return v.length && v.every(Number.isFinite) && Number.isFinite(sum) ? sum : null; };
  const i0 = rows.findIndex(r => total(r.by) != null);
  if (i0 < 0) return empty;
  const base = total(rows[i0].by);
  let cum = 0;
  const points = rows.map((r, i) => {
    if (i > i0) cum += Object.values(r.fl).reduce((a, b) => a + b, 0);
    return { t: r.t, v: total(r.by), p: i < i0 ? null : base + cum }; // p = 그날까지 투자원금
  });
  const i1 = points.length - 1 - [...points].reverse().findIndex(p => p.v != null);
  const flows = points[i1].p - base, endV = points[i1].v;
  const pnl = endV - base - flows, principal = base + flows;
  if (![base, endV, flows, principal, pnl].every(Number.isFinite)) return { ...empty, invalid: true };
  const rate = principal > 0 ? pnl / principal * 100 : null;
  const sum = { from: points[i0].t, to: points[i1].t, base, end: endV, flows, principal, pnl, rate: Number.isFinite(rate) ? rate : null };
  // 실현손익·배당·이자: 기초 다음 날부터 기말까지(거래내역이 있는 계좌만). 나머지는 아직 팔지 않은 평가손익의 변화
  const upto = sum.to === "지금" ? today : sum.to;
  const inWin = d => d > sum.from && d <= upto;
  const known = keys.filter(k => worth.realized?.[k]);
  const incompleteBreakdown = keys.some(k=>historical.has(k) && worth.historical_accounts[k].breakdown_complete !== true);
  if (incompleteBreakdown) sum.breakdownIncomplete = true;
  if (known.length && !incompleteBreakdown) {
    const sells = known.flatMap(k => worth.realized[k].filter(([d]) => inWin(d)).map(([d, sym, v]) => ({ d, sym, v, k })));
    const income = known.flatMap(k => worth.income?.[k] || []).filter(([d]) => inWin(d));
    const realized = sells.reduce((a, x) => a + x.v, 0);
    const dividends = income.reduce((a, [, , v]) => a + v, 0);
    if (sells.every(x=>Number.isFinite(x.v)) && income.every(x=>Number.isFinite(x[2])) &&
        [realized, dividends, pnl-realized-dividends].every(Number.isFinite)) {
      sum.realized = realized;
      sum.income = dividends;
      sum.unrealized = pnl - realized - dividends;
      sum.sells = sells.sort((a, b) => b.d.localeCompare(a.d));
      sum.partial = known.length < keys.length; // 거래내역이 없는 계좌가 섞임
    } else sum.breakdownInvalid = true;
  }
  const chartDays = new Set(points.map(p => p.t));
  const marks = (worth.events ? keys.flatMap(k => (worth.events[k] || []).map(e => ({ t: e.d, label: e.label }))) : [])
    .filter(m => chartDays.has(m.t));
  const coverage = keys.filter(k=>lifecycle[k] && lifecycle[k].first>startAt)
    .map(k=>({key:k,from:worth.t[lifecycle[k].first]}));
  return { points, marks, sum, ...(liveEnd && i1 === points.length - 1 ? {liveEnd} : {}),
    ...(coverage.length ? {coverage} : {}), ...(archiveGaps.size ? {archiveGaps:[...archiveGaps]} : {}) };
}

/* ---------- 감시가 살아 있는지 ---------- */
// 주말과 연휴를 넘겨서도 점검이 없으면 멈춘 것으로 본다. 점검 시각을 모르면 멈췄다고 말하지 않는다.
export const WATCH_STALE_MS = 4 * 24 * 60 * 60 * 1000;
export function stoppedWatches(model, now = Date.now()) {
  return [["가격·날짜 알림", model.alertState?.checked_at], ["공시 감시", model.disclosureAt]]
    .map(([name, at]) => ({ name, at: at ? new Date(at) : null }))
    .filter(x => x.at && now - x.at > WATCH_STALE_MS);
}

/* ---------- 크게 움직인 보유 종목 ---------- */
// 평소 하루 변동의 2배를 넘었거나, 하루 손익이 전체 자산의 1% 이상인 보유 종목. 손익 큰 순.
// 가격일이 어제보다 오래된 종목과 지연된 시세는 새 소식이 아니므로 뺀다. 손익은 환율 변화를 넣지 않은 값이다.
export function bigMoves(model, views, today = todayKST()) {
  const yesterday = shiftDay(today, -1);
  const whole = views.length && views.every(v => v.live && Number.isFinite(v.total)) ? views.reduce((s, v) => s + v.total, 0) : null;
  const held = new Map();
  for (const r of views.filter(v => v.live).flatMap(v => v.rows)) {
    const { q, h, value } = r;
    if (!q || q.invalid || !q.verified || !Number.isFinite(q.chg) || q.chg <= -100 || !(value > 0) || !(q.barDate >= yesterday)) continue;
    const x = held.get(h.symbol) || { code: h.symbol, chg: q.chg, usual: q.usual ?? null, date: q.barDate, price: q.price, currency: h.currency, effect: 0 };
    x.effect += value * q.chg / (100 + q.chg);
    held.set(h.symbol, x);
  }
  return [...held.values()]
    .filter(x => x.usual && Math.abs(x.chg) > 2 * x.usual || whole > 0 && Math.abs(x.effect) >= whole * .01)
    .sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}

/* ---------- 관심가·일정 (config/price_alerts.json) ---------- */
// 알림 문구에서 짧은 이름만 뽑는다: "2차 관심 $77.43 도달: 주문해 두었다면…" → "2차 관심"
export function levelLabel(msg) {
  const head = String(msg || "").split(":")[0];
  return head.replace(/\s*\(.*$/, "").replace(/\s*\$[\d,.]+|\s[\d,]+원/g, "").replace(/\s*도달$/, "").replace(/종가가\s*$/, "종가").trim() || head.trim();
}
export const levelNote = msg => { const i = String(msg || "").indexOf(":"); return i < 0 ? "" : msg.slice(i + 1).trim(); };

// 같은 계좌·같은 종목 항목을 하나로 합친다(자동으로 덧붙은 관심가가 같은 종목을 여러 번 만든다). 기한이 지난 항목은 뺀다.
export function mergeLevels(alerts, fired = {}, accountKeyOf = () => "pension", today = todayKST(), projections = {}) {
  const out = new Map();
  const active = activePlanLines(alerts, projections, today);
  for (const it of alerts?.items || []) {
    if (it.until && it.until < today) continue;
    const account = it.account ? accountKeyOf(it.account) : "pension";
    const key = `${account}|${it.code}`;
    let o = out.get(key);
    if (!o) out.set(key, o = { code: it.code, name: it.name, account, currency: it.market === "US" ? "USD" : "KRW", plan: !it.account, hold: null, keep: null, prices: [], dates: [] });
    if (it.hold != null) { o.hold = it.hold; o.keep = it.keep; }
    const steps = (active[it.code] || []).filter(x => x.source_plan_id === it.buy_plan?.id)
      .map(x => ({...x, msg: `${x.label}: 승인된 단계 매수 계획`}));
    for (const x of [...(it.alerts || []), ...steps]) {
      const row = { ...x, fired: fired[x.id] || null };
      if (x.price != null) { if (!o.prices.some(p => p.price === x.price && p.op === x.op)) o.prices.push(row); }
      else if (x.date) o.dates.push(row);
    }
  }
  return [...out.values()];
}

// 아직 닿지 않은 가격선을 현재가에서 가까운 순으로. dist는 현재가에서 그 가격까지(%), reached는 이미 조건을 넘은 상태.
export function nearest(items, quotes, n = 5) {
  const rows = [];
  for (const it of items) {
    const q = quotes[it.code];
    if (!q?.price || q.invalid) continue; // 지연 종가로 관심가 도달 여부를 판단하지 않는다.
    for (const p of it.prices) {
      if (p.fired) continue;
      const dist = (p.price / q.price - 1) * 100;
      rows.push({ item: it, level: p, quote: q, dist, reached: p.op === "<=" ? dist >= 0 : dist <= 0 });
    }
  }
  return rows.sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist)).slice(0, n);
}

// 다가오는 날짜 기준(아직 알리지 않은 것)을 이른 순으로
export function upcoming(items, n = 3) {
  return items.flatMap(it => it.dates.filter(d => !d.fired).map(d => ({ item: it, ...d })))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, n);
}

export function levelItems() {
  const m = state.model;
  const keyOf = label => [...Object.keys(m.accounts), ...ACCOUNT_ORDER].find(k => k === label || m.accounts[k]?.label === label)
    || ACCOUNT_ORDER.find(k => label.includes(ACCOUNT_FALLBACK[k].replace(" 계좌", ""))) || "main";
  const items = mergeLevels(m.alerts, m.alertState?.fired, keyOf, todayKST(), m.planLines);
  for (const it of items) it.name = m.names[it.code] || it.name;
  return items;
}

/* ---------- 성적 ---------- */
// Only the producer's explicit same-window schema is comparable. Older rows
// remain readable as historical records, not as grades or realized results.
export function scoreObservation(row, h = "now") {
  const x = row?.h?.[h];
  const isoDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  return row?.basis === "collection_next_full_open" && x &&
    isoDate(x.start) && isoDate(x.date) && x.start <= x.date && Number.isFinite(x.ret) ? x : null;
}

export function scoreSummary(h = "now") {
  const rows = state.model.scorecard.filter(s => s.h?.[h]);
  return { n: rows.length, comparable: rows.filter(row => scoreObservation(row, h)).length };
}

// 종목과 판단 방향으로 묶는다. 가장 나쁜 결과는 산 쪽은 지수보다 가장 뒤진 값, 판 쪽은 가장 앞선 값이다.
// 관망은 맞고 틀림이 없으므로 나쁜 결과 대신 범위를 본다.
export function scoreGroups(rows) {
  const out = new Map();
  for (const row of rows) {
    const group = DEC[row.s.decision]?.group || "note", key = `${row.s.symbol}|${group}`;
    if (!out.has(key)) out.set(key, { key, symbol: row.s.symbol, group, rows: [] });
    out.get(key).rows.push(row);
  }
  return [...out.values()].map(g => {
    const values = g.rows.map(r => r.x?.excess).filter(Number.isFinite);
    const min = values.length ? Math.min(...values) : null, max = values.length ? Math.max(...values) : null;
    return { ...g, n: g.rows.length, compared: values.length, min, max,
      mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
      worst: g.group === "buy" ? min : g.group === "sell" ? max : null };
  }).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
}

export function verdict(decision, x) {
  if (!["buy", "split_buy", "trim", "sell"].includes(decision) || !Number.isFinite(x?.excess)) return null;
  if (x.hit === null) return { text: "무승부", ok: null };
  if (typeof x.hit !== "boolean") return null;
  return { text: x.hit ? "적중" : "빗나감", ok: x.hit };
}
