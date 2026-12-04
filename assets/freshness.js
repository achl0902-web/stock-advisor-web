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
