// 자산 화면 차트: 도넛(나눠진 몫)과 평가액 추이 선. SVG를 직접 그리고, 선은 누르거나 올리면 그날 값을 보여 준다.
import { esc } from "./md.js";

// 색은 몫의 이름을 따라간다(순위가 아니라 순서대로). 값은 화면 모양마다 tokens.css의 --s1~--s8이다.
export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--s${i + 1})`);
export const CASH = "var(--dim)";

/* ---------- 도넛: slices [{label, value, color}], 가운데 글자 두 줄 ---------- */
export function donut(slices, { size = 160, center = "", sub = "" } = {}) {
  const total = slices.reduce((s, x) => s + Math.max(0, x.value || 0), 0);
  const r = 50, w = 14, c = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 1.2 : 0; // 조각 사이 바탕색 틈
  let at = 0;
  const arcs = total ? slices.map((x, i) => {
    const len = Math.max(0, x.value) / total * c;
    const seg = `<circle data-arc-index="${i}" data-arc-key="${esc(x.key ?? x.label)}" data-arc-end="${(at + len) / c}" data-arc-share="${len / c}" r="${r}" cx="60" cy="60" fill="none" stroke="${x.color}" stroke-width="${w}"
      stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${(c - Math.max(0, len - gap)).toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}"
      ><title>${esc(x.label)}</title></circle>`;
    at += len;
    return seg;
  }).join("") : `<circle r="${r}" cx="60" cy="60" fill="none" stroke="var(--raised)" stroke-width="${w}"/>`;
  const choices = total ? slices.map((x,i) => x.value > 0 ? `<option value="${i}">${esc(x.label)} · ${(x.value/total*100).toLocaleString("ko-KR",{maximumFractionDigits:1})}%</option>` : "").join("") : "";
  return `<figure class="donut" style="--size:${size}px" role="${choices ? "group" : "img"}" aria-label="${esc(slices.map(x => `${x.label} ${total ? Math.round(x.value / total * 100) : 0}%`).join(", "))}">
    <svg viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(-90 60 60)">${arcs}</g></svg>
    ${choices ? `<label class="allocation-picker"><span aria-hidden="true">종목 선택</span><select class="allocation-select" aria-label="도넛에서 강조할 보유 종목"><option value="">전체 구성</option>${choices}</select></label>` : ""}
    <figcaption><b class="fig">${esc(center)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</figcaption>
  </figure>`;
}

// "2026-11-02" → 올해면 "11/02", 다른 해면 "25.11.02"
const kstYear = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric" });
export function dayText(d) {
  if (d === "지금") return d;
  return d.slice(0, 4) === kstYear.format(new Date()) ? d.slice(5).replace("-", "/") : d.slice(2).replaceAll("-", ".");
}

/* ---------- 추이 선: points [{t: "2026-11-02", v, p?}], 비는 날은 끊는다. p(투자원금)가 있으면 점선으로 함께 ---------- */
const charts = new Map();
let seq = 0;

export function line(points, { height = 240, fmt = String, readFmt = fmt, seriesId, marks = [], label = "", valueLabel = "평가액", referenceLabel = "투자원금", referenceMode = "step", assetReadout = false, depth = null, commonZero = false, comparisonValues = null } = {}) {
  const id = `ln${++seq}`;
  const wash = seriesId == null ? id : "trend-" + esc(seriesId);
  const vals = points.map(p => p.v).filter(v => v != null);
  if (vals.length < 2) return `<p class="hint">추이를 그릴 만큼 기록이 아직 없습니다.</p>`;
  const refs = points.map(p => p.p).filter(v => v != null);
  const W = 600, H = height, pad = { t: 10, r: 8, b: 22, l: assetReadout ? 0 : 8 };
  const comps = comparisonValues?.filter(Number.isFinite) || [];
  let lo = Math.min(...vals, ...refs, ...comps), hi = Math.max(...vals, ...refs, ...comps);
  const span = hi - lo || hi * 0.02 || 1;
  lo -= span * 0.12; hi += span * 0.12;
  const x = i => pad.l + (points.length === 1 ? 0 : i / (points.length - 1)) * (W - pad.l - pad.r);
  const y = v => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  // 이어진 구간마다 선과 옅은 면
  const runs = [];
  let cur = [];
  points.forEach((p, i) => { if (p.v == null) { if (cur.length) runs.push(cur); cur = []; } else cur.push(i); });
  if (cur.length) runs.push(cur);
  const path = r => r.map((i, k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(points[i].v).toFixed(1)}`).join("");
  const actualPath = comparisonValues?.map((v,i) => Number.isFinite(v)
    ? `${i && Number.isFinite(comparisonValues[i-1]) ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}` : "").join("");
  const area = r => `${path(r)}L${x(r.at(-1)).toFixed(1)},${H - pad.b}L${x(r[0]).toFixed(1)},${H - pad.b}Z`;
  const grid = [0.25, 0.5, 0.75].map(f => pad.t + f * (H - pad.t - pad.b));
  // 투자원금은 입출금이 있는 날만 바뀌는 계단
  const refPath = refs.length && referenceMode === "line" ? points.map((p,i)=>p.p == null ? "" : `${i && points[i-1].p != null ? "L" : "M"}${x(i).toFixed(1)},${y(p.p).toFixed(1)}`).join("") : refs.length ? points.map((p, i) => p.p == null ? "" : `${i && points[i - 1].p != null ? `L${x(i).toFixed(1)},${y(points[i - 1].p).toFixed(1)}L` : "M"}${x(i).toFixed(1)},${y(p.p).toFixed(1)}`).join("") : "";
  const last = points.length - 1 - [...points].reverse().findIndex(p => p.v != null);
  // 점은 SVG가 가로로 늘어나도 동그랗게 남도록 HTML로 얹는다
  const pos = i => `left:${(x(i) / W * 100).toFixed(2)}%;top:${(y(points[i].v) / H * 100).toFixed(2)}%`;
  charts.set(id, { points, comparisonValues, fmt: readFmt, marks, valueLabel, referenceLabel, referenceMode, W, H, xs: points.map((_, i) => x(i)), ys: points.map(p => p.v == null ? null : y(p.v)), lo, hi, plot: { l: pad.l, r: W - pad.r, t: pad.t, b: H - pad.b } });
  const latest = points[last];
  // Exact positions come from this chart's existing coordinate system.
  let depthOverlay = "";
  if (depth?.state === "ok" && depth.percent < 0) {
    const {high, end} = depth;
    const px=x(high).toFixed(1), tx=x(end).toFixed(1), py=y(points[high].v).toFixed(1), ty=y(points[end].v).toFixed(1);
    const segment = Array.from({length: end-high+1}, (_,k)=>k+high);
    depthOverlay = `<g class="valuation-depth" aria-hidden="true"><path class="depth-area" d="${path(segment)}L${tx},${py}Z"/><path class="depth-line" d="M${px},${py}H${tx}V${ty}"/></g>`;
  }
  const zeroDock = commonZero && points.length >= 2 && points[0].v === 0 && points[0].p === 0
    ? `<g class="zero-dock" aria-hidden="true" transform="translate(${x(0)},${y(0)})"><path class="dock-stroke" d="M0,0h18"/><path class="dock-ring dock-active" d="M-4,0a4,4 0 0 1 8,0"/><path class="dock-ring dock-passive" d="M-4,0a4,4 0 0 0 8,0"/><circle class="dock-core" r="2"/></g>` : "";
  // Only the resting asset readout can roll. All interactive dates use immediate plain text.
  const readValue = (field, n) => assetReadout
    ? `<span data-asset-figure="chart-${field}"><span>${esc(readFmt(n))}</span></span>`
    : esc(readFmt(n));
  return `<div class="line${assetReadout ? " asset-lens" : ""}" data-line="${id}" role="group" aria-label="${esc(label)}. 날짜를 터치하거나 좌우 방향키로 탐색할 수 있습니다.">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}">
      ${referenceMode === "line" ? "" : `<defs><linearGradient class="ln-wash" id="${wash}-wash" x2="0" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/>
      </linearGradient></defs>`}
      ${grid.map(g => `<line class="ln-grid" x1="${pad.l}" x2="${W - pad.r}" y1="${g}" y2="${g}"/>`).join("")}
      ${referenceMode === "line" ? "" : runs.map(r => `<path class="ln-area" fill="url(#${wash}-wash)" d="${area(r)}"/>`).join("")}
      ${refPath ? `<path class="ln-ref" d="${refPath}"/>` : ""}
      ${actualPath ? `<path class="ln-actual" d="${actualPath}"/>` : ""}
      ${runs.map(r => `<path class="ln-path" d="${path(r)}"/>`).join("")}
      ${depthOverlay}${zeroDock}
      <line class="ln-cross" x1="0" x2="0" y1="${pad.t}" y2="${H - pad.b}"/>
    </svg>
    ${marks.map(m => { const i = points.findIndex(p => p.t === m.t); return i < 0 || points[i].v == null ? "" : `<i class="ln-pt ln-mark" style="${pos(i)}" title="${esc(m.label)}"></i>`; }).join("")}
    <i class="ln-pt ln-end" style="${pos(last)}"></i>
    <i class="ln-pt ln-dot" hidden>${assetReadout ? `<i class="ln-lens-halo" aria-hidden="true"></i>` : ""}</i>
    <span class="ln-x"><span>${dayText(points[0].t)}</span><span>${dayText(points[last].t)}</span></span>
    <span class="ln-y"><span class="fig">${esc(fmt(hi - span * 0.12))}</span><span class="fig">${esc(fmt(lo + span * 0.12))}</span></span>
    ${assetReadout ? `<i class="ln-span" aria-hidden="true" hidden></i>` : ""}<output class="ln-tip" hidden></output>
  </div>
  <div class="ln-inspect" role="group" aria-label="차트 기록 날짜 탐색">
    <button type="button" data-line-first aria-label="처음 기록으로 이동">처음</button>
    <button type="button" data-line-step="-1" aria-label="이전 기록 날짜">이전</button>
    <output class="ln-selected" aria-live="polite" aria-atomic="true"><span aria-label="선택 날짜 ${esc(latest.t)}">${esc(dayText(latest.t))}</span><span class="sr">${esc(valueLabel)}</span><b class="fig">${referenceMode === "line" ? esc(valueLabel)+" " : ""}${readValue("value", latest.v)}</b>${latest.p != null ? `<small class="fig">${esc(referenceLabel)} ${readValue("principal", latest.p)}</small>` : ""}${Number.isFinite(comparisonValues?.[last]) ? `<small class="fig">같은 날 실제 ${esc(readFmt(comparisonValues[last]))}</small>` : ""}</output>
    <button type="button" data-line-step="1" aria-label="다음 기록 날짜" disabled>다음</button>
    <button type="button" data-line-last aria-label="최근 기록으로 이동" disabled>최근</button>
  </div>`;
}

