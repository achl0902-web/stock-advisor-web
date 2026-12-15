// 추이 선의 움직임. 기간을 바꾸면 같은 선이 그 구간으로 당겨지거나 물러나고, 계좌를 바꾸면 같은 날짜의 값이 오르내린다.
// 새 그림을 먼저 정확히 그려 둔 뒤 그 위에 변환만 얹으므로, 중간에 멈추거나 다시 눌러도 최종 수치와 선은 항상 맞다.
// 슬라이더를 끄는 동안에는 쓰지 않는다(손을 바로 따라가야 한다).
const calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: true };
const MS = 340, ease = t => 1 - (1 - t) ** 4;
const lerp = (a, b, t) => a + (b - a) * t;

// c: chart.js의 좌표 정보 {points, xs, ys, lo, hi, plot:{l,r,t,b}}
export function snapshotLine(el, c) {
  if (!el || !c) return null;
  const svg = el.querySelector("svg"), live = el.lineMotion;
  return { c, win: live?.win || null, paths: [...svg.querySelectorAll(".ln-path, .ln-ref")].filter(p => !p.closest(".ln-ghost")).map(p => p.cloneNode()) };
}

export function moveLine(el, c, old, mode) {
  if (!el || !c || !old || calm.matches || document.visibilityState !== "visible") return;
  const svg = el.querySelector("svg"), { l, r, t, b } = c.plot, n = c.points.length, N = old.c.points.length;
  const at = new Map(c.points.map((p, i) => [p.t, i]));
  // 두 그림이 겹치는 날짜로 옛 그림의 가로 위치를 새 그림의 날짜 번호로 옮긴다
  const shared = old.c.points.findIndex(p => at.has(p.t));
  if (shared < 0 || n < 2 || N < 2) return;
  const shift = at.get(old.c.points[shared].t) - shared;
  if (mode === "values") {
    if (n !== N || shift) return;
    blend(el, c, old, svg); return;
  }
  const from = old.win || { a: shift, b: shift + N - 1, lo: old.c.lo, hi: old.c.hi };
  if (old.win) { from.a += 0; from.b += 0; from.a = old.win.a + shift; from.b = old.win.b + shift; }
  const to = { a: 0, b: n - 1, lo: c.lo, hi: c.hi };
  const ns = "http://www.w3.org/2000/svg", group = document.createElementNS(ns, "g"), ghost = document.createElementNS(ns, "g");
  [...svg.querySelectorAll(".ln-area, .ln-ref, .ln-path")].forEach(p => group.append(p));
  ghost.setAttribute("class", "ln-ghost"); ghost.append(...old.paths);
  const cross = svg.querySelector(".ln-cross"); svg.insertBefore(ghost, cross); svg.insertBefore(group, cross);
  // own: 그 그림이 그려진 창. 지금 창(win)에서 보이는 자리로 옮기는 변환
  const fit = (own, w) => {
    const W = r - l, H = b - t, sx = (own.b - own.a) / (w.b - w.a), sy = (own.hi - own.lo) / (w.hi - w.lo);
    return `translate(${l + (own.a - w.a) / (w.b - w.a) * W - l * sx} ${t + (w.hi - own.hi) / (w.hi - w.lo) * H - t * sy}) scale(${sx} ${sy})`;
  };
  const ownOld = { a: shift, b: shift + N - 1, lo: old.c.lo, hi: old.c.hi };
  run(el, e => {
    const w = { a: lerp(from.a, to.a, e), b: lerp(from.b, to.b, e), lo: lerp(from.lo, to.lo, e), hi: lerp(from.hi, to.hi, e) };
    group.setAttribute("transform", fit(to, w)); ghost.setAttribute("transform", fit(ownOld, w));
    ghost.style.opacity = 1 - e; group.querySelectorAll(".ln-area").forEach(p => { p.style.opacity = e; });
    return w;
  }, () => { ghost.remove(); group.removeAttribute("transform"); group.querySelectorAll(".ln-area").forEach(p => p.removeAttribute("style")); });
}

// 같은 날짜끼리 세로로만 옮긴다(빈 날이 없는 그림에서만)
function blend(el, c, old, svg) {
  const path = svg.querySelectorAll(".ln-path"), area = svg.querySelector(".ln-area"), ref = svg.querySelector(".ln-ref");
  if (path.length !== 1 || c.ys.some(v => v == null) || old.c.ys.some(v => v == null)) return;
  const d = path[0].getAttribute("d"), ad = area?.getAttribute("d");
  run(el, e => {
    const s = c.xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)},${lerp(old.c.ys[i], c.ys[i], e).toFixed(1)}`).join("");
    path[0].setAttribute("d", s); area?.setAttribute("d", `${s}L${c.xs.at(-1)},${c.plot.b}L${c.xs[0]},${c.plot.b}Z`);
    if (ref) ref.style.opacity = .8 * e;
    return null;
  }, () => { path[0].setAttribute("d", d); if (ad) area.setAttribute("d", ad); ref?.removeAttribute("style"); });
}

function run(el, step, done) {
  const state = el.lineMotion = { win: null };
  el.classList.add("is-moving");
  const t0 = performance.now();
  state.win = step(0);
  const tick = now => {
    if (!el.isConnected || el.lineMotion !== state) return;
    const t = Math.min(1, Math.max(0, now - t0) / MS);
    if (t < 1) { state.win = step(ease(t)); requestAnimationFrame(tick); return; }
    done(); el.lineMotion = null; el.classList.remove("is-moving");
  };
  requestAnimationFrame(tick);
}
