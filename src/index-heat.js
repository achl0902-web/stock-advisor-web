// Optional benchmark heatmaps. The old selected-stock board is a separate
// fallback, not evidence of the index's actual membership or intraday returns.
export const indexNames = {
  nasdaq100: ["나스닥 100", "US"],
  sp500: ["S&P 500", "US"],
  kospi200: ["코스피 200", "KR"],
  kosdaq150: ["코스닥 150", "KR"],
};
export const indexWeight = {
  reference_cap: "참고 시총 비례", float_cap: "유동 시총 비례", index_weight: "지수 편입 비중 비례", equal_cell: "동일 면적",
};
const zones = { KR: "Asia/Seoul", US: "America/New_York" };
const nasdaq = ["XNAS", "XNCM", "XNGS", "XNMS"];
const venues = {
  nasdaq100: nasdaq, sp500: [...nasdaq, "XNYS", "XASE", "ARCX", "BATS"],
  kospi200: ["XKRX"], kosdaq150: ["XKOS", "XKRX"],
};
const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/;
const num = value => Number.isSafeInteger(value) && value >= 0;
const key = value => typeof value === "string" && /^[\w./:-]{1,100}$/.test(value);
const plain = (value, max = 140) => typeof value === "string" && value.trim().length > 0
  && value.trim().length <= max && !/[\u0000-\u001f]/.test(value) ? value.trim() : null;
function day(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = Date.parse(value);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
}
function href(value) {
  if (!plain(value, 1200)) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}
function dateAt(instant, market) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zones[market],
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const part = type => parts.find(x => x.type === type)?.value;
  return [part("year"), part("month"), part("day")].join("-");
}
function utc(value, now, market, tradeDate) {
  const at = typeof value === "string" && utcPattern.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(at) && at <= now && value.slice(0, 10) === new Date(at).toISOString().slice(0, 10)
    && tradeDate === dateAt(at, market) ? at : null;
}
const zero = () => ({ down: 0, flat: 0, up: 0 });
const sign = (target, change) => target[change < 0 ? "down" : change > 0 ? "up" : "flat"]++;

export function indexMember(row, id) {
  const market = indexNames[id]?.[1], sym = row?.sym;
  const name = plain(row?.name, 100), listing = plain(row?.listing, 30);
  const marketSymbol = market === "KR" ? /^[0-9A-Z]{6}$/ : /^[A-Z][A-Z0-9.-]{0,14}$/;
  if (!market || !key(row?.id) || !name || !venues[id].includes(listing) || row.market !== market
    || typeof sym !== "string" || !marketSymbol.test(sym)) return null;
  const chart = market === "KR" ? sym + (id === "kosdaq150" ? ".KQ" : ".KS") : sym;
  // The private board may link an exact listing to an existing chart. The
  // component must still check the current chart registry before loading it.
  // No link was sent by the fixed domestic market feed. An exact numeric
  // code and venue can be matched against the already loaded chart registry;
  // an explicit but malformed or null ref must not fall back.
  const localChart = !Object.hasOwn(row, "chart_ref") && /^[0-9]{6}$/.test(sym)
    && (id === "kospi200" && listing === "XKRX" || id === "kosdaq150" && listing === "XKOS") ? chart : null;
  return { id: row.id, name, sym, listing, chart: row.chart_ref === chart ? chart : null, localChart };
}

export function indexChart(row, country, registry, files = null) {
  const key = row?.chart ?? (country === "KR" && files ? row?.localChart : null);
  const item = key && registry.get(key);
  if (!item || item.country !== country || item.sym !== key) return null;
  if (row.chart) return key; // existing explicit link behavior

  // The board tree is already loaded for the ordinary chart. Match existing
  // watch/heat archives only; don't derive a document or query a new source.
  const col = item.kind === "watch" ? "bars" : item.kind === "heat" ? "heatbars" : null;
  if (!col || item.col !== col || typeof item.doc !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(item.doc)
      || item.doc.includes("..")) return null;
  return files.has(`${col}--${item.doc}.json`) || (col === "bars" && files.has(`barsrecent--${item.doc}.json`)) ? key : null;
}

export const indexFormat = { zones, num, plain, day, href, dateAt, utc, zero, sign };