// 그린 뒤 한 번 부른다: 포인터·키보드로 가장 가까운 날을 짚어 값을 보여 준다
export const lineData = el => charts.get(el?.dataset.line);
// onRead(점|null): 손가락이나 마우스로 선을 읽는 동안 그 날의 점을 알리고, 떼면 null을 알린다.
export function bindLines(root, onRead) {
  const live = new Set([...root.querySelectorAll("[data-line]")].map(el => el.dataset.line));
  for (const k of charts.keys()) if (!live.has(k)) charts.delete(k); // 사라진 화면의 차트
  root.querySelectorAll("[data-line]").forEach(el => {
    const c = charts.get(el.dataset.line);
    if (!c) return;
    const svg = el.querySelector("svg"), cross = el.querySelector(".ln-cross"), dot = el.querySelector(".ln-dot"), tip = el.querySelector(".ln-tip");
    const inspector = el.nextElementSibling;
    const output = inspector?.querySelector(".ln-selected");
    const prev = inspector?.querySelector('[data-line-step="-1"]');
    const next = inspector?.querySelector('[data-line-step="1"]');
    const first = inspector?.querySelector("[data-line-first]");
    const latest = inspector?.querySelector("[data-line-last]");
    const valid = c.points.map((p, i) => p.v == null ? -1 : i).filter(i => i >= 0);
    if (!valid.length) return;
    const halo = dot.querySelector(".ln-lens-halo");
    const calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: true };
    let idx = valid.at(-1), pulse, lastPulse = -Infinity, reading = false;
    const stopRead = () => {
      if (!reading) return;
      reading = false;
      onRead?.(null);
    };
    const step = direction => {
      const nextIdx = direction < 0 ? valid.findLast(i => i < idx) : valid.find(i => i > idx);
      if (nextIdx != null) show(nextIdx);
    };
    const show = i => {
      // 비어 있는 날짜는 가까운 유효 거래일로 정렬한다. 이전/다음은 값이 있는 날만 이동한다.
      if (c.points[i]?.v == null) i = valid.reduce((best, j) => Math.abs(j - i) < Math.abs(best - i) ? j : best);
      // Don't rebuild live-region text or re-measure the tooltip for pointer pixels
      // that still map to the same observation. Re-entering a hidden tooltip is fine,
      // unless it still shows a measured span (구간 재기) instead of that observation.
      if (halo && idx === i && el.classList.contains("is-on") && tip.dataset.span === undefined) { tip.hidden = false; return false; }
      idx = i;
      const p = c.points[i], X = c.xs[i];
      cross.setAttribute("x1", X); cross.setAttribute("x2", X);
      dot.hidden = false;
      dot.style.left = `${X / c.W * 100}%`; dot.style.top = `${c.ys[i] / c.H * 100}%`;
      el.classList.add("is-on");
      // Glow identifies the selected observation; its position never trails the data.
      // Throttle the cosmetic pulse, not the selected date, cursor, or valuation.
      if (halo && !calm.matches && typeof halo.animate === "function" && document.visibilityState === "visible" && performance.now() - lastPulse > 45) {
        pulse?.cancel();
        lastPulse = performance.now();
        pulse = halo.animate([{transform: "scale(.82)", opacity: .58}, {transform: "scale(1.28)", opacity: .17}, {transform: "none", opacity: .26}], {
          duration: 215, easing: "ease-out",
        });
      }
      tip.hidden = false; delete tip.dataset.span;
      tip.textContent = "";
      const b = document.createElement("b"); b.className = "fig"; b.textContent = (c.referenceMode === "line" ? c.valueLabel+" " : "") + c.fmt(p.v);
      const r = p.p != null ? Object.assign(document.createElement("small"), { textContent: `${c.referenceMode === "line" ? c.referenceLabel : "원금"} ${c.fmt(p.p)}` }) : null;
      const s = document.createElement("small");
      const m = c.marks.find(x => x.t === p.t);
      s.textContent = dayText(p.t) + (m ? ` ${m.label}` : "");
      tip.append(b, ...(r ? [r] : []), s);
      const left = X / c.W * 100;
      const half = tip.offsetWidth / 2;
      tip.style.left = `clamp(${half}px, ${left}%, 100% - ${half}px)`;
      if (output) {
        output.replaceChildren();
        const date = document.createElement("span"); date.textContent = dayText(p.t); date.setAttribute("aria-label", `선택 날짜 ${p.t}`);
        const value = document.createElement("b"); value.className = "fig"; value.textContent = (c.referenceMode === "line" ? c.valueLabel+" " : "") + c.fmt(p.v);
        const valueLabel = document.createElement("span"); valueLabel.className = "sr"; valueLabel.textContent = c.valueLabel;
        output.append(date, valueLabel, value);
        if (p.p != null) { const principal = document.createElement("small"); principal.className = "fig"; principal.textContent = `${c.referenceLabel} ${c.fmt(p.p)}`; output.append(principal); }
        if (Number.isFinite(c.comparisonValues?.[i])) {
          const actual = document.createElement("small"); actual.className = "fig";
          actual.textContent = `같은 날 실제 ${c.fmt(c.comparisonValues[i])}`; output.append(actual);
        }
      }
      if (prev) prev.disabled = idx === valid[0];
      if (first) first.disabled = idx === valid[0];
      if (latest) latest.disabled = idx === valid.at(-1);
      if (next) next.disabled = idx === valid.at(-1);
      return true;
    };
    // 구간 재기: 길게 누른 채 끌거나 Shift+방향키. 두 기록의 평가액 차이만 읽고 수익률은 새로 만들지 않는다.
    const span = el.querySelector(".ln-span");
    let anchor = null, hold = 0, press = null;
    const measure = () => {
      if (!span || anchor == null) return;
      const [a, b] = anchor <= idx ? [anchor, idx] : [idx, anchor], p = c.points[a], q = c.points[b], d = q.v - p.v;
      const way = d > 0 ? "up" : d < 0 ? "down" : "flat", share = p.v > 0 ? ` ${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d / p.v * 100).toFixed(1)}%` : "";
      span.hidden = false;
      span.style.left = `${c.xs[a] / c.W * 100}%`; span.style.width = `${(c.xs[b] - c.xs[a]) / c.W * 100}%`;
      span.dataset.way = way;
      if (a === b) { tip.textContent = "끌어서 구간 재기"; }
      else {
        const value = document.createElement("b"), days = document.createElement("small");
        value.className = `fig tone-${way}`; value.textContent = `${d > 0 ? "+" : d < 0 ? "−" : ""}${c.fmt(Math.abs(d))}${share}`;
        days.textContent = `${dayText(p.t)} → ${dayText(q.t)} · 평가액 차이(입출금 포함)`;
        tip.replaceChildren(value, days);
      }
      tip.hidden = false; tip.dataset.span = "";
      const half = tip.offsetWidth / 2;
      tip.style.left = `clamp(${half}px + var(--tip-edge, 0px), ${(c.xs[a] + c.xs[b]) / 2 / c.W * 100}%, 100% - ${half}px)`;
      if (output && a !== b) { const s = document.createElement("small"); s.className = "fig"; s.dataset.span = ""; s.textContent = `구간 ${tip.firstChild.textContent}`; output.querySelector("[data-span]")?.remove(); output.append(s); }
    };
    const release = () => {
      clearTimeout(hold); press = null;
      if (anchor == null) return;
      anchor = null; span.hidden = true; el.classList.remove("is-measuring");
      output?.querySelector("[data-span]")?.remove();
    };
    const startSpan = () => { anchor = idx; el.classList.add("is-measuring"); measure(); };
    const hide = () => { tip.hidden = true; release(); if (span) { span.hidden = true; output?.querySelector("[data-span]")?.remove(); } }; // 읽어 둔 날짜와 선택 점은 유지한다.
    const pick = e => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      // SVG 안쪽 여백을 제외한 실제 기록 구간에 포인터를 맞춘다.
      const X = (e.clientX - r.left) * c.W / r.width;
      const fraction = (X - c.xs[0]) / (c.xs.at(-1) - c.xs[0]);
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { clearTimeout(hold); press = null; }
      const changed = show(Math.max(0, Math.min(c.points.length - 1, Math.round(fraction * (c.points.length - 1)))));
      if (changed || !reading) onRead?.(c.points[idx]);
      reading = true;
      measure();
    };
    el.addEventListener("pointermove", e => { if (e.pointerType !== "touch" || e.buttons === 1) pick(e); });
    el.addEventListener("pointerdown", e => {
      release(); if (span) { span.hidden = true; output?.querySelector("[data-span]")?.remove(); } pick(e);
      if (!span || !e.isPrimary || e.button) return;
      press = { x: e.clientX, y: e.clientY };
      hold = setTimeout(startSpan, 380);
    });
    // 잡은 뒤에는 세로로 조금 흔들려도 화면이 스크롤되며 놓치지 않게 한다
    el.addEventListener("touchmove", e => { if (anchor != null && e.cancelable) e.preventDefault(); }, { passive: false });
    el.addEventListener("contextmenu", e => { if (anchor != null || press) e.preventDefault(); });
    el.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") hide(); stopRead(); });
    el.addEventListener("pointerup", e => { const measured = anchor != null && c.points[anchor] !== c.points[idx]; clearTimeout(hold); press = null;
      if (anchor != null) { anchor = null; el.classList.remove("is-measuring"); if (!measured) hide(); } // 잰 결과는 다시 누를 때까지 남긴다
      if (e.pointerType !== "mouse") stopRead(); });
    el.addEventListener("pointercancel", () => { release(); stopRead(); });
    el.tabIndex = 0;
    el.addEventListener("keydown", e => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      if (!e.shiftKey) { if (anchor != null || span && !span.hidden) { release(); span.hidden = true; } }
      else if (span && anchor == null) startSpan();
      if (e.key === "Home") show(valid[0]);
      else if (e.key === "End") show(valid.at(-1));
      else step(e.key === "ArrowLeft" ? -1 : 1);
      measure();
    });
    el.addEventListener("blur", hide);
    const jump = (i, neighbour) => {
      show(i);
      hide();
      neighbour?.focus({ preventScroll: true });
    };
    first?.addEventListener("click", () => jump(valid[0], next));
    latest?.addEventListener("click", () => jump(valid.at(-1), prev));
    prev?.addEventListener("click", () => step(-1));
    next?.addEventListener("click", () => step(1));
  });
}
