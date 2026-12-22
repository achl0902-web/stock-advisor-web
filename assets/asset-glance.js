// 자산 화면을 다시 볼 때의 두 가지 단서: 마지막으로 본 평가액과의 차이, 새 시세로 바뀐 보유 줄.
// 이미 계산된 평가액을 이 기기에만 적어 두고 비교한다. 성과를 새로 계산하지 않으며 가족 보기에서는 쓰지 않는다.
import { unitMark } from "./ui.js";
const KEY = "sa:seen", MAX = 24;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } };
let saved = load(), current = {};

export const lastSeen = scope => {
  const x = window.saFamily ? null : saved[scope];
  return x && Number.isFinite(x.v) && Number.isFinite(x.at) ? x : null;
};
export function noteSeen(scope, v) { if (!window.saFamily && Number.isFinite(v)) current[scope] = { v, at: Date.now() }; }
function keep() {
  if (window.saFamily || !Object.keys(current).length) return;
  saved = Object.fromEntries(Object.entries({ ...saved, ...current }).sort((a, b) => b[1].at - a[1].at).slice(0, MAX));
  current = {};
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* 저장소가 막힌 브라우저 */ }
}
export function forgetSeen() {
  saved = {}; current = {};
  try { localStorage.removeItem(KEY); } catch { /* 무시 */ }
}
// 화면을 끄거나 떠날 때 본 값이 다음 비교의 기준이 된다.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") keep(); });
addEventListener("pagehide", keep);

// 새 시세가 들어와 다시 그린 때만 바뀐 줄을 표시한다. 정렬·계좌 변경은 시세 변화가 아니다.
let paintedAt = null, marks = new Set(), markedAt = 0;
export const changedHoldings = () => marks.size; // 가장 최근 시세가 들어올 때 바뀐 종목 수
export function markChanged(root, before, boardAt) {
  const rows = [...root.querySelectorAll(".hold[data-hold-index]")];
  if (paintedAt != null && +boardAt > paintedAt) {
    markedAt = Date.now();
    marks = new Set(rows.filter(row => {
      const el = row.querySelector(".hold-top [data-krw]"), old = before.get(`holding:${row.dataset.peek}:value`);
      return el && old !== undefined && old !== el.textContent;
    }).map(row => row.dataset.peek));
  }
  if (+boardAt) paintedAt = +boardAt;
  // 같은 시세로 곧바로 한 번 더 그려도(판단 기록을 이어 읽은 때) 표시가 끊기지 않게 한다
  if (Date.now() - markedAt < 1100) for (const row of rows) row.classList.toggle("is-changed", marks.has(row.dataset.peek));
}

// 큰 총액이 화면 위로 나가면 같은 글자를 작은 띠로 남긴다. 띠는 화면용 복제라 낭독기·키보드 순서에는 넣지 않는다.
export const miniBar = () => `<button type="button" class="asset-mini" data-asset-mini tabindex="-1" aria-hidden="true"><b class="fig"></b><span class="fig"></span></button>`;
export function syncMini(view) {
  const bar = view.querySelector("[data-asset-mini]"), total = view.querySelector(".asset-header .total");
  if (!bar || !total) return;
  const shown = [...total.querySelectorAll("[data-actual-total], [data-virtual-total]")].find(x => !x.hidden);
  const rate = view.querySelector(".perf > div:last-child b");
  bar.firstElementChild.innerHTML = unitMark(shown?.textContent || "");
  bar.lastElementChild.textContent = rate?.textContent || "";
  bar.lastElementChild.className = rate?.className || "fig";
  bar.classList.toggle("is-virtual", shown?.hasAttribute("data-virtual-total") || false);
  seat(bar, total);
  if (bar.dataset.bound) return;
  bar.dataset.bound = "";
  bar.addEventListener("click", () => scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }));
  follow?.();
  follow = track(bar, total);
}

// 도착점: 총액이 띠 높이를 다 지났을 때 띠의 글자와 크기·가운데가 겹치도록 잰다
function seat(bar, total) {
  const big = total.querySelector("[data-total]"), small = bar.firstElementChild, h = total.offsetHeight;
  if (!big || !h || !small.offsetHeight) return;
  big.style.setProperty("--seat-scale", (parseFloat(getComputedStyle(small).fontSize) / parseFloat(getComputedStyle(total).fontSize)).toFixed(4));
  big.style.setProperty("--seat-y", `${(small.offsetTop + small.offsetHeight / 2 - (48 - h + big.offsetTop - total.offsetTop + big.offsetHeight / 2)).toFixed(1)}px`);
}

// 스크롤 위치를 그대로 옮긴다. CSS가 직접 따라가는 브라우저에서는 아무 일도 하지 않는다.
let follow;
const native = globalThis.CSS?.supports?.("(animation-timeline: view()) and (timeline-scope: --total)");
function track(bar, total) {
  const calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: true };
  let frame = 0;
  const paint = () => {
    frame = 0;
    if (!bar.isConnected || native && !calm.matches) return;
    const r = total.getBoundingClientRect(), h = r.height || 1;
    // 동작 줄이기에서는 크기·위치를 바꾸지 않고 총액이 다 지나간 뒤에만 띠를 보인다
    const at = calm.matches ? Number(r.bottom <= 48) : Math.max(0, Math.min(1, (48 + .9 * h - r.top) / (1.9 * h)));
    bar.style.setProperty("--at", at);
    bar.classList.toggle("is-on", at > 0);
    total.querySelector("[data-total]")?.style.setProperty("--at", calm.matches ? 0 : at);
  };
  const next = globalThis.requestAnimationFrame ?? (fn => (fn(), 0));
  const queue = () => { frame ||= next(paint); };
  const resize = () => { seat(bar, total); queue(); };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", resize);
  calm.addEventListener?.("change", queue);
  queue();
  return () => { removeEventListener("scroll", queue); removeEventListener("resize", resize); calm.removeEventListener?.("change", queue); globalThis.cancelAnimationFrame?.(frame); };
}
