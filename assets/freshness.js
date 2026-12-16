// Producer deadlines use the existing exchange calendars. Evaluate on the viewer's clock.
export function applyQuoteExpiry(snapshot, now = Date.now()) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  const required = snapshot.required_quotes || {};
  const stale = Array.isArray(snapshot.stale_quotes) ? [...snapshot.stale_quotes] : [];
  const rows = [...(snapshot.macro || []), ...(snapshot.watch || [])];
  for (const sym of Object.keys(required)) {
    const due = Date.parse(snapshot.quote_valid_until?.[sym]);
    if (Number.isFinite(due) && now < due) continue;
    if (stale.some(q => q.sym === sym)) continue;
    const row = rows.find(x => (x.yf || x.sym || x.code) === sym);
    stale.push({sym, date: row?.date || null, expected: null, reason:"expiry"});
  }
  return {...snapshot, stale_quotes:stale};
}
export function statusForDisplay(status, now = Date.now()) {
  if (!status || typeof status !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(status.date || "")
      || !["in","out","staged"].includes(status.regime)) return {unavailable:true,stale:true};
  const due = Date.parse(status.fresh?.valid_until);
  const stale = status.stale === true || status.fresh?.stale === true || !Number.isFinite(due)
    || now >= due || (status.fresh?.data_last && status.fresh.data_last !== status.date);
  return {...status,stale:!!stale};
}

export const quoteZone = {KR:"Asia/Seoul",US:"America/New_York",CRYPTO:"UTC",FX:"Europe/London"};
export const quoteDay = (at, zone) => new Intl.DateTimeFormat("sv-SE", {timeZone:zone}).format(at);

// A GitHub publication time isn't a trade time. A delayed daily bar must
// not erase a newer observation, even across a same-document model reload.
export function confirmsQuotes(visible, full, {daily = false, now = Date.now()} = {}) {
  if (!visible?.quoteReview) return true;
  const published = Date.parse(full?.asof);
  if (!(published > Date.parse(visible.asof)) || published > now + 2000) return false;
  const incoming = new Map([...(full.watch || []),...(full.macro || []).filter(m=>m.sym === "KRW=X")].map(r=>[r.yf || r.sym,r]));
  const failed = new Set([...(full.errors || []),...(full.stale_quotes || []).map(q=>q.sym)]);
  return [...visible.watch,...visible.macro.filter(m=>m.sym === "KRW=X")].every(previous=>{
    const sym = previous.yf || previous.sym;
    const next = incoming.get(sym);
    const zone = quoteZone[sym === "KRW=X" ? "FX" : previous.market];
    if (!next || next.code !== previous.code || next.market !== previous.market || !zone ||
        !/^\d{4}-\d{2}-\d{2}$/.test(next.date) || !Number.isFinite(Date.parse(next.date)) ||
        new Date(next.date).toISOString().slice(0,10) !== next.date || next.date > quoteDay(published,zone) ||
        failed.has(sym) || failed.has(next.code) || !Number.isFinite(next.last) || next.last <= 0 ||
        !next.date || next.date < previous.date || next.date < (full.required_quotes?.[sym] || "")) return false;
    const nextAt = Date.parse(next.market_asof), priorAt = Date.parse(previous.market_asof);
    if (next.market_asof != null && (!(nextAt >= priorAt) || nextAt > published ||
        next.date !== quoteDay(nextAt,zone))) return false;
    if (nextAt === priorAt && (next.last !== previous.last || next.prev !== previous.prev ||
        next.chg_pct !== previous.chg_pct || !!next.in_progress !== !!previous.in_progress)) return false;
    if (next.date > previous.date) return true;
    if (previous.in_progress && !Number.isFinite(nextAt)) {
      // After TTL a verified *daily publication* is usable with its own
      // provenance, not evidence of a newer exchange print.
      return daily && full.required_quotes?.[sym] && Date.parse(full.quote_valid_until?.[sym]) > now;
    }
    return nextAt > priorAt || (next.last === previous.last && !!next.in_progress === !!previous.in_progress);
  });
}

export function handoff(visible, full, now = Date.now()) {
  if (confirmsQuotes(visible,full,{now})) return full;
  if (now >= visible.quoteReview.expires && confirmsQuotes(visible,full,{daily:true,now})) {
    return {...full,dailyOnly:true};
  }
  return null;
}
