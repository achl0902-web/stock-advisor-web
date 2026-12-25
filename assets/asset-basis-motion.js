// 조각과 행은 한 번에 계산한 같은 구성 배열의 키를 사용한다. 보유 행을 정렬해도 키는 변하지 않는다.
export function bindAllocation(host) {
  let currentFigure, pinned=null, hover=null, focus=null;
  const figure = () => {
    const next=host.querySelector(".donut");
    if(next!==currentFigure){currentFigure=next;pinned=hover=focus=null;}
    return next;
  };
  const pickFor=target=>target?.closest?.(".hold")?.querySelector("[data-arc-pick]")?.dataset.arcPick??null;
  function paint(){
    const fig=figure(); if(!fig)return;
    const key=hover??focus??pinned, arcs=[...fig.querySelectorAll("[data-arc-index]")];
    const selected=arcs.find(a=>a.dataset.arcIndex===key);
    for(const arc of arcs) arc.classList.toggle("is-allocation-current",arc===selected);
    for(const b of host.querySelectorAll("[data-arc-pick]")){
      b.setAttribute("aria-pressed",String(b.dataset.arcPick===pinned));
      b.closest(".hold").classList.toggle("is-allocation-current",b.dataset.arcPick===key);
    }
    const select=fig.querySelector(".allocation-select");
    if(select && select.value!==(pinned??""))select.value=pinned??"";
    const cap=fig.querySelector("figcaption"), value=cap.querySelector("b");
    if(!cap.dataset.center){cap.dataset.center=value.textContent;cap.dataset.sub=cap.querySelector("small")?.textContent||"";}
    value.textContent=selected?(Number(selected.dataset.arcShare)*100).toLocaleString("ko-KR",{maximumFractionDigits:1})+"%":cap.dataset.center;
    let label=cap.querySelector("small");
    if(!label&&selected){label=document.createElement("small");cap.append(label);}
    if(label){label.textContent=selected?selected.querySelector("title").textContent:cap.dataset.sub;label.hidden=!label.textContent;}
    fig.classList.toggle("has-allocation",!!selected);
  }
  function toggle(key){figure();pinned=pinned===key?null:key;hover=focus=null;paint();}
  host.addEventListener("click",e=>{
    const pick=e.target.closest("[data-arc-pick]");
    // Handle the dedicated swatch, never hijack the existing stock sheet button.
    if(pick){e.stopPropagation();toggle(pick.dataset.arcPick);return;}
    const fig=figure();if(!fig?.contains(e.target)||e.target.closest(".allocation-picker"))return;
    const rect=fig.querySelector("svg").getBoundingClientRect();
    const x=(e.clientX-rect.left)/rect.width-.5, y=(e.clientY-rect.top)/rect.height-.5;
    const radius=Math.hypot(x,y);if(radius<40/120||radius>.5)return;
    const fraction=(Math.atan2(x,-y)/(Math.PI*2)+1)%1;
    const arc=[...fig.querySelectorAll("[data-arc-index]")].find(a=>+a.dataset.arcShare>0&&fraction<+a.dataset.arcEnd);
    if(arc)toggle(arc.dataset.arcIndex);
  });
  host.addEventListener("change",e=>{
    if(!e.target.matches(".allocation-select"))return;
    figure();pinned=e.target.value||null;hover=focus=null;paint();
  });
  host.addEventListener("pointerover",e=>{if(e.pointerType==="mouse"&&figure()){hover=pickFor(e.target);paint();}});
  host.addEventListener("pointerout",e=>{if(e.pointerType==="mouse"&&figure()){hover=pickFor(e.relatedTarget);paint();}});
  host.addEventListener("focusin",e=>{if(figure()){focus=pickFor(e.target);paint();}});
  host.addEventListener("focusout",e=>{if(figure()){focus=pickFor(e.relatedTarget);paint();}});
  host.addEventListener("keydown",e=>{if(e.key==="Escape"&&figure()){pinned=hover=focus=null;paint();}});
}

// 비중 띠 ↔ 종목별 막대. 같은 조각이 자기 종목 줄로 옮겨 가며, 도넛과 목록의 숫자는 그대로다.
let spread = false;
const weightFlights = new WeakMap();
export const weightStrip = slices => `<div class="weight-strip${spread ? " is-spread" : ""}" data-weights><button type="button" data-weight-toggle aria-pressed="${spread}">종목별 비중 막대</button>
  <div class="weight-track" aria-hidden="true">${slices.map((s, i) => s.value > 0 ? `<i data-weight="${i}" style="flex:${s.value} 1 0;background:${s.color}"></i>` : "").join("")}</div></div>`;
