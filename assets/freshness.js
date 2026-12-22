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
// 수집 뒤 새 거래일 종가가 확정된 것(expiry)과 수집 때 종가를 받지 못한 것을 구별해 알린다.
export function staleQuoteNotice(quotes, collected) {
  const expired = quotes.filter(q => q.reason === "expiry"), missed = quotes.filter(q => q.reason !== "expiry");
  return [
    missed.length && `최신 거래일의 종가를 받지 못한 종목 ${missed.length}건: ${missed.map(q => `${q.sym} ${q.date || "미확인"} (필요 ${q.expected || "미확인"})`).join(" · ")}. 기존 가격은 최신 시세가 아닙니다.`,
    expired.length && `${expired.map(q => q.sym).join(" · ")}: ${collected}에 받은 가격입니다. 그 뒤 새 종가가 나와 다시 받아야 합니다.`,
  ].filter(Boolean).join(" ");
}
export function statusForDisplay(status, now = Date.now()) {
  if (!status || typeof status !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(status.date || "")
      || !["in","out","staged"].includes(status.regime)) return {unavailable:true,stale:true};
  const due = Date.parse(status.fresh?.valid_until);
  const stale = status.stale === true || status.fresh?.stale === true || !Number.isFinite(due)
    || now >= due || (status.fresh?.data_last && status.fresh.data_last !== status.date);
  return {...status,stale:!!stale};
}
