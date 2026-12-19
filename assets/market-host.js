// 시장(React 번들)을 판단 일지와 같은 문서에 한 번만 띄우고, 탭을 오갈 때는 보이기만 바꾼다.
// 그래서 보던 종목·차트 위치·펼친 차트가 그대로 남고, 문서를 새로 여는 흰 화면이 없다.
// 두 화면은 같은 클래스 이름을 다른 모양으로 쓰므로 스타일시트를 함께 켜지 않고 맞바꾼다.
import { state } from "./store.js";
const root = document.getElementById("root");
const journal = [document.querySelector("header.top"), document.getElementById("view")];
let started = false;

// 연결(저장소·토큰)이 바뀌면 이미 띄운 시장이 이전 연결의 시세를 들고 있지 않게 문서를 다시 연다
export const dropMarket = () => started && (location.reload(), true);
// Mode stylesheets switch asynchronously in WebKit. Scroll anchoring can change a
// restored market offset during that one reflow. Never chase subsequent prices or gestures.
let stopRestore;
export function restoreMarketSpot(y, returning) {
  stopRestore?.();
  scrollTo(0, y);
  if (!returning || !y || !root || !window.saShell || window.saShell.hidden) return;
  const html = document.documentElement;
  const gestures = ["pointerdown", "touchstart", "wheel", "keydown", "hashchange", "pagehide"];
  let frame = 0, left = 12, stable = 0, height = -1, width = -1;
  function finish() {
    if (stopRestore !== finish) return;
    stopRestore = null;
    delete html.dataset.restoringMarket;
    cancelAnimationFrame(frame);
    for (const type of gestures) window.removeEventListener(type, finish, true);
  }
  stopRestore = finish;
  html.dataset.restoringMarket = "";
  for (const type of gestures) window.addEventListener(type, finish, { capture: true, passive: true });
  function sample() {
    if (window.saShell.hidden || document.hidden || !left--) { finish(); return; }
    const h = html.scrollHeight, w = html.clientWidth; // #root uses display: contents in the market
    const ready = getComputedStyle(root).getPropertyValue("--fnv-accent").trim(); // market.css
    stable = ready && w === width && h === height ? stable + 1 : 0;
    height = h; width = w;
    if (stable >= 2) {
      if (Math.abs(scrollY-y) > 1) scrollTo(0, y);
      finish();
    } else frame = requestAnimationFrame(sample);
  }
  frame = requestAnimationFrame(sample);
}
export function showMarket(on) {
  const shell = window.saShell;
  if (!shell || shell.hidden === !on) return; // 가족 보기는 시장을 별도 문서로 열어 여기서 바꿀 것이 없다
  shell.hidden = !on;
  document.querySelectorAll("link[data-mode]").forEach(l => { l.media = (l.dataset.mode === "market") === on ? "all" : "not all"; });
  document.documentElement.classList.toggle("in-market", on);
  root.hidden = !on;
  journal.forEach(el => { if (el) el.hidden = on; });
  if (!on) return;
  if (started) { dispatchEvent(new CustomEvent("sa:market-shown")); return; }
  started = true;
  const s = document.createElement("script");
  s.src = "assets/sise.js";
  s.onerror = () => { started = false; root.textContent = "시장 화면을 불러오지 못했습니다. 다시 눌러 주세요."; };
  document.body.append(s);
}

if (root && !window.saFamily) {
  window.saShell = {
    hidden: true, symbol: null,
    seed: () => state.repo?.boardSeed ? { board: state.repo.boardSeed, alerts: state.model?.alerts || null } : null,
  };
  // 첫 화면을 그린 뒤 번들 파일만 미리 받아 둔다. 실행과 시세 요청은 탭을 눌렀을 때 시작한다.
  addEventListener("load", () => setTimeout(() => {
    const l = document.createElement("link"); l.rel = "preload"; l.as = "script"; l.href = "assets/sise.js"; document.head.append(l);
  }, 800));
  // 숨어 있는 차트가 검색 단축키(⌘K)를 가로채지 않게 한다.
  addEventListener("keydown", e => { if (window.saShell.hidden && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") e.stopPropagation(); }, true);
}
