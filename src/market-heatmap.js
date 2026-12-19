// 시장 히트맵 데이터: stock-advisor-data 저장소 market-heatmap 브랜치의 heatmap-kr.json·heatmap-us.json.
// 개인·가족 보기 모두 같은 파일을 읽는다. 만료 시각은 없다: 마지막으로 정상 수집한 데이터를
// 수집 시각·장 상태와 함께 계속 보여 주고, 최신 시세인지 여부만 문구로 구분한다.
import { indexFormat, indexNames } from "./index-heat.js";

export { HEAT_FILES as MARKET_FILES } from "../assets/publication.js";
export const MARKET_SCHEMA = 3;
const ZONES = { KR: "Asia/Seoul", US: "America/New_York" };
const MINUTE = 60_000;
const clocks = Object.fromEntries(Object.entries(ZONES).map(([market, timeZone]) => [market,
  new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" })]));
const timed = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const collectedAt = wire => typeof wire?.collected_at === "string" ? Date.parse(wire.collected_at) : NaN;
// 장중 자료가 이 시간보다 오래되면 '지연'으로 표시하고(개인 보기는) 새 수집을 요청한다.
export const STALE_AFTER = 10 * MINUTE;
const plain = (value, max = 120) => typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null;
const finite = value => typeof value === "number" && Number.isFinite(value);
const korean = new Intl.Collator("ko-KR", { numeric: true });

export function readWire(text) {
  try {
    const wire = typeof text === "string" ? JSON.parse(text) : text;
    return wire?.schema === MARKET_SCHEMA && (wire.market === "KR" || wire.market === "US")
      && wire.indexes && typeof wire.indexes === "object" && wire.securities && typeof wire.securities === "object"
      && Number.isFinite(collectedAt(wire)) ? wire : null;
  } catch { return null; }
}

function clock(now, market) {
  const parts = clocks[market].formatToParts(now);
  const get = type => parts.find(p => p.type === type)?.value;
  return { date: get("year") + "-" + get("month") + "-" + get("day"),
    minute: +get("hour") * 60 + +get("minute") };
}

function sessionTime(value, market, date) {
  const at = typeof value === "string" && timed.test(value) && indexFormat.day(value.slice(0, 10)) ? Date.parse(value) : NaN;
  return Number.isFinite(at) && clock(at, market).date === date ? at : null;
}

// Only the collector's exchange calendar proves when a regular session opens.
// An absent day is closed *inside* the covered range, not outside of it.
export function regularMarketSession(wire, now = Date.now()) {
  const { market, regular_calendar: calendar } = wire ?? {};
  if (!Object.hasOwn(ZONES, market) || !Number.isFinite(now)) return { state: "unknown" };
  const { date } = clock(now, market), unknown = { state: "unknown", date };
  if (!record(calendar) || !indexFormat.day(calendar.from) || !indexFormat.day(calendar.through)
    || date < calendar.from || date > calendar.through || !record(calendar.sessions)) return unknown;
  const sessions = new Map();
  for (const [day, window] of Object.entries(calendar.sessions)) {
    if (!record(window) || !indexFormat.day(day) || day < calendar.from || day > calendar.through) return unknown;
    const open = sessionTime(window.open, market, day), close = sessionTime(window.close, market, day);
    if (open === null || close === null || close <= open) return unknown;
    sessions.set(day, { open, close });
  }
  const at = collectedAt(wire);
  if (!Number.isFinite(at) || at > now || !indexFormat.day(wire.trade_date)) return unknown;
  const collectedDay = clock(at, market).date, collectedSession = sessions.get(collectedDay);
  if (collectedDay < calendar.from || collectedDay > calendar.through
    || (wire.session === "open") !== (!!collectedSession && at >= collectedSession.open && at < collectedSession.close)) return unknown;
  const session = sessions.get(date);
  if (!session) return { state: "holiday", date };
  return { state: now >= session.open && now < session.close ? "open" : "closed", date };
}

export function stamp(at, market, withDate = true) {
  const c = clock(at, market);
  const time = String(Math.floor(c.minute / 60)).padStart(2, "0") + ":" + String(c.minute % 60).padStart(2, "0");
  return (withDate ? c.date.slice(5).replace("-", ".") + " " : "") + time + (market === "KR" ? " KST" : " ET");
}

function ago(ms) {
  const minutes = Math.max(0, Math.round(ms / MINUTE));
  if (minutes < 1) return "방금";
  if (minutes < 60) return minutes + "분 전";
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? hours + "시간 전" : Math.floor(hours / 24) + "일 전";
}

// Unknown schedule never turns an old observation into a missed live update.
export function freshness(wire, now = Date.now()) {
  const market = wire?.market, at = collectedAt(wire);
  if (!Object.hasOwn(ZONES, market) || !Number.isFinite(at) || !indexFormat.day(wire?.trade_date))
    return { state: "unknown", text: "자료 기준 시각·현재 장 상태 미확인" };
  const age = now - at;
  const exchange = regularMarketSession(wire, now);
  const day = wire.trade_date?.slice(5).replace("-", ".");
  const when = stamp(at, market, false);
  if (exchange.state === "unknown") {
    const prior = wire.session === "closed" ? day + " 종가 기준" : day + " 장중 마지막 수집 " + when + " · 종가 아님";
    return { state: "unknown", text: prior + " · 현재 장 상태 미확인" };
  }
  if (wire.session === "open" && exchange.state === "open" && wire.trade_date === exchange.date) {
    return age <= STALE_AFTER ? { state: "live", text: "장중 · " + when + " 수집" }
      : { state: "delayed", text: "장중 · 마지막 수집 " + when + " (" + ago(age) + ") · 최신 시세 아님" };
  }
  if (wire.session === "closed" && exchange.state === "open" && wire.trade_date !== exchange.date)
    return { state: "delayed", text: day + " 정규장 자료 · 오늘 장중 자료 미수신" };
  const session = exchange.state === "holiday" ? "휴장" : "장 마감";
  if (wire.session === "closed") return { state: "close", text: day + " 종가 기준 · " + session };
  return { state: "delayed", text: day + " 장중 마지막 수집 " + when + " · 종가 아님" +
    (exchange.state === "holiday" ? " · 휴장" : "") };
}

export function shouldRequest(wire, now = Date.now()) {
  return regularMarketSession(wire, now).state === "open" && now - collectedAt(wire) > STALE_AFTER;
}

const zero = () => ({ down: 0, flat: 0, up: 0 });
const sign = (counts, change) => counts[change < 0 ? "down" : change > 0 ? "up" : "flat"]++;
const bySize = (a, b) => b.cap - a.cap || korean.compare(a.name, b.name);

// 시가총액 가중 등락률. 시세 없는 종목은 빼고 계산한다.
function weighted(rows) {
  let cap = 0, sum = 0;
  for (const row of rows) { cap += row.cap; sum += row.cap * row.change; }
  return rows.length && cap > 0 ? sum / cap : null;
}

// 패널이 쓰는 형태: 지수 → 섹터 → 종목. 시세가 없는 종목도 구성 목록과 지도에 남긴다(사선 타일).
export function marketPoint(wire, id) {
  if (!wire || !Object.hasOwn(indexNames, id) || indexNames[id][1] !== wire.market) return null;
  const ix = wire.indexes[id];
  if (!ix || !Array.isArray(ix.members) || !ix.members.length) return null;
  const market = wire.market, members = [];
  for (const sid of ix.members) {
    const s = wire.securities[sid];
    const name = plain(s?.name, 100), sym = plain(s?.sym, 20);
    if (!name || !sym) continue;
    const quoted = finite(s.chg) && s.chg > -100;
    const chart = market === "US" ? sym : null;
    const localChart = market === "KR" && /^[0-9A-Z]{6}$/.test(sym) ? sym + (id === "kosdaq150" ? ".KQ" : ".KS") : null;
    const sector = plain(s.sector, 60) || "미분류", industry = plain(s.industry, 90) || sector;
    members.push({ id: sid, name, sym, en: plain(s.en, 120), listing: plain(s.listing, 12), chart, localChart,
      change: quoted ? s.chg : null, price: finite(s.price) ? s.price : null,
      cap: finite(s.cap) && s.cap > 0 ? s.cap : null, sector, investment: { group: sector, industry } });
  }
  if (!members.length) return null;
  // 시가총액을 모르는 종목은 지수의 가장 작은 시가총액으로 그린다(면적이 비중을 과장하지 않게).
  const known = members.map(m => m.cap).filter(Boolean);
  const floor = known.length ? Math.min(...known) : 1;
  for (const m of members) { m.capKnown = m.cap !== null; m.cap ??= floor; }
  const groups = new Map(), counts = zero();
  for (const row of members) {
    if (!groups.has(row.sector)) groups.set(row.sector, { name: row.sector, members: [], rows: [], cap: 0, total: 0, counts: zero() });
    const g = groups.get(row.sector);
    g.members.push(row); g.total++; g.cap += row.cap;
    if (row.change !== null) { g.rows.push(row); sign(g.counts, row.change); sign(counts, row.change); }
  }
  const sectors = [...groups.values()].map(g => ({ ...g, members: g.members.sort(bySize), rows: g.rows.sort(bySize),
    change: weighted(g.rows) })).sort((a, b) => b.cap - a.cap || korean.compare(a.name, b.name));
  const rows = members.filter(m => m.change !== null).sort(bySize);
  const at = Date.parse(wire.collected_at);
  return {
    id, label: indexNames[id][0], market, at, date: wire.trade_date, session: wire.session,
    total: members.length, eligible: rows.length, excluded: members.length - rows.length, counts,
    change: weighted(rows), rows, members: members.sort(bySize), sectors,
    provider: plain(wire.provider, 80), priceBasis: plain(wire.price_basis, 200), capBasis: plain(wire.cap_basis, 200),
    classification: wire.classification ?? null, roster: { source: plain(ix.source, 160), effective: plain(ix.effective_date, 10) },
    duration: finite(wire.duration_s) ? wire.duration_s : null, calls: finite(wire.calls) ? wire.calls : null,
    from: Date.parse(wire.collected_from),
  };
}
