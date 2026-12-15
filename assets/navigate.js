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
export const homeOf = path => origin.has(path) && tabOf(origin.get(path)) || tabOf(path);
const deep = path => /^(run\/|market\/levels\/|settings$)/.test(path);

const spots = new Map();  // 주소 → 스크롤
const resting = {};       // 탭 → 마지막으로 보던 주소
const origin = new Map(); // 상세 주소 → 들어온 목록 주소
const trail = [];         // 이 문서 안에서 지나온 주소
let intent = null, uaMoved = false;

export const remember = path => { if (path != null) spots.set(path, scrollY); };

// 다음 이동의 성격을 정한다. hashchange 하나에 한 번만 쓴다.
export function arrive(from, to) {
  const asked = intent; intent = null;
  const ua = uaMoved; uaMoved = false;
  const back = asked === "back" || asked == null && trail.at(-2) === to;
  if (back && trail.at(-2) === to) trail.pop(); else if (trail.at(-1) !== to) trail.push(to);
  if (trail.length > 60) trail.shift();
  const sameTab = tabOf(from ?? to) === tabOf(to) || to === "settings" || from === "settings";
  if (!back && asked !== "tab" && deep(to) && from != null && !deep(from)) origin.set(to, from);
  if (homeOf(to)) resting[homeOf(to)] = to.startsWith("log/search/") ? "log" : to; // 링크로 걸린 검색은 탭의 마지막 자리로 남기지 않는다
  const kind = from == null || ua ? "none"
    : back && deep(from) && !deep(to) ? "back"
    : asked === "tab" ? "none"
    : deep(to) && !deep(from) ? "push"
    : sameTab ? "swap" : "none";
  // 새로 여는 화면은 처음부터, 돌아온 화면은 보던 자리부터
  const y = back || asked === "tab" || asked == null ? spots.get(to) || 0 : 0;
  return { kind, y };
}

export const goBackTo = path => {
  const to = origin.get(path) || (path.startsWith("market/levels/") ? "market/levels" : "log");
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

export const go = (path, how = "link", replace = false) => { intent = how; replace ? location.replace("#/" + path) : location.hash = "#/" + path; };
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
      if (a.getAttribute("aria-current") === "page") { if (deep(here) && (origin.get(here) || to) === to) { e.preventDefault(); back(here); } else intent = "link"; return; }
      const last = resting[a.dataset.tab];
      if (last && last !== to) { e.preventDefault(); go(last, "tab"); } else intent = "tab";
      return;
    }
    if (a.classList.contains("back") && deep(here)) { e.preventDefault(); back(here); return; }
    intent = "link";
  });
}
function back(here) {
  const { to } = goBackTo(here);
  intent = "back";
  if (trail.at(-2) === to) history.back(); else location.hash = "#/" + to;
}
