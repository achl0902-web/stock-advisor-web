// 자산 화면을 다시 볼 때의 두 가지 단서: 마지막으로 본 평가액과의 차이, 새 시세로 바뀐 보유 줄의 이전 값.
// 이미 계산된 평가액을 이 기기에만 적어 두고 비교한다. 성과를 새로 계산하지 않으며 가족 보기에서는 쓰지 않는다.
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

// 새 시세가 들어와 다시 그린 때만, 평가액이 바뀐 줄에 이전 값을 잠깐 남긴다. 정렬·계좌·기간 변경은 시세 변화가 아니다.
// 날짜가 늦던 종가가 확인된 줄에는 날짜 밑줄을 한 번 잇는다.
const LINGER = 2200, SETTLE = 1400;
let paintedAt = null, marks = new Map(), waiting = null; // marks: 종목 → { old, until(보이기 시작한 뒤 물러날 시각) }
let late = new Set(), settled = new Map(); // 지금 날짜가 늦은 종목, 방금 확인된 종목 → { until }
export const changedHoldings = () => marks.size; // 가장 최근 시세가 들어올 때 바뀐 종목 수
// 시세가 늦어 지난 평가 기록으로 대신 보이는 동안에는 어느 종목이 늦은지만 적어 둔다(기준일이 엇갈려 목록이 비어 있어도).
export function noteLate(symbols) { late = new Set(symbols); }
export function markChanged(root, before, boardAt, lateNow = []) {
  const rows = [...root.querySelectorAll(".hold[data-hold-index]")];
  if (paintedAt != null && +boardAt > paintedAt) {
    marks = new Map(rows.flatMap(row => {
      const el = row.querySelector(".hold-top [data-krw]"), old = before.get(`holding:${row.dataset.peek}:value`);
      return el && old !== undefined && old !== el.textContent ? [[row.dataset.peek, { old, until: 0 }]] : [];
    }));
    settled = new Map();
  }
  const done = rows.filter(row => late.has(row.dataset.peek) && row.querySelector(".price-date") && !row.querySelector(".is-late"));
  if (done.length) settled = new Map(done.map(row => [row.dataset.peek, { until: 0 }]));
  noteLate(lateNow);
  if (+boardAt) paintedAt = +boardAt;
  waiting?.disconnect(); waiting = null;
  // 같은 시세로 한 번 더 그려도(판단 기록을 이어 읽은 때) 남은 시간만큼 이어 보인다
  const due = m => m && (!m.until || m.until > Date.now());
  const show = row => { const k = row.dataset.peek; if (due(marks.get(k))) showOld(row, marks.get(k)); if (due(settled.get(k))) showSettled(row, settled.get(k)); };
  const left = rows.filter(row => due(marks.get(row.dataset.peek)) || due(settled.get(row.dataset.peek)));
  if (!left.length) return;
  left.forEach(row => row.classList.toggle("is-changed", !!due(marks.get(row.dataset.peek))));
  if (typeof IntersectionObserver !== "function") return left.forEach(show);
  // 목록이 화면 아래에 있으면 처음 보일 때부터 센다
  const dock = root.querySelector(".period-dock"), under = dock && innerWidth < 1024 ? Math.max(0, innerHeight - dock.getBoundingClientRect().top) : 0;
  waiting = new IntersectionObserver((entries, seen) => { for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); show(e.target); } }, { rootMargin: `0px 0px -${Math.round(under)}px`, threshold: .6 });
  left.forEach(row => waiting.observe(row));
}
// 확인된 날짜의 점선이 실선으로 이어졌다 사라진다. 공통 날짜라 평소 숨는 줄은 그동안만 보이고 자리를 차지하지 않는다.
function showSettled(row, mark) {
  const day = row.querySelector(".price-date");
  mark.until ||= Date.now() + SETTLE;
  if (!day || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  day.style.setProperty("--spent", `${Date.now() - mark.until + SETTLE}ms`);
  day.classList.add("is-settled");
  setTimeout(() => day.classList.remove("is-settled"), mark.until - Date.now());
}
// 지금 금액은 자리·글자를 바꾸지 않는다. 이전 값은 그 왼쪽으로 비켜나고, 이름이 길어 자리가 없으면 금액 위에 선다.
function showOld(row, mark) {
  const amount = row.querySelector(".hold-top [data-krw]"), box = amount?.closest(".fig");
  if (!box || !row.isConnected) return;
  if (!/\d/.test(mark.old)) { row.classList.remove("is-changed"); return; } // 확인되지 않던 금액은 이전 값이 없다
  const first = !mark.until, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (first) mark.until = Date.now() + LINGER;
  const was = document.createElement("span");
  was.className = "hold-was"; was.setAttribute("aria-hidden", "true"); was.textContent = `${mark.old} →`;
  box.append(was);
  const name = document.createRange(); name.selectNodeContents(row.querySelector(".hold-open") ?? row.querySelector(".hold-top > b"));
  const a = amount.getBoundingClientRect(), b = box.getBoundingClientRect(), tags = [...row.querySelectorAll(".hold-top > b .tag")].map(x => x.getBoundingClientRect().right);
  const above = a.left - Math.max(name.getBoundingClientRect().right, ...tags) < was.offsetWidth + 16;
  if (above) was.textContent = `이전 ${mark.old}`;
  was.classList.toggle("is-above", above);
  was.style.right = above ? "0" : `${b.right - a.left + 8}px`; // 위에 설 때는 비중까지 포함한 오른쪽 끝에 맞춰 이름 쪽으로 넘치지 않는다
  was.style.top = `${a.top - b.top + (above ? 0 : (a.height - was.offsetHeight) / 2)}px`;
  if (first && !calm) was.animate(above ? { transform: ["none", "translateY(-100%)"] } : { transform: [`translateX(${was.offsetWidth + 8}px)`, "none"] }, { duration: 240, easing: "cubic-bezier(.32,.72,0,1)" });
  setTimeout(() => {
    const end = () => { was.remove(); row.classList.remove("is-changed"); };
    if (calm || !was.isConnected) end(); else was.animate({ opacity: [1, 0] }, { duration: 260, fill: "forwards" }).finished.then(end, end);
  }, Math.max(0, mark.until - Date.now()));
}

// 큰 총액이 화면 위로 나가면 같은 글자를 작은 띠로 남긴다. 띠는 화면용 복제라 낭독기·키보드 순서에는 넣지 않는다.
export const miniBar = () => `<button type="button" class="asset-mini" data-asset-mini tabindex="-1" aria-hidden="true"><b class="fig"></b><span class="fig"></span></button>`;
export function syncMini(view) {
  const bar = view.querySelector("[data-asset-mini]"), total = view.querySelector(".asset-header .total");
  if (!bar || !total) return;
  const shown = [...total.querySelectorAll("[data-actual-total], [data-virtual-total]")].find(x => !x.hidden);
  const rate = view.querySelector(".perf > div:last-child b");
  bar.firstElementChild.textContent = shown?.textContent || "";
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
