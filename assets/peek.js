// 종목 들여다보기: 오늘·자산에서 종목을 누르면 화면을 떠나지 않고 이미 있는 정보를 그 자리에서 편다.
// 새 계산은 없다. 보유 줄·관심가 사다리·미체결 주문·판단 줄은 원래 화면의 조각을 그대로 쓴다.
import { state, accountKeys, accountView, accountLabel, levelItems, shownRuns, todayKST } from "./store.js";
import { esc, view, money, pct, tone, dday, qtyText, krwShort, nf, icon, runRow } from "./ui.js";
import { levelBody, holdingsShown } from "./view-assets.js";
import { openSheet, closeSheet, refillSheet } from "./sheet.js";
import { go } from "./navigate.js";
import { dayText } from "./chart.js";

const row = (left, sub, right, rsub) => `<li><span><b>${left}</b><small>${sub}</small></span><span class="pk-r"><b class="fig">${right}</b><small>${rsub}</small></span></li>`;

// 자산에서 열면 그 화면이 보여 주는 날짜의 보유를, 다른 곳에서는 지금 보유를 쓴다.
const nowShown = () => ({ on: null, views: accountKeys(state.model.accounts).map(accountView), show: krwShort });
function held(code, { views, show }) {
  return views.flatMap(v => {
    const r = v.rows.find(x => x.h.symbol === code);
    if (!r) return [];
    const { h, value, pl, weight } = r;
    return row(esc(v.a?.label || accountLabel(v.key)), `${qtyText(h.qty, h.market === "CRYPTO" ? h.symbol : "주")}${h.avg_price ? ` · 평단 ${money(h.avg_price, h.currency)}` : ""}`,
      Number.isFinite(value) ? show(value, v.fx) : "시세 없음", [pl != null ? `<span class="fig tone-${tone(pl)}">${pct(pl)}</span>` : "", !v.compositionUnavailable && weight != null ? `계좌의 ${nf(1).format(weight)}%` : ""].filter(Boolean).join(" · "));
  });
}
function waiting(code, failed) {
  // 가볍게 연 자산 화면은 주문을 아직 읽지 않았다. 없는 것과 모르는 것을 구분한다.
  if (state.model.light) return `<p class="hint${failed ? " tone-warn" : ""}" role="status">${failed ? "대기 주문을 확인하지 못했습니다. 화면 위쪽의 다시 읽기를 눌러 주세요." : "대기 주문을 확인하는 중…"}</p>`;
  const today = todayKST();
  const rows = state.model.openOrders.filter(o => o.code === code && (!o.expires || o.expires >= today)).map(o =>
    row(`<span class="tone-${o.side === "sell" ? "down" : "up"}">${o.side === "sell" ? "매도" : "매수"}</span> ${o.qty != null ? qtyText(o.qty) : ""}`, esc(o.account || ""), money(o.limit, o.market === "US" ? "USD" : "KRW"), o.expires ? `${dday(o.expires, today)} 만료` : "지정가"));
  return rows.length ? `<ul class="pk-list">${rows.join("")}</ul>` : "";
}
const partial = () => !!(state.model?.light || state.model?.summaryOnly);
function runsPart(code, failed) {
  if (partial()) return `<p class="hint">${failed ? "판단 기록을 읽지 못했습니다." : "최근 판단을 읽는 중…"}</p>`;
  const rs = shownRuns().filter(r => r.symbol === code);
  return rs.length ? `<div class="rows">${rs.slice(0, 3).map(r => runRow(r, { dated: true })).join("")}</div>` : `<p class="hint">불러온 판단 ${shownRuns().length}건 중에는 이 종목이 없습니다.</p>`;
}
const part = (name, html, label = name) => html ? `<section class="pk" data-part="${name}"><h3>${esc(label)}</h3>${html}</section>` : "";

