// Optional visual comparison only. The published dated baseline is never
// combined with an extended-session tick, a reference line, or a failed quote.
export function priceGap(item, snapshot, now = Date.now()) {
  if (item?.kind !== "watch" || !Number.isFinite(item.last) || item.last <= 0) return null;
  const date = item.watch?.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) return null;
  const ids = [item.sym, item.watch.code].filter(Boolean);
  if (snapshot?.stale_quotes?.some(q => ids.includes(q?.sym)) ||
      snapshot?.errors?.some(q => ids.includes(q))) return null;
  // Mirror the dated quote gate used by the board and portfolio. Fail closed
  // where the producer declares a required quote but its deadline is missing.
  for (const id of ids) {
    const required = snapshot?.required_quotes?.[id];
    const expiry = snapshot?.quote_valid_until?.[id];
    const due = Date.parse(expiry);
    if ((required && date < required) ||
        ((required || expiry != null) && (!Number.isFinite(due) || now >= due))) return null;
  }
  const targets = (item.lines ?? []).filter(x =>
    !x.reference_only && typeof x.label === "string" && x.label.trim() &&
    Number.isFinite(x.price) && x.price > 0 && Number.isFinite(x.price / item.last - 1));
  const target = targets.reduce((best, x) =>
    !best || Math.abs(x.price - item.last) < Math.abs(best.price - item.last) ? x : best, null);
  if (!target) return null;
  const distance = (target.price / item.last - 1) * 100;
  if (!Number.isFinite(distance)) return null;
  return {sym: item.sym, date, last: item.last, label: target.label, price: target.price, op: target.op, distance};
}

export function isNewGapObservation(before, after) {
  // Date is the only common observation ordering guarantee. A re-render,
  // refresh timestamp, same-date change, or change of selected line is not proof.
  return !!before && !!after && before.sym === after.sym && before.date < after.date &&
    before.price === after.price && before.label === after.label && before.op === after.op &&
    before.last !== after.last;
}
