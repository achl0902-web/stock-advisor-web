// Optional visual comparison only. Never compare an extended-session tick,
// reference line or unverified baseline.
export function priceGap(item, quote) {
  if (item?.kind !== "watch" || !quote?.trusted) return null;
  const {date, last} = quote;
  const targets = (item.lines ?? []).filter(x =>
    !x.reference_only && typeof x.label === "string" && x.label.trim() &&
    Number.isFinite(x.price) && x.price > 0 && Number.isFinite(x.price / last - 1));
  const target = targets.reduce((best, x) =>
    !best || Math.abs(x.price - last) < Math.abs(best.price - last) ? x : best, null);
  if (!target) return null;
  const distance = (target.price / last - 1) * 100;
  if (!Number.isFinite(distance)) return null;
  return {sym: item.sym, date, last, label: target.label, price: target.price, op: target.op, distance};
}

export function isNewGapObservation(before, after) {
  // Date is the only common observation ordering guarantee. A re-render,
  // refresh timestamp, same-date change, or change of selected line is not proof.
  return !!before && !!after && before.sym === after.sym && before.date < after.date &&
    before.price === after.price && before.label === after.label && before.op === after.op &&
    before.last !== after.last;
}
