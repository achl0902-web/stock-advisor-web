// 보던 화면 위에 겹쳐 여는 종이 한 장. 휴대폰은 아래에서 올라오고 손가락을 따라 내려가며 닫힌다.
// 넓은 화면은 오른쪽에 붙고 뒤 화면을 계속 쓸 수 있다(다른 줄을 누르면 내용만 바뀐다).
// 뒤로 가기(쓸어 넘기기 포함)로도 닫힌다. 주소는 바꾸지 않으므로 뒤 화면과 스크롤은 그대로다.
import { icon } from "./ui.js";
const wide = matchMedia("(min-width: 1024px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const EASE = "cubic-bezier(.32,.72,0,1)";
let sheet = null; // {dialog, panel, shade, from, pushed, modal}
let anim = null;

const offset = panel => { const t = getComputedStyle(panel).transform; return t === "none" ? [0, 0] : (m => [m.m41, m.m42])(new DOMMatrix(t)); };
const away = modal => modal ? "translate3d(0,100%,0)" : "translate3d(28px,0,0)";

function slide(to, { ms = 360, ease = EASE, shade = 1 } = {}) {
  const { panel, shade: veil, modal } = sheet;
  const from = getComputedStyle(panel).transform, dim = getComputedStyle(veil).opacity, see = getComputedStyle(panel).opacity;
  anim?.forEach(a => a.cancel());
  panel.style.transform = to; veil.style.opacity = shade; panel.style.opacity = modal ? 1 : shade;
  if (calm.matches) { anim = null; return Promise.resolve(); }
  const o = { duration: ms, easing: ease };
  anim = [panel.animate([{ transform: from === "none" ? "translate3d(0,0,0)" : from, opacity: see }, { transform: to, opacity: modal ? 1 : shade }], o), veil.animate([{ opacity: dim }, { opacity: shade }], { duration: ms, easing: "ease-out" })];
  return anim[0].finished.catch(() => {});
}

export function openSheet({ title, html, from }) {
  if (sheet && !sheet.closing) { fill({ title, html }); sheet.from = from; sheet.scroller.scrollTop = 0; return sheet.body; }
  if (sheet) finish();
  const modal = !wide.matches;
  const dialog = document.createElement("dialog");
  dialog.className = `sheet${modal ? "" : " is-side"}`;
  dialog.setAttribute("aria-labelledby", "sheet-title");
  dialog.innerHTML = `<div class="sheet-shade"></div><div class="sheet-panel" tabindex="-1" autofocus>
    <div class="sheet-bar"><i class="sheet-grab" aria-hidden="true"></i><div class="sheet-title" id="sheet-title"></div>
      <button class="sheet-x" type="button" aria-label="닫기"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg></button></div>
    <div class="sheet-scroll"><div class="sheet-body"></div></div></div>`;
  document.body.append(dialog);
  const $ = s => dialog.querySelector(s);
  sheet = { dialog, modal, from, panel: $(".sheet-panel"), shade: $(".sheet-shade"), scroller: $(".sheet-scroll"), body: $(".sheet-body"), pushed: false, rest: 0 };
  fill({ title, html });
  sheet.panel.style.transform = away(modal); sheet.shade.style.opacity = 0; if (!modal) sheet.panel.style.opacity = 0;
  if (modal) { dialog.showModal(); sheet.panel.focus({ preventScroll: true }); } else { room(from, true); dialog.show(); }
  if (modal) { history.pushState({ sheet: true }, ""); sheet.pushed = true; }
  dialog.addEventListener("cancel", e => { e.preventDefault(); closeSheet(); });
  $(".sheet-x").addEventListener("click", () => closeSheet());
  sheet.shade.addEventListener("click", () => closeSheet());
  if (modal) {
    drag(sheet);
    const s = sheet, raise = () => { if (s.rest && !s.closing) { s.rest = 0; slide("translate3d(0,0,0)", { ms: 320 }); } };
    s.scroller.addEventListener("wheel", raise, { passive: true });
    s.body.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) raise(); });
  }
  // 내용이 길면 화면의 6할 높이에서 먼저 멈춰 뒤 화면을 남기고, 위로 밀거나 스크롤하면 끝까지 올라온다
  const h = sheet.panel.offsetHeight, mid = innerHeight * .6;
  if (modal && h > mid + 60) sheet.rest = Math.round(h - mid);
  slide(`translate3d(0,${sheet.rest}px,0)`, { ms: modal ? 420 : 220 });
  return sheet.body;
}
function fill({ title, html }) {
  sheet.dialog.querySelector(".sheet-title").innerHTML = title;
  sheet.body.innerHTML = html;
}
// 열린 채로 내용만 새로 채운다. 읽던 자리와 종이 윗변은 움직이지 않게 한다.
export function refillSheet({ title, html }) {
  const s = sheet;
  if (!s || s.closing) return;
  const y = s.scroller.scrollTop, was = s.panel.offsetHeight, shown = was - s.rest, held = s.panel.contains(document.activeElement) && document.activeElement !== s.panel ? document.activeElement.className : null;
  fill({ title, html });
  s.scroller.scrollTop = y;
  if (held && !s.panel.contains(document.activeElement)) s.panel.focus({ preventScroll: true });
  const h = s.panel.offsetHeight;
  if (!s.modal || h === was) return;
  s.rest = s.rest || h - shown > 60 && shown < innerHeight * .6 ? Math.max(0, Math.round(h - Math.max(shown, Math.min(h, innerHeight * .6)))) : 0;
  slide(`translate3d(0,${s.rest}px,0)`, { ms: 200 });
}