export function indexPoint(snapshot, id, now = Date.now()) {
  if (snapshot?.index_heatmap?.schema !== 1 || !Object.hasOwn(indexNames, id)) return null;
  const [label, market] = indexNames[id];
  const raw = snapshot.index_heatmap.indexes?.[id], membership = raw?.membership;
  const basis = raw?.weight_basis, session = raw?.session === "regular_open" && raw?.quality === "observed" ? "open"
    : raw?.session === "regular_close" && raw?.quality === "verified_close" ? "close" : null;
  const at = raw && utc(raw.as_of, now, market, raw.trade_date);
  const provider = plain(raw?.provider, 80), source = href(raw?.source_url);
  const rosterProvider = plain(membership?.provider, 80), rosterSource = href(membership?.source_url);
  if (!raw || raw.id !== id || raw.market !== market || at === null || !session
    || !day(raw.trade_date) || !day(raw.previous_trade_date) || raw.previous_trade_date >= raw.trade_date
    || !provider || !source || !rosterProvider || !rosterSource || !num(raw.delay_s)
    || typeof basis !== "string" || !Object.hasOwn(indexWeight, basis)
    || membership?.completeness !== "verified" || !day(membership.effective_date)
    || membership.effective_date > raw.trade_date || !num(membership.instrument_count) || !membership.instrument_count
    || !Array.isArray(raw.rows) || !num(raw.eligible) || raw.eligible !== raw.rows.length
    || !num(raw.excluded) || raw.eligible + raw.excluded !== membership.instrument_count) return null;

  const groups = new Map(), ids = new Set(), listings = new Set(), rows = [], counts = zero();
  for (const r of raw.rows) {
    const row = indexMember(r, id);
    const cap = r?.weight, change = r?.chg_pct;
    if (!row || ids.has(row.id) || listings.has(row.listing + ":" + row.sym)
      || !Number.isFinite(change) || change <= -100 || change > 10_000
      || !Number.isFinite(cap) || cap <= 0 || basis === "equal_cell" && cap !== 1) return null;
    ids.add(row.id);
    listings.add(row.listing + ":" + row.sym);
    const sector = row.sector = plain(r.sector, 50) || "미분류";
    row.change = change;
    row.cap = cap;
    if (!groups.has(sector)) groups.set(sector, { name: sector, rows: [], cap: 0, sum: 0, magnitude: 0, counts: zero() });
    const s = groups.get(sector);
    s.rows.push(row); s.cap += cap; s.sum += change; s.magnitude += Math.abs(change);
    sign(s.counts, change); sign(counts, change); rows.push(row);
  }
  if (["down", "flat", "up"].some(name => counts[name] !== raw.counts?.[name])) return null;
  if (!Number.isFinite(rows.reduce((sum, row) => sum + row.cap, 0))) return null;
  const bySize = (a, b) => b.cap - a.cap || a.name.localeCompare(b.name, "ko") || a.id.localeCompare(b.id);
  rows.sort(bySize);
  const sectors = [...groups.values()].map(({ sum, magnitude, ...s }) => ({
    ...s, rows: s.rows.sort(bySize), total: s.rows.length,
    change: Math.abs(sum) <= Number.EPSILON * magnitude * s.rows.length ? 0 : sum / s.rows.length,
  })).sort((a, b) => b.change - a.change || b.cap - a.cap || a.name.localeCompare(b.name, "ko"));
  return { label, market, id, at, session, delay: raw.delay_s, basis, provider, source, rosterProvider, rosterSource,
    effective: membership.effective_date, date: raw.trade_date, previous: raw.previous_trade_date,
    total: membership.instrument_count, excluded: raw.excluded, eligible: raw.eligible, counts, rows, sectors };
}

function minutesTime(seconds) {
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}일`;
  if (hours) return `${hours}시간${minutes % 60 ? " " + (minutes % 60) + "분" : ""}`;
  return minutes ? `${minutes}분` : `${Math.floor(seconds)}초`;
}

export function indexObservation(point, now) {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: zones[point.market],
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(point.at);
  const age = Math.max(0, (now - point.at) / 1000);
  const previous = dateAt(now, point.market) > point.date || age > point.delay + 120;
  return { timestamp: `${point.date} ${time} ${point.market === "KR" ? "KST" : "ET"}`,
    session: point.session === "close" ? "정규장 마감 검증" : previous ? "이전 장중 관측" : "정규장 장중 관측",
    age: age < 60 ? "1분 미만" : minutesTime(age) + " 전",
    delay: point.delay ? minutesTime(point.delay) + " 지연" : "지연 없음" };
}
