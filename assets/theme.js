// 판단 일지·시세판 공용 화면 모양(Look). 기본은 그래파이트.
// 선택은 이 기기(localStorage "sa:theme")에만 저장하고, <html data-palette>로 적용한다. 색 값은 tokens.css에 있다.
// 화면이 깜빡이지 않게 <head>에서 동기로 읽는다. [data-theme-switch] 자리에 지금 모양 단추를 그리고, 누르면 고르는 목록이 열린다.
// 이전 팔레트 id(black·cobalt·espresso·storm)는 가장 가까운 새 모양으로 옮긴다.
(function () {
  var KEY = "sa:theme";
  var THEMES = [ // base · panel · accent (목록의 색 견본)
    { id: "graphite", label: "그래파이트", base: "#000000", panel: "#161618", accent: "#f5f5f7" },
    { id: "midnight", label: "미드나이트", base: "#0a0f1c", panel: "#121a2b", accent: "#9cc8ff" },
    { id: "stone", label: "스톤", base: "#141311", panel: "#1d1b18", accent: "#a9c7a1" },
    { id: "porcelain", label: "포슬린", base: "#f6f6f3", panel: "#ffffff", accent: "#17181a" },
    { id: "editorial", label: "에디토리얼", base: "#f5f2ec", panel: "#fbf9f5", accent: "#1a1a18" },
    { id: "obsidian", label: "옵시디언", base: "#101011", panel: "#1B1B1D", accent: "#DAC7A2" },
    { id: "silver", label: "실버", base: "#F1F4F8", panel: "#FFFFFF", accent: "#334A60" },
    { id: "folio", label: "스틸블루", base: "#0D1016", panel: "#16191F", accent: "#DCE7FF" },
  ];
  var LEGACY = { black: "graphite", cobalt: "midnight", espresso: "stone", storm: "graphite" };
  var byId = function (id) { return THEMES.filter(function (t) { return t.id === id; })[0]; };
  function read() {
    try {
      var v = localStorage.getItem(KEY);
      if (LEGACY[v]) { v = LEGACY[v]; localStorage.setItem(KEY, v); }
      return byId(v) ? v : "graphite";
    } catch (e) { return "graphite"; }
  }
  function apply(id) {
    document.documentElement.setAttribute("data-palette", id);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", byId(id).base);
  }
  function paint(el, t) {
    el.style.setProperty("--dot-base", t.base);
    el.style.setProperty("--dot-panel", t.panel);
    el.style.setProperty("--dot-accent", t.accent);
  }
  function set(id) {
    try { localStorage.setItem(KEY, id); } catch (e) { /* 저장소가 막힌 브라우저 */ }
    apply(id);
    document.querySelectorAll("[data-theme-switch]").forEach(function (el) {
      var t = byId(id), btn = el.querySelector(".theme-btn");
      if (btn) { paint(btn, t); btn.setAttribute("aria-label", "화면 모양: " + t.label); }
      el.querySelectorAll("[role=menuitemradio]").forEach(function (b) { b.setAttribute("aria-checked", String(b.dataset.palette === id)); });
    });
    window.dispatchEvent(new CustomEvent("sa-theme", { detail: id }));
  }
  // 새 모양이 모양 단추 자리에서 원으로 번진다. 지원하지 않거나 동작 줄이기면 바로 바뀐다.
  function ripple(from, change) {
    var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm || !document.startViewTransition || document.visibilityState !== "visible") { change(); return; }
    var root = document.documentElement, r = from.getBoundingClientRect();
    root.style.setProperty("--look-x", r.left + r.width / 2 + "px");
    root.style.setProperty("--look-y", r.top + r.height / 2 + "px");
    root.setAttribute("data-look-change", "");
    var done = function () { root.removeAttribute("data-look-change"); };
    try { var t = document.startViewTransition(change); if (t.ready) t.ready.catch(function () {}); t.finished.then(done, done); }
    catch (e) { done(); change(); }
  }
  function mount(el) {
    if (!el || el.dataset.mounted) return;
    el.dataset.mounted = "1";
    var cur = byId(read());
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "theme-dot theme-btn";
    btn.setAttribute("aria-haspopup", "menu");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", "화면 모양: " + cur.label);
    paint(btn, cur);
    var menu = document.createElement("div");
    menu.className = "theme-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "화면 모양");
    menu.hidden = true;
    THEMES.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitemradio");
      b.dataset.palette = t.id;
      b.setAttribute("aria-checked", String(t.id === cur.id));
      paint(b, t);
      b.innerHTML = '<span class="theme-dot" aria-hidden="true"></span><span class="theme-name"></span><span class="theme-bar" aria-hidden="true"><i></i><i></i><i></i></span>';
      b.querySelector(".theme-name").textContent = t.label;
      b.addEventListener("click", function () { ripple(btn, function () { set(t.id); close(); }); btn.focus(); });
      menu.appendChild(b);
    });
    // 가로 화면에서도 마지막 항목으로 이동할 때 문서가 아니라 목록 안에서만 스크롤한다.
    function focusItem(item) {
      item.focus({ preventScroll: true });
      var top = item.offsetTop, bottom = top + item.offsetHeight;
      if (top < menu.scrollTop) menu.scrollTop = top;
      else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
    }
    function open() { menu.hidden = false; btn.setAttribute("aria-expanded", "true"); focusItem(menu.querySelector("[aria-checked=true]") || menu.firstChild); }
    function close() { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    btn.addEventListener("click", function () { menu.hidden ? open() : close(); });
    document.addEventListener("click", function (e) { if (!menu.hidden && !el.contains(e.target)) close(); });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !menu.hidden) { close(); btn.focus(); }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !menu.hidden) {
        var items = [].slice.call(menu.children), i = items.indexOf(document.activeElement);
        focusItem(items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]);
        e.preventDefault();
      }
    });
    el.appendChild(btn);
    el.appendChild(menu);
  }
  var css = document.createElement("style");
  css.textContent =
    "html[data-look-change] :is(.top,.tabbar,.period-dock,.sheet){view-transition-name:none!important}" +
    "html[data-look-change]::view-transition-old(root){animation:none}" +
    "html[data-look-change]::view-transition-new(root){animation:look-spread .34s cubic-bezier(.32,.72,0,1)}" +
    "@keyframes look-spread{from{clip-path:circle(0 at var(--look-x) var(--look-y))}to{clip-path:circle(150vmax at var(--look-x) var(--look-y))}}" +
    "[data-theme-switch]{position:relative;display:inline-flex;align-items:center}" +
    ".theme-dot{display:inline-block;width:24px;height:24px;border-radius:50%;padding:0;flex:none;border:1px solid color-mix(in srgb,var(--dot-accent) 40%,transparent);" +
    "background:radial-gradient(circle at 50% 50%,var(--dot-accent) 0 30%,var(--dot-base) 33%)}" +
    ".theme-btn{width:44px;height:44px;cursor:pointer;border:0;background:radial-gradient(circle,var(--dot-accent) 0 4px,var(--dot-base) 4.6px 7.4px,var(--dot-accent) 8px 9px,transparent 9.6px);box-shadow:none}" +
    ".theme-btn:focus-visible{outline:2px solid var(--accent);outline-offset:1px}" +
    ".top:has(.theme-btn[aria-expanded=true]){position:relative;z-index:60}" +
    ".theme-menu{position:absolute;right:-6px;top:calc(100% + 10px);z-index:60;display:grid;gap:2px;width:min(244px,100vw - 128px);max-height:60dvh;overflow:auto;overscroll-behavior:contain;padding:6px;border-radius:16px;" +
    "background:var(--panel,#121212);" +
    "box-shadow:inset 0 0 0 1px var(--line,#262626),0 10px 28px -8px rgba(0,0,0,.32)}" +
    ".theme-menu[hidden]{display:none}" +
    "@media (prefers-reduced-motion:no-preference){.theme-menu{animation:menu-in .14s ease-out}}@keyframes menu-in{from{opacity:0;transform:translateY(-4px)}}" +
    ".theme-menu button{display:grid;grid-template-columns:24px minmax(0,1fr) 44px;min-height:44px;align-items:center;gap:10px;padding:9px 10px;border:0;border-radius:11px;background:none;" +
    "color:var(--ink,#f2f2f2);font:inherit;font-size:13.5px;font-weight:600;text-align:left;overflow-wrap:anywhere;cursor:pointer}" +
    ".theme-menu button:hover,.theme-menu button:focus-visible{background:var(--raised,#1c1c1c)}.theme-menu button:focus-visible{outline:2px solid var(--focus);outline-offset:-3px}" +
    ".theme-menu button[aria-checked=true]{background:var(--raised,#1c1c1c);box-shadow:inset 0 0 0 1px var(--dot-accent)}" +
    ".theme-bar{display:flex;height:10px;border-radius:5px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}" +
    ".theme-bar i{display:block}.theme-bar i:nth-child(1){flex:6;background:var(--dot-base)}.theme-bar i:nth-child(2){flex:3;background:var(--dot-panel)}.theme-bar i:nth-child(3){flex:1;background:var(--dot-accent)}";
  document.head.appendChild(css);
  apply(read());
  window.saTheme = { themes: THEMES, get: read, set: set, mount: mount };
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-theme-switch]").forEach(mount);
  });
})();
