// Latest verified KST valuation interval, using the same date convention as
// advisor/networth.py: KR and FX observation day; US close on the next KST day.
// Never combine two US closes by replacing a KST historical row with a later one.
import { todayKST, worthSeries, livePositionsMatch } from "./store.js";

const isDay = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
const nextDay = d => new Date(Date.parse(d) + 86400000).toISOString().slice(0,10);
const currentObservation = (d, expected, today) =>
  isDay(d) && d <= today && (expected == null ? d === today : isDay(expected) && d >= expected);

export function dailyPnl(model, keys, views, today = todayKST()) {
  const w = model.worth, t = w?.t;
  if (!isDay(today) || !t || t.length < 2 || !keys.length || keys.length !== views.length) return null;
  const last = t.at(-1);
  if (!isDay(last) || last > today || !livePositionsMatch(w, model.accounts, keys)) return null;
  const now = {};
  let basis = null, needsFx = false;
  const include = d => { if (basis === null || d > basis) basis = d; };
  for (let i = 0; i < keys.length; i++) {
    const v = views[i];
    if (!v?.live || !Number.isFinite(v.total)) return null;
    now[keys[i]] = v.total;
    needsFx ||= !!v.a?.cash_usd;
    for (const {h,q} of v.rows || []) {
      if (!h?.qty) continue;
      if (!q?.verified || q.invalid || !currentObservation(q.barDate,q.expectedDate,today)) return null;
      const usd = h.currency === "USD";
      needsFx ||= usd;
      const date = usd ? nextDay(q.barDate) : q.barDate;
      if (date > today) return null;
      include(date);
    }
  }
  if (needsFx) {
    if (model.fxStale || !Number.isFinite(model.fx) || model.fx <= 0 ||
        !currentObservation(model.fxDate,model.fxExpectedDate,today)) return null;
    include(model.fxDate);
  }
  // A cash-only KRW portfolio has no market observation; use its dated history.
  basis ??= last;
  const historical = date => {
    const i = t.lastIndexOf(date);
    if (i < 1) return null;
    const {sum} = worthSeries(w,keys,{from:date,to:date},null,date);
    return sum && sum.from === t[i-1] && sum.to === date &&
      Number.isFinite(sum.pnl) && Number.isFinite(sum.rate) ? sum : null;
  };
  if (basis < last) {
    // Calendar history can contain non-trading rows. Show the dated completed
    // interval, never a fabricated zero for a holiday.
    const sum = historical(basis);
    return sum ? {...sum,date:basis} : null;
  }
  if (basis === last) {
    const {sum} = worthSeries(w,keys,{from:last,to:last},now,last,{verifiedLive:true});
    return sum && sum.from === t.at(-2) && sum.to === last &&
      Number.isFinite(sum.pnl) && Number.isFinite(sum.rate) ? {...sum,date:basis} : null;
  }
  // A newer close belongs to a NEW KST valuation day. Baseline is the last
  // published valuation, not its predecessor. The verified positions/cash
  // match above is the existing no-unrecorded-net-flow guard.
  const previous = historical(last);
  if (!previous || !(previous.end > 0)) return null;
  const end = Object.values(now).reduce((a,b)=>a+b,0), pnl = end - previous.end;
  const rate = pnl / previous.end * 100;
  return Number.isFinite(pnl) && Number.isFinite(rate)
    ? {from:last,to:basis,date:basis,base:previous.end,end,flows:0,principal:previous.end,pnl,rate} : null;
}

const md = d => `${+d.slice(5,7)}/${+d.slice(8,10)}`;
export function dailyPnlLabel(daily) {
  return nextDay(daily.from) === daily.date
    ? `${md(daily.date)} 평가손익` : `${md(daily.from)}~${md(daily.date)} 평가손익`;
}
