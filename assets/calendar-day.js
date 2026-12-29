const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function isDay(d) {
  if (typeof d !== "string" || !DAY.test(d)) return false;
  const t = new Date(d + "T00:00:00Z");
  return Number.isFinite(+t) && t.toISOString().slice(0, 10) === d;
}
export const shiftDay = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export function shiftMonth(d, n) {
  const t = new Date(d.slice(0, 7) + "-01T00:00:00Z");
  t.setUTCMonth(t.getUTCMonth() + n);
  const month = t.toISOString().slice(0, 7);
  t.setUTCMonth(t.getUTCMonth() + 1);
  return month + "-" + String(Math.min(+d.slice(-2), +shiftDay(t.toISOString().slice(0, 10), -1).slice(-2))).padStart(2, "0");
}
