// 여러 계좌의 보유·평단·평가액을 합친다. 서로 다른 평가 기준일은 혼합하지 않는다.
export function mergedView(views) {
  const by = new Map();
  for (const v of views) for (const r of v.rows) {
    const previous = by.get(r.h.symbol);
    const cost = r.h.avg_price ? r.h.avg_price * r.h.qty : null;
    if (!previous) {
      by.set(r.h.symbol, { h: { ...r.h }, q: r.q, value: r.value, cost });
      continue;
    }
    previous.h.qty += r.h.qty;
    previous.value = previous.value != null && r.value != null ? previous.value + r.value : null;
    previous.cost = previous.cost != null && cost != null ? previous.cost + cost : null;
  }
  const basisViews = views.filter(v => !v.historyOnlyZero);
  const bases = new Set((basisViews.length ? basisViews : views).map(v => v.on ? `history:${v.on}`
    : v.fallbackWorthDate ? `history:${v.fallbackWorthDate}` : v.live ? "live" : "unknown"));
  const unknownBasis = bases.size === 1 && bases.has("unknown");
  const mixedBasis = bases.size > 1 || bases.has("unknown");
  const total = !mixedBasis && views.every(v => v.total != null)
    ? views.reduce((sum, v) => sum + v.total, 0) : null;
  const cashMissingFx = views.some(v => v.cashMissingFx);
  const compositionUnavailable = mixedBasis || views.some(v=>v.compositionUnavailable || (!v.live && !v.on) || !Number.isFinite(v.total) || !Number.isFinite(v.cash) || v.rows.some(r=>!Number.isFinite(r.value)) || Math.abs(v.cash+v.rows.reduce((s,r)=>s+r.value,0)-v.total)>(v.on && Number.isFinite(v.roundingBound) ? v.roundingBound : 1));
  const cash = compositionUnavailable || views.some(v => v.cash == null)
    ? null : views.reduce((sum, v) => sum + v.cash, 0);
  const rows = (mixedBasis ? [] : [...by.values()]).map(({ h, q, value, cost }) => {
    h.avg_price = cost != null && h.qty ? cost / h.qty : null;
    return {
      h, q, value,
      pl: q?.price && h.avg_price ? (q.price / h.avg_price - 1) * 100 : null,
      weight: !compositionUnavailable && total && value != null ? value / total * 100 : null,
    };
  });
  const sum = field => views.reduce((s, v) => s + (v.a[field] || 0), 0);
  const a = { label: "전체 계좌", holdings: rows.map(r => r.h), cash_krw: sum("cash_krw"), cash_usd: sum("cash_usd") };
  return {
    key: "all", a, rows, cash, cashMissingFx, total, mixedBasis, unknownBasis, compositionUnavailable,
    compositionApproximate: !compositionUnavailable && views.some(v=>v.compositionApproximate),
    live: views.every(v => v.live), cashPct: cash != null && total ? cash / total * 100 : null,
    snap: null, on: views.find(v => v.on)?.on,
    historyMissing: views.some(v=>v.historyMissing),
    fxDate: views.find(v=>v.on)?.fxDate ?? null,
    fxSlotDate: views.find(v=>v.on)?.fxSlotDate ?? null,
    fx: !mixedBasis && (basisViews.length ? basisViews : views).every(v=>v.fx===(basisViews[0] || views[0])?.fx) ? (basisViews[0] || views[0])?.fx ?? null : null,
    lifecycleSource: views.every(v=>v.lifecycleSource===views[0]?.lifecycleSource) ? views[0]?.lifecycleSource : null,
    fallbackWorthDate: views.find(v => v.fallbackWorthDate)?.fallbackWorthDate,
  };
}
