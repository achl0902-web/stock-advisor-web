// Opt-in, owner-only review gateway. Never forward a GitHub request, credential,
// position, account identifier, personal alert, or a user-supplied URL.
import { applyQuoteExpiry, quoteDay as localDay, quoteZone as zones } from "../assets/freshness.js";

const MAX_SYMBOLS = 32, TIMEOUT = 9000;
const day = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
const positive = n => Number.isFinite(n) && n > 0;
const object = v => v && typeof v === "object" && !Array.isArray(v);
function check(ok) { if (!ok) throw Error("시세 검증 실패"); }
function instant(s) {
  check(typeof s === "string" && day(s.slice(0,10)) &&
    /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(s));
  const at = Date.parse(s);
  check(Number.isFinite(at));
  return at;
}

export function quoteTargets(snapshot) {
  const rows = new Map(), codes = new Set();
  for (const w of snapshot.watch) {
    check(typeof w.yf === "string" && ((w.market === "KR" && /^[0-9][A-Z0-9]{5}\.K[SQ]$/.test(w.yf)) ||
      (w.market === "US" && /^[A-Z][A-Z0-9-]{0,14}$/.test(w.yf)) ||
      (w.market === "CRYPTO" && w.yf === "BTC-KRW")) &&
      !rows.has(w.yf) && !!w.code && !codes.has(w.code));
    rows.set(w.yf,w);
    codes.add(w.code);
  }
  const fx = snapshot.macro.filter(m => m.sym === "KRW=X");
  check(rows.size && rows.size < MAX_SYMBOLS && fx.length === 1);
  rows.set("KRW=X",{...fx[0],market:"FX"});
  return rows;
}

// Expected dates are supplied by the same exchange calendars as board.yml.
// Do not recalculate holidays, half-days or quote precedence in the browser.
export function validatedQuotes(data, id, snapshot, clicked, now) {
  check(data?.schema === 1 && data.request_id === id && data.quality === "ok" &&
    object(data.errors) && !Object.keys(data.errors).length && object(data.quotes));
  const started = instant(data.started_at), fetched = instant(data.fetched_at);
  check(now - clicked <= TIMEOUT && started >= clicked - 2000 && started <= fetched &&
    fetched <= now + 2000 && fetched > instant(snapshot.asof));
  const rows = quoteTargets(snapshot);
  check(rows.size === Object.keys(data.quotes).length);
  const quotes = new Map();
  for (const [symbol, prior] of rows) {
    const q = data.quotes[symbol];
    check(Object.hasOwn(data.quotes,symbol) && object(q) && q.market === prior.market &&
      q.currency === (q.market === "US" ? "USD":"KRW") &&
      q.source === "Yahoo" &&
      typeof q.in_progress === "boolean" && positive(q.last) && positive(q.prev) &&
      Number.isFinite(q.chg_pct) && Math.abs((q.last / q.prev - 1)*100 - q.chg_pct) <= 0.005001);
    const seen = instant(q.market_asof), received = instant(q.received_at), due = instant(q.valid_until);
    const required = snapshot.required_quotes?.[symbol];
    check(day(q.date) && day(q.expected) && q.date >= q.expected &&
      (!required || (day(required) && q.expected >= required)) &&
      (!prior.date || q.date >= prior.date) &&
      started <= received && received <= fetched && seen <= received &&
      Math.max(now, fetched) < due && due <= received + 60000);
    check(q.date === localDay(seen,zones[q.market]));
    if (q.market === "FX" || q.market === "CRYPTO") {
      check(q.session_open === null && q.session_close === null);
      check(q.in_progress && localDay(fetched,zones[q.market]) === q.date);
    } else {
      const open = instant(q.session_open), close = instant(q.session_close);
      check(open < close && localDay(open,zones[q.market]) === q.date &&
        localDay(close,zones[q.market]) === q.date);
      check(q.in_progress ? (open <= seen && seen < close && due <= close)
        : (seen === close && fetched >= close + 3600000));
    }
    const previous = prior.market_asof ? instant(prior.market_asof) : null;
    if (previous != null) check(seen >= previous && (seen > previous || q.last === prior.last));
    if (q.in_progress) {
      // Same price can be a new print. Same quote time cannot.
      check(seen > (previous ?? instant(snapshot.asof)) && due <= seen + 60000);
    } else check(fetched - seen <= 7 * 86400000);
    // Project only price fields. No remote config, plan, order, OHLC or HTML.
    const {last,prev,chg_pct,date,in_progress,market_asof,source,expected,valid_until} = q;
    quotes.set(symbol,{last,prev,chg_pct,date,in_progress,market_asof,source,expected,valid_until});
  }
  return {quotes, rows, asof:data.fetched_at, expires:Math.min(...Array.from(quotes.values(),q=>instant(q.valid_until)))};
}

