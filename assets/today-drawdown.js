// 오늘 › QLD 전략 아래: 지금 나스닥100 하락을 과거 큰 하락과 같은 거래일 수로 겹쳐 본다.
// 일봉(board-data bars--_NDX.json)은 화면을 먼저 그린 뒤 따로 읽어 채운다.
import { state } from "./store.js";
import { esc, head } from "./ui.js";
import { drawdownModel, SPAN, LOW_WINDOW } from "./drawdown.js";

const pc = v => v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1)}%`;
const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
// 과거 사건 선은 의미 색(상승·하락) 대신 무늬로 구분한다
const DASH = ["", "6 3", "2 3", "8 3 2 3", "1 4"];

// 그리는 칸의 실제 폭으로 viewBox를 잡아 글자가 화면 크기와 상관없이 11px로 보이게 한다(모바일에서 작아지고 PC에서 커지지 않게).
function chart(m, width = 420) {
  const W = Math.round(Math.max(280, Math.min(width, 900))), H = Math.round(Math.max(200, Math.min(280, W * 0.55))), L = 40, R = 8, T = 10, B = 24;
  const all = [...m.past.flatMap(e => e.path), ...m.cur.path];
  const top = Math.max(0.2, Math.ceil(Math.max(...all) * 10) / 10), bot = Math.min(-0.2, Math.floor(Math.min(...all) * 10) / 10);
  const x = k => L + (k / SPAN) * (W - L - R), y = v => T + ((top - v) / (top - bot)) * (H - T - B);
  const line = p => p.map((v, k) => `${k ? "L" : "M"}${x(k).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const ticks = []; for (let v = Math.floor(top / 0.2) * 0.2; v >= bot - 1e-9; v -= 0.2) ticks.push(+v.toFixed(1));
  const n = m.cur.days;
  return `<svg class="dd-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="고점 뒤 ${SPAN}거래일 동안의 고점 대비 등락: 지금과 과거 ${m.past.length}번의 큰 하락">
    ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? "dd-zero" : "dd-grid"}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v === 0 ? "0" : pc(v).replace(".0", "")}</text>`).join("")}
    ${[0, 50, 100, 150, 200].map(k => `<text x="${x(k)}" y="${H - 8}" text-anchor="${k === 0 ? "start" : k === SPAN ? "end" : "middle"}">${k}${k === SPAN ? "일" : ""}</text>`).join("")}
    <line x1="${x(n)}" x2="${x(n)}" y1="${T}" y2="${H - B}" class="dd-now-line"/>
    ${m.past.map((e, i) => `<path d="${line(e.path)}" class="dd-past ${m.similar.includes(e) ? "is-similar" : ""}" stroke-dasharray="${DASH[i % DASH.length]}"/>`).join("")}
    <path d="${line(m.cur.path)}" class="dd-cur"/><circle cx="${x(n)}" cy="${y(m.cur.now)}" r="4.5" class="dd-dot"/>
  </svg>`;
}

function legend(m) {
  const sw = (d, similar) => `<svg width="22" height="8" aria-hidden="true"><line x1="0" x2="22" y1="4" y2="4" ${d === null ? 'class="dd-cur"' : `class="dd-past ${similar ? "is-similar" : ""}" stroke-dasharray="${d}"`}/></svg>`;
  return `<ul class="dd-legend"><li>${sw(null)}지금</li>${m.past.map((e, i) => `<li>${sw(DASH[i % DASH.length], m.similar.includes(e))}${esc(e.label)}${m.similar.includes(e) ? " · 비슷" : ""}</li>`).join("")}</ul>`;
}

function table(m) {
  const n = m.cur.days;
  return `<table class="dd-table"><caption class="sr">같은 거래일 수에서의 고점 대비 등락</caption>
    <thead><tr><th scope="col">하락</th><th scope="col">${n}일째</th><th scope="col">${LOW_WINDOW}일 안 최저</th><th scope="col">${SPAN}일 뒤</th></tr></thead>
    <tbody><tr class="is-now"><th scope="row">지금 <small>${md(m.cur.peak)} 고점</small></th><td class="fig">${pc(m.cur.now)}</td><td class="fig">${pc(m.cur.lowWindow)}${n < LOW_WINDOW ? "<small>진행 중</small>" : ""}</td><td>—</td></tr>
    ${m.past.map(e => `<tr><th scope="row">${esc(e.label)} <small>${esc(e.peak.slice(0, 7))} 고점</small></th><td class="fig">${pc(e.atN)}</td><td class="fig">${pc(e.low)}</td><td class="fig tone-${e.end > 0 ? "up" : e.end < 0 ? "down" : "flat"}">${pc(e.end)}</td></tr>`).join("")}</tbody>
  </table>`;
}

export function drawdownBody(m, width) {
  const c = m.cur;
  return `<div class="dd-now"><b class="fig">${pc(c.now)}</b><span>${md(c.peak)} 고점 이후 ${c.days}거래일 · 최저 ${pc(c.low)} · ${md(c.last)} 종가</span></div>
    <p class="dd-lede">같은 ${c.days}일째 깊이는 ${esc(m.similar.map(e => e.label).join("·"))} 때와 가장 비슷합니다.</p>
    <figure class="dd-figure"><div data-dd-chart>${chart(m, width)}</div>${legend(m)}</figure>
    ${table(m)}`;
}

// 오늘 화면에 들어갈 빈 칸(먼저 그린다)
export function drawdownSection() {
  if (window.saFamily) return "";
  return `<section class="panel today-dd" aria-label="나스닥100 고점 대비 하락 비교">${head("나스닥100 하락 비교", `<span class="hint">고점 = 0, 거래일 기준</span>`)}<div data-today-dd><p class="hint">일봉을 불러오는 중…</p></div></section>`;
}

export async function fillDrawdown(root) {
  const target = root?.querySelector("[data-today-dd]");
  if (!target) return;
  const bars = await state.repo.board("bars--_NDX.json", d => ({ t: d?.d?.t, c: d?.d?.c }));
  if (!target.isConnected) return; // 불러오는 사이 다른 화면으로 넘어감
  const m = drawdownModel(bars);
  if (!m) { target.innerHTML = `<p class="hint">나스닥100 일봉을 읽지 못했습니다.</p>`; return; }
  let drawn = target.clientWidth || 420;
  target.innerHTML = drawdownBody(m, drawn);
  // 화면 폭이 바뀌면(회전·창 크기) 차트만 다시 그린다
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (!target.isConnected) { ro.disconnect(); return; }
      const w = target.clientWidth;
      const slot = target.querySelector("[data-dd-chart]");
      if (slot && w && Math.abs(w - drawn) > 24) { drawn = w; slot.innerHTML = chart(m, w); }
    });
    ro.observe(target);
  }
}
