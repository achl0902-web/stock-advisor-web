// 눌러 펴는 칸을 높이로 잇는다. hidden은 누른 즉시 바뀌어 조작·낭독은 기다리지 않고, 접히는 200ms 동안만 보이는 모습을 남긴다.
const running = new WeakMap();
export function slide(el, open) {
  const from = el.getClientRects().length ? el.getBoundingClientRect().height : 0;
  running.get(el)?.cancel(); running.delete(el);
  delete el.dataset.closing;
  el.hidden = !open;
  if (!el.animate || document.visibilityState !== "visible" || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches !== false) return;
  if (!open) { if (!from) return; el.dataset.closing = ""; el.inert = true; }
  const css = getComputedStyle(el), shut = { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: "0px", opacity: 0 };
  const full = { height: `${from || el.getBoundingClientRect().height}px`, paddingTop: css.paddingTop, paddingBottom: css.paddingBottom, marginBottom: css.marginBottom, opacity: 1 };
  if (open) full.height = `${el.getBoundingClientRect().height}px`;
  const clip = { overflow: "clip", boxSizing: "border-box" };
  const motion = el.animate([{ ...(open ? { ...shut, height: `${from}px` } : full), ...clip }, { ...(open ? full : shut), ...clip }], { duration: open ? 240 : 180, easing: "cubic-bezier(.32,.72,0,1)" });
  running.set(el, motion);
  const rest = () => { if (running.get(el) !== motion) return; running.delete(el); delete el.dataset.closing; el.inert = false; };
  motion.finished.then(rest, () => {});
  if (open) el.inert = false;
}
