const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function isDay(d) {
  if (typeof d !== "string" || !DAY.test(d)) return false;
  const t = new Date(d + "T00:00:00Z");
  return Number.isFinite(+t) && t.toISOString().slice(0, 10) === d;
}
export const shiftDay = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
