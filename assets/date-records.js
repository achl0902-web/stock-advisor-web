// 날짜를 비교하는 데만 쓰는 어댑터. 장부·투자판단·평가액은 변경하지 않는다.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const kst = {timeZone: "Asia/Seoul"};
export function isDay(d) {
  if (typeof d !== "string" || !DAY.test(d)) return false;
  const t = new Date(d + "T00:00:00Z");
  return Number.isFinite(+t) && t.toISOString().slice(0, 10) === d;
}
export const kstDay = at => at instanceof Date && Number.isFinite(+at) ? at.toLocaleDateString("sv-SE", kst) : null;
export const shiftDay = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const monthFirst = d => d.slice(0, 7) + "-01";
export function shiftMonth(d, n) {
  const t = new Date(monthFirst(d) + "T00:00:00Z");
  t.setUTCMonth(t.getUTCMonth() + n);
  const month = t.toISOString().slice(0, 7);
  return month + "-" + String(Math.min(+d.slice(-2), +shiftDay(shiftMonthStart(t), -1).slice(-2))).padStart(2, "0");
}
function shiftMonthStart(t) {
  const next = new Date(+t);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return next.toISOString().slice(0, 10);
}
export function monthDays(d) {
  const first = monthFirst(d), count = +shiftDay(shiftMonth(first, 1), -1).slice(-2);
  return { inset: new Date(first + "T00:00:00Z").getUTCDay(), days: Array.from({length: count}, (_, i) => shiftDay(first, i)) };
}
export function indexedDay(id) {
  const m = /^(\d{4})(\d{2})(\d{2})-\d{4}/.exec(id);
  const d = m && m.slice(1).join("-");
  return isDay(d) ? d : null; // 프로듀서 run id는 KST이며, 추정 종목명·시간은 쓰지 않는다.
}
export const runsForDay = (runs, d, keys) => runs.filter(r => kstDay(r.at) === d && (!keys || keys.includes(r.account?.id)));
export const ledgerDay = (doc, d) => (Array.isArray(doc?.trades) ? doc.trades : []).filter(x =>
  x?.d === d && typeof x.sym === "string" && x.sym && ["buy", "sell", "in", "out", "split"].includes(x.side));
export const eventsForDay = (doc, d) => (Array.isArray(doc?.items) ? doc.items : []).filter(x =>
  isDay(x?.date) && x.date <= d && (isDay(x.end_date) ? x.end_date : x.date) >= d && typeof x.title === "string")
  .sort((a,b) => a.date.localeCompare(b.date) || String(a.time || "99:99").localeCompare(String(b.time || "99:99")));
export function scheduleStatus(x) {
  if (x.stale) return "이전 수집본";
  if (x.status === "tentative" || x.source === "yfinance") return "잠정 일정";
  return x.status === "scheduled" || x.status === "confirmed" ? "확인된 일정" : "수록 일정";
}
export function regimeForecast(status, today) {
  if (!status || status.unavailable || status.stale || status.forecast?.v !== 2 || status.next && status.next !== status.regime) return null;
  const x = status.forecast.items?.find(x => x?.k === "regime");
  return isDay(x?.date) && x.date >= today && !x.now && /^(in|out)$/.test(status.regime)
    ? { date: x.date, title: `QLD 전략 ${status.regime === "out" ? "복귀" : "이탈"} 예상` } : null;
}
