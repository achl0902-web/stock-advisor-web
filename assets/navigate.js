// 화면 이동의 연속성: 어디서 왔는지, 보던 자리가 어디였는지, 어느 방향으로 넘어가는지를 한 곳에서 정한다.
//  - 탭 전환은 즉시(하루에 수십 번 하는 일이라 움직이지 않는다). 탭마다 보던 화면과 스크롤을 기억한다.
//  - 목록 → 상세는 앞으로, 돌아오기는 반대로. 누른 줄의 종목 이름이 상세 제목으로 이어진다.
//  - 브라우저가 이미 쓸어 넘기기로 보여 준 이동에는 움직임을 덧붙이지 않는다.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const TAB_ROOT = { assets: "assets", today: "today", sise: "market", log: "log" };
const PLACE = { assets: "자산", today: "오늘", market: "시장", log: "기록", "log/score": "성적", "market/levels": "관심가", "market/etf": "ETF" };

export const tabOf = path => /^(assets|accounts)$/.test(path) ? "assets" : path === "today" ? "today"
  : /^(market(\/|$)|(log|assets)\/(levels|etf)$|etf$)/.test(path) ? "sise" : path === "settings" ? null : "log";
// 상세는 들어온 탭에 속한다: 오늘에서 연 판단은 오늘 탭 안에서 보고 오늘로 돌아간다
const owner = path => trail[cursor]?.path === path ? trail[cursor].origin : null;
export const homeOf = path => owner(path) ? tabOf(owner(path)) : tabOf(path);
const deep = path => /^(run\/|market\/levels\/|settings$)/.test(path);

const spots = new Map();  // 주소 → 스크롤
const resting = {};       // 탭 → 마지막 방문
const trail = [];         // 같은 판단도 어느 목록에서 열었는지 방문마다 따로 기억한다
let cursor = -1, intent = null, uaMoved = false, serial = Date.now();

// 보관하는 것은 화면 안의 행을 다시 찾을 단서뿐. 떼어 낸 문서나 계좌 데이터를 붙잡지 않는다.
export function sourceOf(row) {
  if (!row?.matches("[data-peek], .rr, .bars a, .today-order-action")) return null;
  const attr = row.hasAttribute("data-peek") ? "data-peek" : "href";
  const selector = `#view [${attr}="${CSS.escape(row.getAttribute(attr))}"]`;
  return { selector, index: [...document.querySelectorAll(selector)].indexOf(row) };
}
export function restoreSource(source) {
  if (!source) return;
  const row = document.querySelectorAll(source.selector)[source.index];
  if (!row?.getClientRects().length) return;
  (row.querySelector(".hold-open") || row).focus({ preventScroll: true });
  row.classList.add("is-returned");
  setTimeout(() => row.classList.remove("is-returned"), 950);
}

export const remember = path => { if (path != null) spots.set(path, scrollY); };

// 다음 이동의 성격을 정한다. hashchange 하나에 한 번만 쓴다.
export function arrive(from, to) {
  const { how: asked, source, resume } = intent || {}; intent = null;
  const ua = uaMoved; uaMoved = false;
  // 두 탭이 같은 판단을 가리키면 떠나는 탭이 아닌 복귀할 탭의 원래 행을 쓴다.
  const last = resting[tabOf(to)];
  const previous = asked === "tab" && last?.path === from ? last : trail[cursor];
  // 브라우저 앞/뒤 이동은 원래 방문으로. 구형 WebKit에는 숫자만 남긴다.
  const key = window.navigation?.currentEntry?.key || history.state?.saVisit;
  const found = trail.findIndex(t => t.key === key && t.path === to);
  const back = asked === "back" || (found >= 0 && found < cursor);
  if (found >= 0) cursor = found;
  else {
    const visit = { key: key || ++serial, path: to, origin: resume?.origin, source: resume?.source };
    if (!key) history.replaceState({ ...history.state, saVisit: visit.key }, "");
    if (!back && asked !== "tab" && from != null && !deep(from)) {
      if (deep(to)) visit.origin = from;
      if (source) visit.source = { ...source, from };
    }
    trail.splice(cursor + 1, Infinity, visit);
    if (trail.length > 60) trail.shift();
    cursor = trail.length - 1;
  }
  const sameTab = tabOf(from ?? to) === tabOf(to) || to === "settings" || from === "settings";
  if (homeOf(to)) resting[homeOf(to)] = to.startsWith("log/search/") ? null : trail[cursor]; // 링크 검색은 탭에 남기지 않는다
  const kind = from == null || ua ? "none"
    : back && deep(from) && !deep(to) ? "back"
    : asked === "tab" ? "none"
    : deep(to) && !deep(from) ? "push"
    : sameTab ? "swap" : "none";
  // 새로 여는 화면은 처음부터, 돌아온 화면은 보던 자리부터
  const y = back || asked === "tab" || asked == null ? spots.get(to) || 0 : 0;
  return { kind, y, source: (back || asked === "tab") && previous?.source?.from === to ? previous.source : null };
}

