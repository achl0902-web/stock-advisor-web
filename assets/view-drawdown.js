// 시장 › 하락 비교: 지금 나스닥100 하락을 과거 큰 하락과 같은 거래일 수로 겹쳐 본다(#/market/drawdown).
import { state } from "./store.js";
import { view, esc, head, subtabs, MARKET_TABS } from "./ui.js";
import { drawdownModel, SPAN, LOW_WINDOW } from "./drawdown.js";

const pc = v => v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1)}%`;
const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
// 과거 사건 선은 의미 색(상승·하락) 대신 무늬로 구분한다
const DASH = ["", "6 3", "2 3", "8 3 2 3", "1 4"];

function chart(m) {
  const W = 420, H = 260, L = 40, R = 8, T = 10, B = 24;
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
  const sw = d => `<svg width="22" height="8" aria-hidden="true"><line x1="0" x2="22" y1="4" y2="4" ${d === null ? 'class="dd-cur"' : `class="dd-past ${d[1] ? "is-similar" : ""}" stroke-dasharray="${d[0]}"`}/></svg>`;
  return `<ul class="dd-legend"><li>${sw(null)}지금</li>${m.past.map((e, i) => `<li>${sw([DASH[i % DASH.length], m.similar.includes(e)])}${esc(e.label)}${m.similar.includes(e) ? " · 비슷" : ""}</li>`).join("")}</ul>`;
}

function table(m) {
  const n = m.cur.days;
  return `<table class="dd-table"><caption class="sr">같은 거래일 수에서의 고점 대비 등락</caption>
    <thead><tr><th scope="col">하락</th><th scope="col">${n}일째</th><th scope="col">${LOW_WINDOW}일 안 최저</th><th scope="col">${SPAN}일 뒤</th></tr></thead>
    <tbody><tr class="is-now"><th scope="row">지금 <small>${md(m.cur.peak)} 고점</small></th><td class="fig">${pc(m.cur.now)}</td><td class="fig">${pc(m.cur.lowWindow)}${n < LOW_WINDOW ? "<small>진행 중</small>" : ""}</td><td>—</td></tr>
    ${m.past.map(e => `<tr><th scope="row">${esc(e.label)} <small>${esc(e.peak)} 고점</small></th><td class="fig">${pc(e.atN)}</td><td class="fig">${pc(e.low)}</td><td class="fig tone-${e.end > 0 ? "up" : e.end < 0 ? "down" : "flat"}">${pc(e.end)}</td></tr>`).join("")}</tbody>
  </table>`;
}

export async function renderDrawdown() {
  const tabs = subtabs(MARKET_TABS, "drawdown");
  view.innerHTML = `${tabs}<p class="none">불러오는 중…</p>`;
  const bars = await state.repo.board("bars--_NDX.json", d => ({ t: d?.d?.t, c: d?.d?.c }));
  if (!view.querySelector('.seg [aria-current][href="#/market/drawdown"]')) return; // 불러오는 사이 다른 화면으로 넘어감
  const m = drawdownModel(bars);
  if (!m) { view.innerHTML = `${tabs}<p class="none">나스닥100 일봉을 읽지 못했습니다.</p>`; return; }
  const c = m.cur, sim = m.similar.map(e => e.label).join("·");
  view.innerHTML = `${tabs}
    <header class="worth"><span>나스닥100 · ${md(c.peak)} 고점 이후 ${c.days}거래일 · ${md(c.last)} 종가 기준</span>
      <b class="fig">${pc(c.now)}</b></header>
    <p class="lede">고점 뒤 최저 ${pc(c.low)}. 같은 ${c.days}일째 깊이는 ${esc(sim)} 때와 가장 비슷합니다.</p>
    <div class="dd">
      <section class="panel">${head("고점 대비 하락 경로", `<span class="hint">고점 = 0, 거래일 기준</span>`)}${chart(m)}${legend(m)}</section>
      <section class="panel">${head("같은 시점 비교")}${table(m)}
        ${m.endRange ? `<p class="hint">비슷한 깊이에서도 ${SPAN}일 뒤는 ${pc(m.endRange[0])}에서 ${pc(m.endRange[1])}까지 갈렸습니다. 깊이만으로 바닥을 정할 수 없습니다.</p>` : ""}
        <p class="hint">일봉 종가(시세판 수집)로 계산 · 과거 고점일: ${m.past.map(e => esc(e.peak)).join(", ")}</p></section>
    </div>`;
}