function content(code, dated, failed = false) {
  const m = state.model, q = m.quotes[code], items = levelItems().filter(x => x.code === code);
  const cur = q?.currency || items[0]?.currency || "KRW", name = m.names[code] || items[0]?.name || code;
  const basis = dated ? holdingsShown() : nowShown(), own = held(code, basis), today = todayKST(), past = basis.on;
  const title = `<h2>${esc(name)}</h2><p><span>${esc(code)}</span>${past ? "<span>현재</span>" : ""}${q?.price != null ? `<b class="fig">${money(q.price, cur)}</b>${q.chg != null && !q.invalid ? `<span class="fig tone-${tone(q.chg)}">${pct(q.chg, 2)}</span>` : ""}<small>${q.barDate ? `${q.invalid ? "지연 시세" : state.model.dailyOnly ? "가격일" : q.inProgress ? "장중" : "종가"} ${esc(dayText(q.barDate))}` : "가격일 미확인"}</small>` : `<small class="tone-warn">시세 미확인</small>`}</p>`;
  return { title, html: `<nav class="pk-go" aria-label="이 종목으로 이동"><a href="#/market" data-go="chart">차트에서 보기${icon("next")}</a><a href="#/log/search/${encodeURIComponent(code)}" data-go="log">기록에서 찾기${icon("next")}</a></nav>`
    + (past ? part("보유", own.length ? `<ul class="pk-list">${own.join("")}</ul>` : `<p class="hint">이 날짜에는 보유하지 않았습니다.</p>`, `${past} 보유`) : "")
    + part("체결 대기 주문", waiting(code, failed), past ? "현재 체결 대기 주문" : undefined)
    + part("관심가", items.map(it => levelBody(it, today)).join(""), past ? "현재 관심가" : undefined)
    + (past ? "" : part("보유", own.length ? `<ul class="pk-list">${own.join("")}</ul>` : ""))
    + part("최근 판단", `<div data-runs>${runsPart(code, failed)}</div>`) };
}

export function bindPeek(complete) {
  let shown = null; // 지금 열린 시트 {code, dated, body}
  // 표에 실제로 보이는 종목만, 현재 묶음 안에서. 현금·다른 계좌·다른 종류의 조건은 섞지 않는다.
  const steps = from => {
    const list = from?.closest("ul");
    if (!list?.isConnected) return;
    const peers = new Map();
    for (const el of list.querySelectorAll("[data-peek]")) {
      if (el.getClientRects().length && !peers.has(el.dataset.peek)) peers.set(el.dataset.peek, el);
    }
    const items = [...peers.values()], index = [...peers.keys()].indexOf(from.dataset.peek);
    if (index < 0 || items.length < 2) return;
    return { index, count: items.length, move: dir => {
      const next = items[index + dir];
      if (next?.isConnected && state.model) open(next.dataset.peek, next, dir);
    } };
  };
  const open = (code, from, dir = 0) => {
    const dated = !!from.closest(".asset-workspace");
    const body = openSheet({ ...content(code, dated), from, steps: steps(from), dir }), mine = shown = { code, dated, body, from };
    body.onclick = e => {
      const a = e.target.closest('a[href^="#/"]');
      if (!a) return;
      e.preventDefault(); e.stopPropagation();
      if (a.dataset.go === "chart") window.saShell.symbol = code;
      const modal = !document.querySelector(".sheet.is-side");
      closeSheet({ silent: true });
      go(a.getAttribute("href").slice(2), "link", modal, mine.from); // 시트가 쌓은 기록 칸을 새 화면으로 바꿔, 뒤로 가면 보던 화면이 나온다
    };
    // 다 읽으면 판단뿐 아니라 주문까지 시트 전체를 새로 채운다
    const again = failed => { if (shown === mine && body.isConnected && state.model) refillSheet(content(code, dated, failed)); };
    if (partial()) complete().then(() => again(partial()), () => again(true));
  };
  view.addEventListener("sa:assets-drawn", () => {
    if (!shown?.dated || !shown.body.isConnected) return;
    // 날짜·계좌 변경 시 사라진 종목의 이웃으로 이동하지 않는다.
    shown.from = [...view.querySelectorAll(".holds [data-peek]")].find(el => el.dataset.peek === shown.code);
    refillSheet(content(shown.code, true), { from: shown.from, steps: steps(shown.from) });
  });
  view.addEventListener("click", e => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // 새 탭으로 열면 원래 주소로 간다
    const el = e.target.closest("[data-peek]");
    if (!el || !state.model) return;
    e.preventDefault();
    open(el.dataset.peek, el);
  });
}
