// 시장(React 번들)을 판단 일지와 같은 문서에 한 번만 띄우고, 탭을 오갈 때는 보이기만 바꾼다.
// 그래서 보던 종목·차트 위치·펼친 차트가 그대로 남고, 문서를 새로 여는 흰 화면이 없다.
// 두 화면은 같은 클래스 이름을 다른 모양으로 쓰므로 스타일시트를 함께 켜지 않고 맞바꾼다.
import { state } from "./store.js";
const root = document.getElementById("root");
const journal = [document.querySelector("header.top"), document.getElementById("view")];
let started = false;

// 연결(저장소·토큰)이 바뀌면 이미 띄운 시장이 이전 연결의 시세를 들고 있지 않게 문서를 다시 연다
export const dropMarket = () => started && (location.reload(), true);
// Some WebKit versions activate the other mode's CSS after the first layout.
// Hold the saved offset only through that switch, never across a new user gesture.
let cancelRestore;
export function restoreMarketSpot(y, returning) {
  cancelRestore?.();
  if (!returning || !y || !root || window.saShell?.hidden) { scrollTo(0, y); return; }

  const html = document.documentElement;
  const interrupt = ["pointerdown", "touchstart", "wheel", "keydown", "hashchange", "pagehide"];
  const until = performance.now() + 300;
  let frame, stable = 0, prevSize;
  function finish() {
    if (cancelRestore !== finish) return;
    cancelRestore = null;
    delete html.dataset.restoringMarket;
    cancelAnimationFrame(frame);
    for (const event of interrupt) window.removeEventListener(event, finish, true);
  }

  cancelRestore = finish;
  html.dataset.restoringMarket = "";
  for (const event of interrupt) window.addEventListener(event, finish, { capture:true, passive:true });
  scrollTo(0, y);
  function sample(now) {
    if (window.saShell?.hidden || document.hidden || now >= until) { finish(); return; }
    const ready = getComputedStyle(root).getPropertyValue("--fnv-accent").trim(); // market.css
    const size = `${html.clientWidth}/${html.scrollHeight}`;
    stable = ready && size === prevSize ? stable + 1 : 0;
    prevSize = size;
    if (stable < 2) { frame = requestAnimationFrame(sample); return; }
    if (Math.abs(scrollY - y) > 1) scrollTo(0, y);
    finish();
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