export const goBackTo = path => {
  const to = owner(path) || (path.startsWith("market/levels/") ? "market/levels" : "log");
  return { to, label: PLACE[to] || PLACE[to.split("/")[0]] || "기록" };
};

// 이동을 그린다. names는 앞뒤 화면에서 같은 것으로 이어질 요소를 찾는 함수.
export function play(kind, draw, names) {
  if (kind === "none" || calm.matches || !document.startViewTransition || document.visibilityState !== "visible") { draw(); return; }
  const root = document.documentElement;
  const mark = el => { if (el) el.style.viewTransitionName = "thread"; return el; };
  const seen = el => { const r = el?.getBoundingClientRect(); return r && r.bottom > 0 && r.top < innerHeight ? el : null; };
  root.dataset.nav = kind;
  const old = kind === "swap" ? null : mark(seen(names?.before()));
  let next = null;
  const t = document.startViewTransition(() => {
    if (old) old.style.viewTransitionName = "";
    draw();
    if (old) next = mark(seen(names?.after()));
  });
  t.finished.finally(() => { if (next) next.style.viewTransitionName = ""; if (root.dataset.nav === kind) delete root.dataset.nav; });
}

export const go = (path, how = "link", replace = false, from = null) => { intent = { how, source: sourceOf(from) }; replace ? location.replace("#/" + path) : location.hash = "#/" + path; };
const pathOf = a => a.getAttribute("href").replace(/^#\/?/, "").replace(/\/$/, "");

export function bindNavigation(current) {
  if ("scrollRestoration" in history) history.scrollRestoration = "manual"; // 자리는 위에서 직접 기억한다
  addEventListener("popstate", e => { uaMoved = !!e.hasUAVisualTransition; });
  document.addEventListener("click", e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a) return;
    const here = current(), to = pathOf(a);
    if (a.dataset.tab) {
      // 지금 탭을 다시 누르면 맨 위로(상세를 보고 있었다면 그 탭의 첫 화면으로)
      if (a.getAttribute("aria-current") === "page" && here === TAB_ROOT[a.dataset.tab]) {
        e.preventDefault(); scrollTo({ top: 0, behavior: calm.matches ? "auto" : "smooth" }); return;
      }
      if (a.getAttribute("aria-current") === "page") { if (deep(here) && (owner(here) || to) === to) { e.preventDefault(); back(here); } else intent = { how: "link" }; return; }
      const last = resting[a.dataset.tab];
      // 두 탭에서 같은 판단을 열었다면 해시를 다시 눌러도 이동하지 않는다. 해당 탭의 목록으로 복귀한다.
      intent = { how: "tab" };
      if (last && last.path !== to && last.path !== here) {
        e.preventDefault(); intent.resume = last; location.hash = "#/" + last.path;
      }
      return;
    }
    if (a.classList.contains("back") && deep(here)) { e.preventDefault(); back(here); return; }
    if (here !== to) intent = { how: "link", source: sourceOf(a) };
  });
}
function back(here) {
  const { to } = goBackTo(here);
  intent = { how: "back" };
  if (trail[cursor - 1]?.path === to) history.back(); else location.hash = "#/" + to;
}
