// Supplementary two-currency *price* comparison, not account or holding P&L.
// The producer separates source observation dates from valuation slots. Do not
// turn forward-filled close prices or FX, legacy values, or live marks into pairs.
const positive = v => Number.isFinite(v) && v > 0;
const isDay = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

const nextDay = day => new Date(Date.parse(day) + 86400000).toISOString().slice(0,10);

// Keep a date only when there is a first-day record and every later copy of
// that same provider observation seen by the cutoff agrees. Carried copies
// do not establish a new observation or rescue a missing first-day record.
function observations(t, end, start, values, dates, pending) {
  const entries = new Map();
  for (let i = start; i <= end && i - start < values.length; i++) {
    const day = dates[i - start], value = values[i - start];
    if (!isDay(day) || day > t[i] || !positive(value)) continue;
    const prior = entries.get(day);
    const firstSlot = pending ? nextDay(day) : day;
    if (t[i] < firstSlot) continue; // US closes observed before the KST cutoff are not final.
    const canonical = t[i] === firstSlot;
    entries.set(day, { value, canonical: canonical || prior?.canonical,
      conflict: prior?.conflict || !!prior && prior.value !== value });
  }
  return entries;
}

export function fxPriceLayers(worth, code, period) {
  const basis = worth?.price_basis, bars = worth?.px?.[code], observed = basis?.px?.[code];
  if (worth?.cur?.[code] !== "USD" || basis?.version !== 1 ||
      !Array.isArray(worth.t) || !Array.isArray(worth.fx) || !Array.isArray(basis.fx) ||
      !Array.isArray(bars?.[1]) || !Array.isArray(observed?.[1]) || !Number.isInteger(bars[0]) || bars[0] < 0 ||
      observed[0] !== bars[0] || !isDay(period?.from) || !isDay(period?.to) || period.from >= period.to ||
      !worth.t.every((d,i,t) => isDay(d) && (!i || t[i-1] < d))) return null;
  const t = worth.t, end = t.indexOf(period.to);
  if (end < 1 || !t.includes(period.from)) return null;
  // US close D first belongs to the next Korean valuation day; FX uses D
  // itself (advisor/networth.py, Closes.observation). Join the source dates,
  // not the KST slots, but do not inspect a later slot than the selected end.
  const prices = observations(t, end, bars[0], bars[1], observed[1], true);
  const rates = observations(t, end, 0, worth.fx, basis.fx, false);
  const verified = v => !!(v?.canonical && !v.conflict);
  const common = [...prices.keys()].filter(d => d >= period.from && d <= period.to &&
    verified(prices.get(d)) && verified(rates.get(d))).sort();
  if (common.length < 2) return null;
  const from = common[0], to = common.at(-1);
  const pair = d => ({ price: prices.get(d).value, fx: rates.get(d).value });
  const a = pair(from), b = pair(to);
  const priceRatio = b.price / a.price, fxRatio = b.fx / a.fx;
  const local = (priceRatio - 1) * 100, currency = (fxRatio - 1) * 100;
  const translated = (priceRatio * fxRatio - 1) * 100, interaction = local * currency / 100;
  return [local, currency, translated, interaction].every(Number.isFinite) && positive(priceRatio) && positive(fxRatio)
    ? { from, to, a, b, local, currency, translated, interaction } : null;
}
