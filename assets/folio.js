// 갈피: 이미 렌더링한 절에만 위치를 붙인다. 화면 전환, 데이터, 거래 상태와 별개다.
const desktop = matchMedia("(min-width: 1024px)");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const index = document.createElement("nav");
index.className = "folio";
index.setAttribute("aria-label", "이 화면의 목차");
const chapters = [
  [["평가액", ".asset-header"], ["실제 보유", ".asset-holdings"], ["성과 상세", ".asset-detail"]],
  [["조건·주문", ".today-overview"], ["QLD", ".today-qld"], ["자산", ".today-wealth"], ["참고", ".today-ref"], ["일정", ".today-events"]],
  [["기준·검색", ".log-search"], ["판단 목록", "#run-results"], ["이전 판단", "#more-runs"]],
  [["채점 기간", '[aria-label="채점 기간"]'], ["벤치마크 대비", ".panel:has(.bars)"]],
  [["판단", ".run .hero"], ["주문", ".run .col > section.panel"], ["점검", ".run .checks"], ["근거", "#report"]],
];
let stops = [], held = null, pending = 0, chosen = null, destination = null;

function place() {
  const anchor = document.querySelector(desktop.matches ? "#tabbar a:last-of-type" : ".top");
  if (anchor && stops.length) anchor.after(index);
  else index.remove();
  read();
}

// sticky 헤더와 모바일 도크를 뺀 실제 읽기 영역을 기준으로 표시한다.
function inset() {
  if (!desktop.matches) return getComputedStyle(index).position === "sticky"
    ? index.getBoundingClientRect().height + (parseFloat(getComputedStyle(index).top) || 0) : 0;
  return document.querySelector("#view:has(.accounts) > .period-dock")?.getBoundingClientRect().height || 0;
}
function mark(i) {
  if (chosen === i) return;
  chosen = i;
  for (let j = 0; j < stops.length; j++) {
    const button = index.children[j];
    if (j === i) button.setAttribute("aria-current", "location");
    else button.removeAttribute("aria-current");
  }
  index.style.setProperty("--place", i);
}
function read() {
  pending = 0;
  if (held || !index.isConnected || !stops.length) return;
  if (destination) {
    const distance = Math.abs(scrollY - destination.y);
    if (distance <= destination.remaining + 1) { destination.remaining = distance; return; }
  }
  destination = null;
  const at = inset() + Math.min(innerHeight / 4, 148);
  let i = 0;
  for (const [j, el] of stops.entries()) {
    if (el.getBoundingClientRect().top <= at && (!desktop.matches || el.getBoundingClientRect().top > stops[i].getBoundingClientRect().top)) i = j;
  }
  if (scrollY > 8 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2) i = stops.length - 1;
  mark(i);
}
function later() { if (!pending) pending = requestAnimationFrame(read); }

function visit(i, direct = false) {
  const el = stops[i]; if (!el?.isConnected) return;
  const y = i === 0 ? 0 : Math.max(0, scrollY + el.getBoundingClientRect().top - inset() - 12);
  const end = Math.min(y, document.documentElement.scrollHeight - innerHeight);
  destination = { y:end, remaining: Math.abs(end - scrollY) };
  if (direct || still.matches) scrollTo(0, y);
  else scrollTo({ top:y, behavior:"smooth" });
  mark(i);
  if (direct) return;
  if (el.matches("button")) el.focus({preventScroll:true});
  else {
    const label = el.querySelector("h1,h2,summary,label") || el;
    label.tabIndex = -1;
    label.focus({preventScroll:true});
  }
}
index.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (b) visit(Number(b.dataset.stop));
});
// 휴대폰에선 쓸면서 각 장을 훑을 수 있다. 세로 스크롤과 확대는 브라우저에 맡긴다.
index.addEventListener("pointerdown", e => {
  if (!desktop.matches && e.isPrimary && e.button === 0)
    held = { id:e.pointerId, x:e.clientX, moved:false };
});
index.addEventListener("pointermove", e => {
  if (held?.id !== e.pointerId || (!held.moved && Math.abs(e.clientX - held.x) < 9)) return;
  if (!held.moved) { index.setPointerCapture(e.pointerId); held.moved = true; }
  const {left,width} = index.getBoundingClientRect();
  const i = Math.min(stops.length - 1, Math.max(0, Math.floor(stops.length * (e.clientX - left) / width)));
  if (i !== chosen) visit(i, true);
});
index.addEventListener("pointerup", () => { held = null; });
index.addEventListener("pointercancel", () => { held = null; later(); });
desktop.addEventListener("change", place);
addEventListener("resize", later);
addEventListener("scroll", later, {passive:true});

export function outline(view) {
  const group = !window.saFamily && !view.hidden && chapters.find(c => view.querySelector(c[0][1]));
  const rows = (group || []).map(([name,sel]) => [name,view.querySelector(sel)]).filter(([,node]) => node);
  if (rows.length === stops.length && rows.every(([,el],i) => el === stops[i])) return;
  stops = rows.map(([,el]) => el);
  destination = chosen = held = null;
  index.style.setProperty("--count", rows.length);
  index.dataset.context = view.querySelector(".run") ? "판단 상세" : (document.querySelector("#tabbar a[aria-current] span")?.textContent || "") + " 목차";
  index.replaceChildren(...rows.map(([name],i) => {
    const button = document.createElement("button");
    button.type = "button"; button.dataset.stop = i; button.textContent = name;
    return button;
  }));
  place();
}

// 본문이 직접 바뀌는 ‘더 보기’·채점 기간 전환에도 지난 문서의 갈피를 붙잡지 않는다.
const view = document.getElementById("view");
if (view && !window.saFamily) new MutationObserver(() => outline(view)).observe(view, {childList:true});