// 옆에 붙을 자리를 내주면서도 누른 줄은 화면의 같은 높이에 둔다
function room(el, on) {
  const at = el?.getBoundingClientRect().top;
  document.documentElement.classList.toggle("has-side", on);
  if (at != null && el.isConnected) scrollBy(0, el.getBoundingClientRect().top - at);
}
function finish() {
  const s = sheet; sheet = null; anim = null;
  s.dialog.close(); s.dialog.remove();
  if (!s.modal) room(s.from, false);
  return s;
}
// silent: 주소가 이미 바뀌는 중이라 기록을 되돌리지 않는다. ms·ease: 손가락 속도를 이어받은 닫힘
export function closeSheet({ silent = false, ms = 260, ease = EASE, popped = false } = {}) {
  const s = sheet;
  if (!s || s.closing) return;
  s.closing = true;
  if (s.pushed && !silent && !popped) history.back();
  const refocus = () => { if (!silent && s.from?.isConnected) s.from.focus({ preventScroll: true }); };
  if (silent) { finish(); return; }
  s.dialog.style.pointerEvents = "none";
  slide(away(s.modal), { ms, ease, shade: 0 }).then(() => { if (sheet === s) finish(); refocus(); });
}
addEventListener("keydown", e => { if (e.key === "Escape" && sheet && !sheet.modal && !e.defaultPrevented) closeSheet(); });
addEventListener("popstate", e => { if (sheet?.pushed && !sheet.closing) closeSheet({ popped: true, ...(e.hasUAVisualTransition ? { ms: 1 } : {}) }); });

// 손가락을 그대로 따라간다. 본문은 맨 위에서 더 내릴 때만 종이가 움직이고, 그 밖에는 평소처럼 스크롤된다.
function drag(s) {
  const { panel, shade, scroller, dialog } = s;
  let t0 = null, held = false, base = 0, pts = [];
  const move = y => {
    const d = base + y - t0.y, h = panel.offsetHeight;
    const at = d > 0 ? d : -Math.sqrt(-d) * 1.6; // 끝까지 올라온 뒤에는 고무줄처럼 조금만
    panel.style.transform = `translate3d(0,${at}px,0)`;
    shade.style.opacity = Math.max(0, Math.min(1, 1 - Math.max(0, at - s.rest) / (h - s.rest)));
    pts.push([performance.now(), y]); if (pts.length > 5) pts.shift();
  };
  dialog.addEventListener("touchstart", e => {
    if (s.closing || e.touches.length > 1) return;
    const p = e.touches[0];
    t0 = { x: p.clientX, y: p.clientY, bar: !!e.target.closest(".sheet-bar"), out: !e.target.closest(".sheet-panel") };
    held = false; pts = [];
  }, { passive: true });
  dialog.addEventListener("touchmove", e => {
    if (!t0) return;
    const p = e.touches[0], dx = p.clientX - t0.x, dy = p.clientY - t0.y;
    if (t0.out) { e.preventDefault(); return; } // 어두운 바탕을 끌어도 뒤 화면이 움직이지 않게
    if (!held) {
      if (Math.abs(dy) < 5 || Math.abs(dx) > Math.abs(dy)) return;
      if (!t0.bar && !s.rest && (dy < 0 || scroller.scrollTop > 0)) { t0 = null; return; }
      held = true; base = offset(panel)[1]; t0.y = p.clientY; // 움직이던 중이면 그 자리에서 잡는다
      anim?.forEach(a => a.cancel()); anim = null;
      panel.classList.add("is-held");
    }
    e.preventDefault(); move(p.clientY);
  }, { passive: false });
  const drop = () => {
    if (!t0 || !held) { t0 = null; return; }
    t0 = null; held = false; panel.classList.remove("is-held");
    const a = pts[0], b = pts.at(-1), v = a && b && b[0] > a[0] && performance.now() - b[0] < 80 ? (b[1] - a[1]) / (b[0] - a[0]) : 0; // px/ms
    const y = offset(panel)[1], h = panel.offsetHeight, left = h - y, down = y - s.rest;
    if (down > 0 ? v > .45 || (down > (h - s.rest) * .36 && v > -.2) : v > 1.6) closeSheet({ ms: Math.max(140, Math.min(320, left / Math.max(v, .9))), ease: "cubic-bezier(.2,.6,.4,1)" });
    else {
      if (s.rest && (v < -.3 || (y < s.rest / 2 && v < .3))) s.rest = 0;
      slide(`translate3d(0,${s.rest}px,0)`, { ms: 340 });
    }
  };
  dialog.addEventListener("touchend", drop); dialog.addEventListener("touchcancel", drop);
}
