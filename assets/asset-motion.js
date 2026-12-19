// 장식은 실제 평가액 위에만 얹는다. 복사·화면 읽기·다음 갱신에는 항상 최종 문자열을 쓴다.
const calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: true };
const amounts = ".asset-workspace [data-actual-total] [data-krw], .asset-workspace .hold-top [data-krw]";
function key(el) {
  const row = el.closest(".hold");
  return row ? "holding:" + (row.dataset.peek ?? row.querySelector("b")?.textContent) : "total";
}
const enabled = () => !calm.matches && document.visibilityState === "visible";

export function snapshotAmounts(view) {
  const before = new Map();
  if (!enabled()) return before;
  for (const el of view.querySelectorAll(amounts)) {
    // 화면 아래에서 아직 나타나지 않은 행은 계좌를 바꿔도 첫 재생을 남겨 둔다.
    if (!pending?.rows.has(el)) before.set(key(el), el.textContent);
  }
  return before;
}

let pending;
export function stopWatchingAmounts() {
  pending?.observer.disconnect();
  pending = null;
}

export function rollAmounts(view, before) {
  stopWatchingAmounts();
  if (!enabled() || !Element.prototype.animate) return;
  // 휴대폰에서 보유 목록이 화면 아래에 있으면 처음 보일 때 한 번만 재생한다.
  const rows = new Map();
  for (const el of view.querySelectorAll(amounts)) {
    const old = before.get(key(el));
    if (old === el.textContent || !/\d/.test(el.textContent) || el.closest("[hidden]")) continue;
    if (el.closest(".hold") && typeof IntersectionObserver === "function") rows.set(el, old);
    else roll(el, old);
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

function roll(el, old) {
  if (el.getClientRects().length !== 1) return; // 확대 등으로 여러 줄이면 원래 줄바꿈 유지
  const text = el.textContent;
  const sameFormat = old?.replace(/\d/g, "#") === text.replace(/\d/g, "#");
  // 부호·단위·자릿수가 같을 때만 이전 숫자와 자릿수별로 비교한다.
  const down = sameFormat && (/^[-−]/.test(text) ? text > old : text < old);
  const strip = document.createElement("span");
  strip.className = "asset-reels";
  strip.setAttribute("aria-hidden", "true");
  const animations = [];
  for (const [i, ch] of [...text].entries()) {
    const cell = document.createElement("span");
    strip.append(cell);
    cell.dataset.reel = ch;
    if (!/\d/.test(ch) || (sameFormat && old[i] === ch)) continue;
    const start = sameFormat ? old[i] : " ";
    const neighbor = String((Number(ch) + (down ? 1 : 9)) % 10);
    const digits = start === neighbor ? [start, ch] : [start, neighbor, ch];
    cell.dataset.reel = (down ? digits.reverse() : digits).join("\n");
    const frames = ["translateY(0)", `translateY(-${100 * (digits.length - 1)}%)`];
    animations.push(cell.animate({ transform: down ? frames.reverse() : frames }, {
      duration: 340, delay: 45 * animations.length, easing: "ease-out", fill: "both",
    }));
  }
  if (!animations.length) return;
  const value = document.createElement("span");
  value.textContent = text;
  el.classList.add("asset-roll");
  el.replaceChildren(value, strip);
  Promise.allSettled(animations.map(a => a.finished)).then(() => {
    if (value.parentNode !== el) return;
    el.classList.remove("asset-roll");
    el.textContent = text;
  });
}
