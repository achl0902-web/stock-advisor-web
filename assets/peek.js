// 종목 들여다보기: 오늘·자산에서 종목을 누르면 화면을 떠나지 않고 이미 있는 정보를 그 자리에서 편다.
// 새 계산은 없다. 보유 줄·관심가 사다리·미체결 주문·판단 줄은 원래 화면의 조각을 그대로 쓴다.
import { state, accountKeys, accountView, accountLabel, levelItems, shownRuns, todayKST } from "./store.js";
import { esc, view, money, pct, tone, dday, qtyText, krwShort, nf, icon, runRow } from "./ui.js";
import { levelBody } from "./view-assets.js";
import { openSheet, closeSheet } from "./sheet.js";
import { go } from "./navigate.js";
import { dayText } from "./chart.js";

const row = (left, sub, right, rsub) => `<li><span><b>${left}</b><small>${sub}</small></span><span class="pk-r"><b class="fig">${right}</b><small>${rsub}</small></span></li>`;

function held(code) {
  return accountKeys(state.model.accounts).flatMap(k => {
    const v = accountView(k), r = v.rows.find(x => x.h.symbol === code);
    if (!r) return [];
    const { h, value, pl, weight } = r;
    return row(esc(accountLabel(k)), `${qtyText(h.qty, h.market === "CRYPTO" ? h.symbol : "주")}${h.avg_price ? ` · 평단 ${money(h.avg_price, h.currency)}` : ""}`,
      Number.isFinite(value) ? krwShort(value) : "시세 없음", [pl != null ? `<span class="fig tone-${tone(pl)}">${pct(pl)}</span>` : "", !v.compositionUnavailable && weight != null ? `계좌의 ${nf(1).format(weight)}%` : ""].filter(Boolean).join(" · "));
  });
}
function waiting(code) {
  const today = todayKST();
  return state.model.openOrders.filter(o => o.code === code && (!o.expires || o.expires >= today)).map(o =>
    row(`<span class="tone-${o.side === "sell" ? "down" : "up"}">${o.side === "sell" ? "매도" : "매수"}</span> ${o.qty != null ? qtyText(o.qty) : ""}`, esc(o.account || ""), money(o.limit, o.market === "US" ? "USD" : "KRW"), o.expires ? `${dday(o.expires, today)} 만료` : "지정가"));
}
function runsPart(code) {
  if (state.model.light || state.model.summaryOnly) return `<p class="hint">최근 판단을 읽는 중…</p>`;
  const rs = shownRuns().filter(r => r.symbol === code);
  return rs.length ? `<div class="rows">${rs.slice(0, 3).map(r => runRow(r, { dated: true })).join("")}</div>` : `<p class="hint">불러온 판단 ${shownRuns().length}건 중에는 이 종목이 없습니다.</p>`;
}
const part = (name, html, more = "") => html ? `<section class="pk" data-part="${name}"><h3>${name}${more}</h3>${html}</section>` : "";

function content(code) {
  const m = state.model, q = m.quotes[code], items = levelItems().filter(x => x.code === code);
  const cur = q?.currency || items[0]?.currency || "KRW", name = m.names[code] || items[0]?.name || code;
  const own = held(code), orders = waiting(code), today = todayKST();
  const title = `<h2>${esc(name)}</h2><p><span>${esc(code)}</span>${q?.price != null ? `<b class="fig">${money(q.price, cur)}</b>${q.chg != null && !q.invalid ? `<span class="fig tone-${tone(q.chg)}">${pct(q.chg, 2)}</span>` : ""}<small>${q.barDate ? `${q.invalid ? "지연 종가" : "종가"} ${esc(dayText(q.barDate))}` : "가격일 미확인"}</small>` : `<small class="tone-warn">시세 미확인</small>`}</p>`;
  return { title, html: `<nav class="pk-go" aria-label="이 종목으로 이동"><a href="#/market" data-go="chart">차트에서 보기${icon("next")}</a><a href="#/log/search/${encodeURIComponent(code)}" data-go="log">기록에서 찾기${icon("next")}</a></nav>`
    + part("체결 대기 주문", orders.length ? `<ul class="pk-list">${orders.join("")}</ul>` : "")
    + part("관심가", items.map(it => levelBody(it, today)).join(""))
    + part("보유", own.length ? `<ul class="pk-list">${own.join("")}</ul>` : "")
    + part("최근 판단", `<div data-runs>${runsPart(code)}</div>`) };
}

export function bindPeek(complete) {
  const open = (code, from) => {
    const body = openSheet({ ...content(code), from });
    body.onclick = e => {
      const a = e.target.closest('a[href^="#/"]');
      if (!a) return;
      e.preventDefault(); e.stopPropagation();
      if (a.dataset.go === "chart") window.saShell.symbol = code;
      const modal = !document.querySelector(".sheet.is-side");
      closeSheet({ silent: true });
      go(a.getAttribute("href").slice(2), "link", modal); // 시트가 쌓은 기록 칸을 새 화면으로 바꿔, 뒤로 가면 보던 화면이 나온다
    };
    if (state.model.light || state.model.summaryOnly) complete().then(() => {
      const t = body.isConnected && body.querySelector("[data-runs]");
      if (t) t.innerHTML = runsPart(code);
    }, () => { const t = body.querySelector("[data-runs]"); if (t) t.innerHTML = `<p class="hint">판단 기록을 읽지 못했습니다.</p>`; });
  };
  view.addEventListener("click", e => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // 새 탭으로 열면 원래 주소로 간다
    const el = e.target.closest("[data-peek]");
    if (!el || !state.model) return;
    e.preventDefault();
    open(el.dataset.peek, el);
  });
}
