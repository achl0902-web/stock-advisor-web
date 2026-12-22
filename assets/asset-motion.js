// 장식은 자산 화면 수치 위에만 얹는다. 복사·화면 읽기·다음 갱신에는 항상 최종 문자열을 쓴다.
const calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: true };
const amounts = ".asset-workspace :is([data-actual-total] [data-krw], .hold-top [data-krw], [data-asset-figure])";
function key(el) {
  const row = el.closest(".hold");
  const field = el.dataset.assetFigure || "value";
  return row ? `holding:${row.dataset.peek ?? row.querySelector("b")?.textContent}:${field}` : field;
}
const enabled = () => !calm.matches && document.visibilityState === "visible";

const UNIT = { 억: 1e8, 만: 1e4, K: 1e3, M: 1e6, B: 1e9 };
// 이미 표시된 글자의 크기만 비교한다(굴림 방향용). 통화·비율이 다르면 비교하지 않는다.
export function shownAmount(text = "") {
  const kind = text.includes("%") ? "%" : text.includes("$") ? "$" : "원";
  let value = 0, seen = false;
  for (const [, n, unit] of text.replace(/,/g, "").matchAll(/(\d+(?:\.\d+)?)\s*([억만KMB]?)/g)) {
    value += Number(n) * (UNIT[unit] || 1);
    seen = true;
  }
  return seen ? { kind, value: /^\s*[-−]/.test(text) ? -value : value } : null;
}

// 화면을 떠날 때의 표시값. 다른 탭에 있는 동안 새로 그려져도 바뀐 값만 알아볼 수 있게 한다.
let lastShown = new Map();
export function rememberAmounts(view) { lastShown = new Map(readAmounts(view)); }

function readAmounts(view) {
  // 아직 화면에 나타나지 않은 행은 마지막으로 실제 본 값을 기준으로 남긴다.
  return [...view.querySelectorAll(amounts)].flatMap(el => {
    const text = pending?.rows.has(el) ? pending.rows.get(el) : el.textContent;
    return text == null ? [] : [[key(el), text]];
  });
}

export function snapshotAmounts(view) {
  const before = new Map();
  if (!enabled()) return before;
  for (const [k, text] of readAmounts(view)) before.set(k, text);
  return before.size ? before : new Map(lastShown);
}

let pending;
export function stopWatchingAmounts() {
  pending?.observer.disconnect();
  pending = null;
}

export function rollAmounts(view, before = new Map()) {
  stopWatchingAmounts();
  if (!enabled()) { finishAmountRolls(view); return; }
  if (!Element.prototype.animate) return;
  // 휴대폰에서 보유 목록이 화면 아래에 있으면 처음 보일 때 한 번만 재생한다.
  const rows = new Map();
  for (const el of view.querySelectorAll(amounts)) {
    const old = before.get(key(el));
    if (old === undefined || old === el.textContent || // 비교할 이전 값이 없거나 같으면 움직이지 않는다
        shownAmount(old)?.kind !== shownAmount(el.textContent)?.kind || !/\d/.test(el.textContent) || el.closest("[hidden]")) continue;
    if (el.closest(".hold") && typeof IntersectionObserver === "function") rows.set(el, old);
    else if (!el.closest(".asset-detail, .ln-selected") || onScreen(el)) roll(el, old); // 화면 밖 성과 상세는 나중에 내려가 볼 때 뒤늦게 움직이지 않는다
  }
  if (!rows.size) return;
  const dock = view.querySelector(".period-dock");
  const bottom = dock && innerWidth < 1024 ? Math.max(0, innerHeight - dock.getBoundingClientRect().top) : 0;
  const observer = new IntersectionObserver(entries => {
    if (observer !== pending?.observer) return;
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !rows.has(target)) continue;
      observer.unobserve(target);
      if (enabled() && target.isConnected) roll(target, rows.get(target));
      rows.delete(target);
    }
    if (!rows.size) stopWatchingAmounts();
  }, { rootMargin: `0px 0px -${Math.round(bottom)}px` });
  pending = { observer, rows };
  for (const el of rows.keys()) observer.observe(el);
}

function onScreen(el) {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight;
}

const running = new WeakMap();
export function finishAmountRolls(root) {
  for (const el of root.querySelectorAll(".asset-roll")) running.get(el)?.();
}
// A system preference can change with an animation already visible or rows still pending.
calm.addEventListener?.("change", event => {
  if (!event.matches) return;
  stopWatchingAmounts();
  finishAmountRolls(document);
});
function roll(el, old) {
  running.get(el)?.();
  if (el.getClientRects().length !== 1) return; // 확대 등으로 여러 줄이면 원래 줄바꿈 유지
  const text = el.textContent;
  const sameFormat = old?.replace(/\d/g, "#") === text.replace(/\d/g, "#");
  const down = shownAmount(text).value < shownAmount(old).value; // 자릿수·단위·부호가 바뀌어도 실제 크기로 정한다
  const strip = document.createElement("span");
  strip.className = "asset-reels";
  strip.setAttribute("aria-hidden", "true");
  const animations = [], was = old?.match(/\d/g) ?? [];
  for (const [i, ch] of [...text].entries()) {
    const cell = document.createElement("span");
    strip.append(cell);
    cell.dataset.reel = ch;
    if (!/\d/.test(ch) || (sameFormat && old[i] === ch)) continue;
    // 자릿수가 달라지면 오른쪽 끝부터 맞춰, 자리가 비었다 채워지지 않고 보이던 숫자에서 이어진다
    const start = sameFormat ? old[i] : was[was.length - (text.slice(i).match(/\d/g).length)] ?? " ";
    const neighbor = String((Number(ch) + (down ? 1 : 9)) % 10);
    const digits = start === neighbor || start === ch ? [neighbor, ch] : [start, neighbor, ch];
    cell.dataset.reel = (down ? digits.reverse() : digits).join("\n");
    const frames = ["translateY(0)", `translateY(-${100 * (digits.length - 1)}%)`];
    animations.push(cell.animate({ transform: down ? frames.reverse() : frames }, {
      duration: 340, delay: 45 * animations.length, easing: "ease-out", fill: "both",
    }));
  }
  if (!animations.length) return;
  // Marked values already have a stable accessible text node, including the chart's live region.
  const stable = el.firstElementChild;
  if (!stable) {
    const value = document.createElement("span");
    value.textContent = text;
    el.replaceChildren(value);
  }
  el.classList.add("asset-roll");
  el.append(strip);
  const finish = () => {
    if (running.get(el) !== finish) return;
    running.delete(el);
    strip.remove();
    for (const a of animations) a.cancel();
    el.classList.remove("asset-roll");
  };
  running.set(el, finish);
  Promise.allSettled(animations.map(a => a.finished)).then(finish);
}