export function bindWeights(host) {
  host.addEventListener("click", e => {
    const button = e.target.closest("[data-weight-toggle]"); if (!button) return;
    const strip = button.closest("[data-weights]");
    const pairs = [...strip.querySelectorAll("[data-weight]")].map(x => [x, host.querySelector(`[data-weight-bar="${x.dataset.weight}"]`)]).filter(x => x[1]);
    weightFlights.get(host)?.forEach(a => a.cancel());
    spread = !spread;
    button.setAttribute("aria-pressed", String(spread));
    // 막대가 자리를 가진 상태에서 양쪽 위치를 잰다
    strip.classList.add("is-spread");
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate;
    const rest = () => strip.classList.toggle("is-spread", spread);
    if (calm) { rest(); return; }
    const from = pairs.map(([a, b]) => { const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      return `translate(${p.x - q.x}px,${p.y - q.y}px) scale(${p.width / q.width},${p.height / q.height})`; });
    const flights = pairs.map(([, b], i) => b.animate({ transform: spread ? [from[i], "none"] : ["none", from[i]] },
      { duration: spread ? 340 : 200, delay: spread ? Math.min(120, i * 16) : 0, easing: "cubic-bezier(.32,.72,0,1)", fill: "both" }));
    weightFlights.set(host, flights);
    Promise.all(flights.map(a => a.finished)).then(() => { rest(); flights.forEach(a => a.cancel()); }, () => {});
  });
}

const giftTurns = new WeakMap();
export function animateGiftBasis(panel, wasVirtual) {
  const virtual=panel.classList.contains("is-virtual");
  const calm=globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if(wasVirtual===virtual || calm || !panel.isConnected || document.visibilityState!=="visible")return;
  if(virtual&&!panel.querySelector(".ln-actual"))return;
  // Only on the explicit basis switch. Later period/redraw events must never replay that switch.
  clearTimeout(giftTurns.get(panel)); panel.dataset.giftTurn=virtual?"virtual":"actual";
  giftTurns.set(panel,setTimeout(()=>{delete panel.dataset.giftTurn;giftTurns.delete(panel);},300));
}

// Join by verified valuation date, never array position. Do not interpolate missing/ambiguous dates.
export function giftComparison(points,realPoints,sum,realSum){
  if(!sum||!realSum||sum.from!==realSum.from||sum.to!==realSum.to)return null;
  const value=new Map(),seen=new Set(),aligned=[];
  for(const p of realPoints||[]){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(p.t))continue;
    if(value.has(p.t))return null;
    value.set(p.t,Number.isFinite(p.v)?p.v:null);
  }
  for(const p of points){
    if(seen.has(p.t))return null;
    seen.add(p.t);aligned.push(Number.isFinite(p.v)?value.get(p.t)??null:null);
  }
  return aligned.some((v,i)=>i>0&&v!==null&&aligned[i-1]!==null)?aligned:null;
}

// 계좌 구성을 바꾸면 같은 종목의 조각이 이전 비중에서 새 비중으로 옮겨 간다. 목록과 숫자는 이미 새 값이고 그림만 뒤따른다.
const ring = 2 * Math.PI * 50;
const turning = new WeakMap();
export function donutShares(host) {
  const live = turning.get(host);
  return [...host.querySelectorAll(".donut [data-arc-key]")].map((arc, i) =>
    ({ key: arc.dataset.arcKey, color: arc.getAttribute("stroke"), share: live ? live.now[i]?.share ?? +arc.dataset.arcShare : +arc.dataset.arcShare }));
}
export function turnDonut(host, before) {
  const group = host.querySelector(".donut svg g"), arcs = group ? [...group.querySelectorAll("[data-arc-key]")] : [];
  turning.delete(host);
  if (!arcs.length || !before.length || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches !== false || document.visibilityState !== "visible") return;
  const old = new Map(before.map(x => [x.key, x])), keys = new Set(arcs.map(a => a.dataset.arcKey));
  const parts = arcs.map(arc => ({ arc, from: old.get(arc.dataset.arcKey)?.share ?? 0, to: +arc.dataset.arcShare,
    rest: [arc.getAttribute("stroke-dasharray"), arc.getAttribute("stroke-dashoffset")] }));
  // 빠진 종목은 끝에서 줄어들며 사라진다
  for (const x of before) if (!keys.has(x.key) && x.share > 0) {
    const arc = arcs[0].cloneNode();
    for (const name of ["data-arc-index", "data-arc-key", "data-arc-end", "data-arc-share", "class"]) arc.removeAttribute(name);
    arc.setAttribute("stroke", x.color); group.append(arc);
    parts.push({ arc, from: x.share, to: 0 });
  }
  if (parts.every(p => Math.abs(p.from - p.to) < .002)) return;
  const state = { now: [] }, t0 = performance.now();
  turning.set(host, state);
  const paint = p => {
    let at = 0;
    state.now = parts.map(({ arc, from, to }) => {
      const share = from + (to - from) * p, len = Math.max(0, share * ring - 1.2);
      arc.setAttribute("stroke-dasharray", `${len} ${ring - len}`); arc.setAttribute("stroke-dashoffset", -at * ring);
      at += share;
      return { share };
    });
  };
  const tick = now => {
    if (turning.get(host) !== state || !group.isConnected) return;
    const t = Math.min(1, Math.max(0, now - t0) / 380);
    if (t < 1) { paint(1 - (1 - t) ** 4); requestAnimationFrame(tick); return; }
    turning.delete(host);
    for (const { arc, rest } of parts) rest ? (arc.setAttribute("stroke-dasharray", rest[0]), arc.setAttribute("stroke-dashoffset", rest[1])) : arc.remove();
  };
  paint(0); requestAnimationFrame(tick);
}
