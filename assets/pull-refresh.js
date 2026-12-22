// 맨 위에서 당겨 새로 불러오기, 그리고 실제 단계(요청 → 게시 대기 → 반영)를 보여 주는 머리글 아래 선.
// 진행률을 지어내지 않는다. 끝난 단계만 차고, 기다리는 단계는 지난 시간으로 알린다.
const REACH = 64;
export const elapsedText = ms => { const s = Math.floor(ms / 1000); return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`; };

export function stageLine(header) {
  const line = document.createElement("div");
  line.className = "stage-line";
  line.setAttribute("aria-hidden", "true");
  line.innerHTML = "<i></i><i></i><i></i>";
  header.append(line);
  let timer = 0, hide = 0, since = 0;
  const elapsed = () => header.querySelector("[data-elapsed]");
  const tick = () => { const el = elapsed(); if (el) el.textContent = ` · ${line.dataset.stage === "waiting" ? "게시 대기" : "요청"} ${elapsedText(Date.now() - since)}`; };
  return {
    pull(ratio) { clearTimeout(hide); line.dataset.stage = ratio ? "pull" : ""; line.style.setProperty("--pulled", ratio); },
    show(stage) { // requesting | waiting | done | ""
      clearTimeout(hide);
      const active = stage === "requesting" || stage === "waiting";
      if (active && !timer) { since = Date.now(); timer = setInterval(tick, 1000); }
      if (!active) { clearInterval(timer); timer = 0; }
      line.dataset.stage = stage;
      if (active) tick();
      if (stage === "done") hide = setTimeout(() => { line.dataset.stage = ""; }, 1400);
    },
  };
}

export function bindPull({ header, line, ready, start, say }) {
  let y0 = null, x0 = 0, pulled = 0;
  const set = px => { pulled = px; header.style.setProperty("--pull", `${px}px`); line.pull(Math.min(1, px / (REACH * .45))); };
  const move = e => {
    if (y0 == null) return;
    const d = e.touches[0].clientY - y0, dx = Math.abs(e.touches[0].clientX - x0);
    if (e.touches.length > 1 || !pulled && (d < 0 || dx > Math.max(6, d)) || scrollY > 0) { end(false); return; }
    if (d < 6) return;
    e.preventDefault();
    header.classList.add("is-pulling");
    set(Math.min(56, d * .45));
    say(d >= REACH ? "놓으면 새로 불러오기" : "당겨서 새로 불러오기");
  };
  const end = fire => {
    if (y0 == null) return;
    const go = fire && pulled >= REACH * .45, was = pulled;
    y0 = null; pulled = 0;
    removeEventListener("touchmove", move); // 당기는 동안에만 스크롤을 붙잡는다
    header.classList.remove("is-pulling");
    header.style.removeProperty("--pull");
    if (!was) return;
    line.pull(0);
    say(null);
    if (go) start();
  };
  addEventListener("touchstart", e => {
    if (e.touches.length !== 1 || scrollY > 0 || !ready() || e.target.closest?.(".line, .stage canvas, .period-dock, .tabbar, .theme-menu, dialog, input, select, textarea")) return;
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; pulled = 0;
    addEventListener("touchmove", move, { passive: false });
  }, { passive: true });
  addEventListener("touchend", () => end(true));
  addEventListener("touchcancel", () => end(false));
}
