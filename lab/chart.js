// The SVG and the native range inputs share the same 0..100% data space.
export function line(values, marks = [], cursor = null, start = null, ghost = [], ref = null) {
  const all = values.concat(ghost, ref === null ? [] : [ref]);
  const lo = Math.min(...all),
    hi = Math.max(...all);
  const x = (i) => (100 * i) / (values.length - 1);
  const y = (v) => 90 - (80 * (v - lo)) / (hi - lo || 1);
  const path = (a) => a.map((v, i) => (i ? "L" : "M") + 10 * x(i) + " " + 3 * y(v)).join(" ");
  const rule = (top, cls = "") => `<span class="rule ${cls}" style="top:${top}%"></span>`;
  const cursorAt = (i) =>
    `<span class="cursor" style="left:${x(i)}%"><i style="top:${y(values[i])}%"></i></span>`;
  return `<div class="plot" aria-hidden="true">
    ${[10, 50, 90].map((v) => rule(v)).join("")}
    <svg viewBox="0 0 1000 300" preserveAspectRatio="none">
      <defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
        <stop stop-color="currentColor" stop-opacity=".18"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/>
      </linearGradient></defs>
      <path d="${path(values)} L1000 300H0Z" fill="url(#wash)"/>
      ${ghost.length ? `<path class="ghost" d="${path(ghost)}"/>` : ""}
      <path class="curve" d="${path(values)}"/>
    </svg>
    ${ref === null ? "" : rule(y(ref), "ref")}
    ${start === null ? "" : `<span class="band" style="left:${x(Math.min(start, cursor))}%;width:${Math.abs(x(cursor) - x(start))}%"></span>${cursorAt(start)}`}
    ${marks.map((m) => `<b class="mark m${m.label} ${m.cls}" style="left:${x(m.i)}%;top:${y(values[m.i])}%">${m.label}</b>`).join("")}
    ${cursor === null ? "" : cursorAt(cursor)}
  </div>`;
}
export function spark(values) {
  const lo = Math.min(...values),
    span = Math.max(...values) - lo || 1;
  return `<svg class="spark" aria-hidden="true" viewBox="0 0 98 36" preserveAspectRatio="none"><polyline class="curve" points="${values.map((v, i) => (98 * i) / (values.length - 1) + "," + (33 - (30 * (v - lo)) / span)).join(" ")}"/></svg>`;
}
