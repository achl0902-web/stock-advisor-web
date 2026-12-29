// 펼침과 접힘이 같은 길을 오간다. 여는 동작은 원래 details와 같이 즉시 열리고 높이만 뒤따른다.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const FOLDS = ".return-bridge, .pk-fx, .event-clock, .selected-extended, .breakdown-details, .asset-comparison, .sells, .score-group, .range-fine, .gift-settings, .checks, .howto, .day-feature";
const running = new WeakMap();

function fold(box, summary) {
  const from = box.getBoundingClientRect().height, closing = box.open && !box.hasAttribute("data-folding");
  running.get(box)?.cancel();
  box.toggleAttribute("data-folding", closing);
  if (!closing) box.open = true;
  const css = getComputedStyle(box), frame = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce((n, k) => n + parseFloat(css[k]), 0);
  const to = closing ? summary.getBoundingClientRect().height + frame : box.getBoundingClientRect().height;
  const motion = box.animate({ height: [`${from}px`, `${to}px`], overflow: ["clip", "clip"], boxSizing: ["border-box", "border-box"] },
    { duration: closing ? 200 : 280, easing: "cubic-bezier(.32,.72,0,1)" });
  running.set(box, motion);
  motion.finished.then(() => {
    if (running.get(box) !== motion) return;
    running.delete(box);
    if (closing) { box.open = false; box.removeAttribute("data-folding"); }
  }, () => {});
}
document.addEventListener("click", e => {
  const summary = e.target.closest?.("summary"), box = summary?.parentElement;
  if (e.defaultPrevented || calm.matches || !box?.matches(FOLDS) || !box.animate || e.target.closest("a, button, input, select")) return;
  e.preventDefault();
  fold(box, summary);
});
