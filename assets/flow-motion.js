// 자리를 잇는 두 가지: 누른 글자가 새 자리로 옮겨 가기, 옆으로 밀어 이웃으로 넘기기. 값은 만들지도 바꾸지도 않는다.
const calm = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches !== false || document.visibilityState !== "visible";
export const GLIDE = "cubic-bezier(.32,.72,0,1)";

// 한 줄로 온전히 보이는 글자만 잇는다. 두 줄로 접혔거나 화면 밖이면 null
export function textSpot(el) {
  if (!el || calm()) return null;
  const range = document.createRange(); range.selectNodeContents(el);
  const boxes = [...range.getClientRects()].filter(r => r.width);
  if (!boxes.length || boxes.some(r => Math.abs(r.top - boxes[0].top) > 2)) return null;
  const top = boxes[0].top, left = Math.min(...boxes.map(r => r.left)), bottom = Math.max(...boxes.map(r => r.bottom));
  return bottom < 0 || top > innerHeight ? null : { left, top, height: bottom - top, size: parseFloat(getComputedStyle(el).fontSize) };
}
export function flyText(from, el, ms = 320) {
  const to = from && textSpot(el);
  if (!to) return;
  const css = getComputedStyle(el), fly = document.createElement("span");
  fly.className = "text-flight"; fly.setAttribute("aria-hidden", "true"); fly.textContent = el.textContent;
  Object.assign(fly.style, { font: css.font, letterSpacing: css.letterSpacing, fontVariantNumeric: css.fontVariantNumeric, color: css.color, lineHeight: `${to.height}px` });
  document.body.append(fly);
  const hide = el.animate({ opacity: [0, 0] }, { duration: ms });
  const move = fly.animate({ transform: [`translate(${from.left}px,${from.top}px) scale(${from.size / to.size})`, `translate(${to.left}px,${to.top}px)`] }, { duration: ms, easing: GLIDE, fill: "both" });
  // 날아가는 동안 화면을 밀면 도착할 자리가 달라지므로 그 자리에서 끝낸다
  const stop = () => move.cancel(), quit = new AbortController();
  for (const type of ["wheel", "touchmove"]) addEventListener(type, stop, { passive: true, signal: quit.signal });
  const done = () => { quit.abort(); hide.cancel(); fly.remove(); };
  move.finished.then(done, done);
}

export const slideFrom = (el, dir) => { if (el && !calm()) el.animate({ transform: [`translateX(${dir * 40}px)`, "none"], opacity: [.2, 1] }, { duration: 240, easing: GLIDE }); };

// 손가락을 그대로 따라오고, 충분히 밀면 go(1|-1)를 부른다. go가 false면(끝이면) 제자리로 돌아온다.
// 화면 가장자리 24px은 브라우저의 뒤로 가기에 남긴다.
export function swipeable(area, go) {
  const quit = new AbortController(), on = (type, run, more) => area.addEventListener(type, run, { signal: quit.signal, ...more });
  let pen = null, dragged = false;
  const place = x => { area.style.transform = x ? `translateX(${x}px)` : ""; };
  on("pointerdown", e => {
    dragged = false;
    pen = e.pointerType === "touch" && e.isPrimary && e.clientX > 24 && e.clientX < innerWidth - 24 ? { id: e.pointerId, x: e.clientX, y: e.clientY, d: 0 } : null;
  });
  on("pointermove", e => {
    if (pen?.id !== e.pointerId) return;
    const d = e.clientX - pen.x, dy = e.clientY - pen.y;
    if (!dragged && (Math.abs(d) < 10 || Math.abs(d) < Math.abs(dy) * 1.4)) return;
    if (!dragged) { dragged = true; try { area.setPointerCapture(e.pointerId); } catch { /* 이미 뗀 손가락 */ } }
    pen.d = d; place(d);
  });
  const drop = e => {
    if (pen?.id !== e.pointerId) return;
    const { d } = pen; pen = null;
    if (!dragged) return;
    place(0);
    if (e.type === "pointerup" && Math.abs(d) > 56 && go(d < 0 ? 1 : -1) !== false) return;
    if (!calm()) area.animate({ transform: [`translateX(${d}px)`, "none"] }, { duration: 220, easing: GLIDE });
  };
  on("pointerup", drop); on("pointercancel", drop);
  on("click", e => { if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); } }, { capture: true });
  return () => { quit.abort(); place(0); };
}
