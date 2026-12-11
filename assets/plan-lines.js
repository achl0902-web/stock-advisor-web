// Display-only market projections. Current source plan is required even when
// a previously published board snapshot still contains stale lines.
const todayKST = () => new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul"}).format(new Date());
const positive = x => Number.isFinite(x) && x > 0;

export function activePlanLines(config, projections, today = todayKST()) {
  const out = {};
  const plans = new Map();
  for (const it of config?.items || []) {
    const p = it.buy_plan;
    if (it.code !== "QLD" || !p?.id || !Array.isArray(p.steps) || (it.until && it.until < today)) continue;
    plans.set(p.id, p);
  }
  const active = new Map();
  for (const line of Array.isArray(projections?.QLD) ? projections.QLD : []) {
    const p = plans.get(line.source_plan_id);
    const n = line.source_step;
    const step = Number.isInteger(n) && n > 0 ? p?.steps[n-1] : null;
    if (line.source_code !== "QLD" || line.reference_only !== false ||
        line.id !== `${p?.id}-${n}` || line.op !== "<=" ||
        !positive(step?.price) || line.source_price !== step.price || line.price !== step.price) continue;
    if (active.has(line.id)) continue;
    active.set(line.id, {line, p, step});
    (out.QLD ||= []).push(line);
  }
  for (const sym of ["QQQ", "^NDX"]) {
    const seen = new Set();
    for (const line of Array.isArray(projections?.[sym]) ? projections[sym] : []) {
      const id = `${line.source_plan_id}-${line.source_step}`;
      const src = active.get(id);
      const ref = src?.p.benchmark_reference?.[sym];
      const dd = src?.step.drawdown_pct;
      if (!src || !positive(ref?.peak_close) || !positive(dd) || dd >= 100 ||
          line.reference_only !== true || line.source_code !== "QLD" ||
          line.id !== `${id}:${sym}` || line.op !== "<=" ||
          line.source_price !== src.step.price || line.drawdown_pct !== dd ||
          line.peak_close !== ref.peak_close || line.peak_date !== ref.peak_date ||
          !positive(line.price) || Math.abs(line.price - ref.peak_close * (1-dd/100)) > 0.005001 ||
          seen.has(id)) continue;
      seen.add(id);
      (out[sym] ||= []).push(line);
    }
  }
  return out;
}

export function chartLines(base, projected) {
  // Existing explicit lines remain; equal prices and directions need one line.
  const out = [];
  for (const line of [...(Array.isArray(projected) ? projected : []), ...(Array.isArray(base) ? base : [])]) {
    if (!positive(line?.price) || out.some(x => x.price === line.price && x.op === line.op)) continue;
    out.push(line);
  }
  return out;
}
