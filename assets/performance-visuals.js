// Display-only geometry for the existing asset performance panel.
// No return chaining, synthetic prices, or extra fetching.
import { esc } from "./md.js";

// Account valuation at the chart's selected end versus that period's peak.
// Account flows are part of the observed valuation, not investment returns.
export function valuationDepth(points, { from, to }, dates, sum) {
  const first = dates.indexOf(from), last = dates.indexOf(to), live = sum?.to === "지금";
  if (first < 0 || last < first || (live ? last !== dates.length - 1 : sum?.to !== to)) return {state:"missing"};
  // Use only the in-period dates already expected by the chart. No performance
  // baseline before the range, future records, or interpolation across gaps.
  const count = last - first + 1 + Number(live);
  let seen = 0, high = -1, end = -1;
  for (let i = 0; i < points.length; i++) {
    const q = points[i];
    if (q.t === "지금" ? !live : q.t < from || q.t > to) continue;
    const expected = first + seen <= last ? dates[first + seen] : "지금";
    if (seen >= count || q.t !== expected || !Number.isFinite(q.v) || q.v < 0 ||
        (end >= 0 && q.t !== "지금" && q.t <= points[end].t)) return {state:"missing"};
    seen++;
    end = i;
    // Include the endpoint, so a new/equal peak is exactly zero, never a gain.
    if (high < 0 || q.v >= points[high].v) high = i;
  }
  if (seen !== count || points[end]?.t !== sum.to || points[end]?.v !== sum.end) return {state:"missing"};
  if (points[high].v <= 0) return {state:"noPeak"};
  return {state:"ok", percent:(points[end].v / points[high].v - 1) * 100, high, end};
}

// The store already reconciled these four amounts. The graph ONLY positions
// those values on one axis, including deposits, withdrawals and losses.
export function bridgeRows(sum) {
  if (!sum || ![sum.base, sum.principal, sum.end, sum.flows, sum.pnl].every(Number.isFinite)) return null;
  const {base, principal, end, flows, pnl} = sum;
  const lo = Math.min(0, base, principal, end), hi = Math.max(0, base, principal, end);
  const scale = hi - lo;
  if (!Number.isFinite(scale)) return null;
  const y = n => scale ? 76 - (n - lo) / scale * 66 : 76;
  return [["기초",0,base,base],["순입출금",base,principal,flows],
          ["투자손익",principal,end,pnl],["기말",0,end,end]]
    .map(([label, start, finish, value]) => ({label, start:y(start), finish:y(finish), value}));
}

export function bridgeFigure(sum, {full, signed, hypothetical, open}) {
  const rows = bridgeRows(sum);
  if (!rows) return "";
  const bars = rows.map((r,i) => {
    const x = 8 + i * 100, top = Math.min(r.start, r.finish), bottom = Math.max(r.start, r.finish);
    const ink = i === 2 ? (r.value > 0 ? "gain" : r.value < 0 ? "loss" : "") : "";
    return `<g class="bridge-step ${ink}" style="--bridge-delay:${i * 42}ms">
      ${i < 3 ? `<line class="bridge-link" x1="${x+67}" x2="${x+100}" y1="${r.finish}" y2="${r.finish}"/>` : ""}
      ${bottom - top >= 1 ? `<rect x="${x}" y="${top}" width="67" height="${bottom-top}" rx="2"/>` : ""}
      <line class="bridge-boundary" x1="${x}" x2="${x+67}" y1="${r.finish}" y2="${r.finish}"/>
    </g>`;
  }).join("");
  return `<details class="return-bridge" ${open ? "open" : ""}><summary>${hypothetical ? "가상 변화 분해" : "변화 분해"}</summary>
    <figure><svg viewBox="0 0 385 84" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>
    <ol>${rows.map((r,i)=>`<li><span>${r.label}</span><b class="fig">${esc(i === 1 || i === 2 ? signed(r.value) : full(r.value))}</b></li>`).join("")}</ol>
    <figcaption class="hint">기초에 순입출금과 투자손익을 더한 값이 기말 평가액입니다. 표시 금액은 반올림합니다.</figcaption></figure></details>`;
}
