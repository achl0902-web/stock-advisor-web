// The live stock map and the closed-session sample can refer to different days.
// Never infer signs, membership or a reference session from legacy rounded tiles.
const clean = v => typeof v === "string" ? v.trim() : "";
const positive = v => Number.isFinite(v) && v > 0;
const day = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))
  && new Date(v).toISOString().slice(0, 10) === v;

export function heatStocks(snapshot, market) {
  const input = snapshot?.["heat_" + market];
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  return input.filter(row => {
    if (!clean(row?.sym) || !clean(row.doc) || !positive(row.cap) || !positive(row.last)
        || !Number.isFinite(row.chg) || row.change_unavailable || seen.has(row.sym)) return false;
    seen.add(row.sym);
    return true;
  }).map(row => ({ ...row, name: clean(row.name) || row.sym, date: day(row.date) ? row.date : null }));
}

export function heatChange(change) {
  if (!Number.isFinite(change)) return "미확인";
  if (!change) return "0.00%";
  const magnitude = Math.abs(change);
  // Preserve the direction of genuine sub-basis-point moves, never ±0.00%.
  return (change > 0 ? "+" : "−") + (magnitude < .005 ? magnitude.toPrecision(2) : magnitude.toFixed(2)) + "%";
}

export function breadth(rows) {
  const result = { down: 0, flat: 0, up: 0 };
  for (const { chg_raw: change } of rows) {
    if (Number.isFinite(change)) result[change < 0 ? "down" : change > 0 ? "up" : "flat"]++;
  }
  return result;
}

export function heatSample(snapshot, market, now = Date.now()) {
  const meta = snapshot?.heat_meta?.[market];
  if (!meta || meta.status === "unavailable") return null;
  const { date, prev_date: previous, expected_date: expected, total, valid, rows, excluded, status } = meta;
  if (meta.scope !== "sample" || meta.method !== "equal" || meta.source !== "yahoo_adjusted"
      || !["ok", "partial", "stale"].includes(status)
      || !day(previous) || !day(date) || !day(expected) || previous >= date || date > expected
      || (status === "stale") !== (date < expected)
      || !Array.isArray(rows) || !rows.length || !Array.isArray(excluded)
      || valid !== rows.length || total !== valid + excluded.length
      || meta.expected_valid !== (status === "stale" ? 0 : valid)
      || (status === "ok" && total !== valid) || (status === "partial" && total === valid)) return null;

  const groups = new Map(), seen = new Set();
  const symbol = market === "kr" ? /^[0-9][A-Z0-9]{5}\.KS$/ : /^[A-Z][A-Z0-9-]{0,14}$/;
  const docPattern = market === "kr" ? /^kr-\d+$/ : /^us-\d+$/;
  function groupFor(row) {
    const name = clean(row.sector) || "미분류";
    if (!groups.has(name)) groups.set(name, { name, rows: [], excluded: [], cap: 0 });
    return groups.get(name);
  }
  for (const row of rows) {
    const key = clean(row?.sym).toUpperCase();
    if (!key || key !== row.sym || seen.has(key) || !symbol.test(key) || !docPattern.test(clean(row.doc))
        || row.date !== date || row.prev_date !== previous
        || !positive(row.cap) || !positive(row.last) || !Number.isFinite(row.chg_raw)
        || row.chg_raw <= -100 || row.change_unavailable) return null;
    seen.add(key);
    const group = groupFor(row);
    group.rows.push({ ...row, name: clean(row.name) || row.sym });
    group.cap += row.cap;
  }
  for (const row of excluded) {
    const key = clean(row?.sym).toUpperCase();
    if (!key || seen.has(key)) return null;
    seen.add(key);
    groupFor(row).excluded.push(row);
  }
  const sectors = [...groups.values()];
  for (const sector of sectors) {
    sector.counts = breadth(sector.rows);
    sector.total = sector.rows.length + sector.excluded.length;
    if (!sector.rows.length) { sector.change = null; continue; }
    const sum = sector.rows.reduce((s, row) => s + row.chg_raw, 0);
    const absolute = sector.rows.reduce((s, row) => s + Math.abs(row.chg_raw), 0);
    // Cancel only floating-point summation noise, not tiny actual price moves.
    sector.change = Math.abs(sum) <= Number.EPSILON * absolute * sector.rows.length
      ? 0 : sum / sector.rows.length;
    if (!positive(sector.cap) || !Number.isFinite(sector.change)) return null;
  }
  sectors.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity) || b.cap - a.cap);
  const deadline = Date.parse(meta.valid_until);
  const stale = status === "stale" || !Number.isFinite(deadline) || now >= deadline;
  return { date, previous, expected, deadline, valid, total, excluded, sectors, stale, counts: breadth(rows) };
}