export async function fetchQuotes(snapshot, signal) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
  const symbols = [...quoteTargets(snapshot).keys()].sort();
  const clicked = Date.now();
  const response = await fetch("/api/quotes/v1", {
    method:"POST",mode:"same-origin",credentials:"same-origin",redirect:"error",
    cache:"no-store",referrerPolicy:"no-referrer",signal,
    headers:{"Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify({request_id:id,symbols})
  });
  check(response.status === 200 && !response.redirected &&
    /^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "") &&
    /(?:^|,)\s*no-store\s*(?:,|$)/i.test(response.headers.get("Cache-Control") || ""));
  const text = await response.text();
  check(text.length <= 65536 && !signal.aborted);
  return validatedQuotes(JSON.parse(text),id,snapshot,clicked,Date.now());
}

// The full snapshot owns charts, history, fills and plan lines. It must not
// inherit the newer quote timestamp. Preserve all unrelated quality warnings.
export function overlayQuotes(board, batch, now = Date.now()) {
  const {quotes,asof,expires} = batch;
  const required = {...board.required_quotes}, deadlines = {...board.quote_valid_until};
  const fallbacks = (board.quote_fallbacks || []).filter(x=>!quotes.has(x.sym));
  for (const [sym,q] of quotes) {
    required[sym] = q.expected;
    deadlines[sym] = new Date(expires).toISOString(); // expire the atomic valuation as a whole
  }
  const replace = (row,sym) => {
    const q = quotes.get(sym);
    if (!q) return row;
    const extended = !q.in_progress && row.extended?.close_date === q.date && row.last === q.last
      ? row.extended : null;
    return {...row,...q,extended,change_unavailable:false};
  };
  const result = applyQuoteExpiry({...board,
    asof, dailyOnly:false, quoteReview:{detailAt:board.asof,expires,expired:now >= expires,
      fxAt:quotes.get("KRW=X").market_asof},
    watch:board.watch.map(row=>replace(row,row.yf)),
    macro:board.macro.map(row=>replace(row,row.sym)),
    required_quotes:required, quote_valid_until:deadlines, quote_fallbacks:fallbacks,
    stale_quotes:(board.stale_quotes || []).filter(row=>!quotes.has(row.sym)),
    errors:(board.errors || []).filter(sym=>!quotes.has(sym))
  },now);
  result.quality = result.stale_quotes.length || result.errors.length ? "degraded":"ok";
  return result;
}

// The slow path may have advanced between click and reply. A quote can never
// silently attach to a different symbol mapping, requirement or newer observation.
export function compatible(board, batch) {
  let targets;
  try { targets = quoteTargets(board); } catch { return false; }
  return targets.size === batch.quotes.size && Array.from(targets).every(([sym,row])=>{
    const prior = batch.rows.get(sym), next = batch.quotes.get(sym);
    return next && prior?.code === row.code && prior.market === row.market &&
      (!row.date || row.date <= next.date) &&
      (!board.required_quotes?.[sym] || board.required_quotes[sym] <= next.expected) &&
      (!row.market_asof || Date.parse(row.market_asof) < Date.parse(next.market_asof) ||
        (Date.parse(row.market_asof) === Date.parse(next.market_asof) && row.last === next.last));
  });
}

export function startQuickRequest(snapshot, current, accept, fail, finish) {
  const abort = new AbortController();
  const timer = setTimeout(()=>abort.abort(),TIMEOUT);
  let failed = false;
  fetchQuotes(snapshot,abort.signal).then(batch => {
    if (current() && !abort.signal.aborted) accept(batch);
  }).catch(() => { failed = true; }).finally(() => {
    clearTimeout(timer);
    finish();
    if (failed && current()) fail();
  });
  return () => abort.abort();
}
