// 종목 들여다보기: 오늘·자산에서 종목을 누르면 화면을 떠나지 않고 이미 있는 정보를 그 자리에서 편다.
// 기존 보유·주문·관심가·판단은 유지하고 달러 종목의 가격 환산만 별도로 설명한다.
import { state, accountKeys, accountView, accountLabel, levelItems, shownRuns, todayKST, accountName } from "./store.js";
import { esc, view, money, pct, pp, tone, dday, qtyText, krwShort, nf, icon, runRow } from "./ui.js";
import { levelBody, holdingsShown } from "./view-assets.js";
import { openSheet, closeSheet, refillSheet } from "./sheet.js";
import { go } from "./navigate.js";
import { dayText } from "./chart.js";
import { fxPriceLayers } from "./fx-layers.js";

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
const FX_FOCUS = { usd: "달러 기준", krw: "원화 기준" };

function fxChart(fx, focus) {
  const rows = [
    ["usd", "달러 가격", "달러 주당 가격 변화", fx.local, pct(fx.local, 2)],
    ["fx", "환율", "USD/KRW 변화", fx.currency, pct(fx.currency, 2)],
    ["cross", "교차효과", "달러 가격과 환율의 교차효과", fx.interaction, pp(fx.interaction, 2)],
    ["krw", "원화 환산", "원화 환산 주당 가격 변화", fx.translated, pct(fx.translated, 2)],
  ];
  const max = Math.max(...rows.map(row => Math.abs(row[3]))) || 1, zero = 72;
  const bins = rows.map(([, , , value], i) => {
    const h = 47 * (Math.abs(value) / max);
    return { x:40 + i * 80, h, tip:value < 0 ? zero + h : zero - h };
  });
  const bars = rows.map(([key, , , value], i) => {
    // One shared zero and linear scale. A hairline marks a sub-pixel endpoint,
    // not a minimum bar size. Keep the exact displayed value in the HTML legend.
    const { x, h, tip } = bins[i];
    return `<g class="pk-fx-bar tone-${tone(value)}" data-fx-bar="${key}">
      <rect x="${x-21}" y="${Math.min(tip,zero)}" width="42" height="${h}" rx="2"/>
      ${h < 1.2 ? `<path class="pk-fx-end" d="M${x-8},${tip}H${x+8}"/>` : ""}
    </g>`;
  }).join("");
  const [, , , activeValue, activeLabel] = rows[focus === "krw" ? 3 : 0];
  const longValue = rows.some(row => row[4].length > 9);
  return `<figure class="pk-fx-chart${longValue ? " is-dense" : ""}"${longValue ? " data-fx-long" : ""} aria-label="환율과 주당 가격 변화 비교">
    <div class="pk-fx-plot" aria-hidden="true">
      <svg viewBox="0 0 320 144" preserveAspectRatio="none" focusable="false">
        <path class="pk-fx-grid" d="M0 20H320M0 124H320"/>
        <path class="pk-fx-zero" d="M0 72H320"/>
        ${bars}
      </svg>
      <span class="pk-fx-axis fig">0</span>
    </div>
    <dl class="pk-fx-values">${rows.map(([key, label, spoken, value, formatted], i) =>
      `<div data-fx-part="${key}" data-fx-negative="${value < 0}" style="--fx-tip:${bins[i].tip + (value < 0 ? 4 : -4)}px"><dt><span aria-hidden="true">${label}</span><span class="sr">${spoken}</span></dt><dd><b class="fig tone-${tone(value)}">${formatted}</b></dd></div>`).join("")}</dl>
  </figure>
  <div class="pk-fx-controls">
    <div class="pk-fx-metric" aria-live="polite" aria-atomic="true">
      <span data-fx-base>${FX_FOCUS[focus]}</span>
      <b class="fig tone-${tone(activeValue)}" data-fx-value>${activeLabel}</b>
    </div>
    <div class="pk-fx-switch" role="group" aria-label="환율 영향 강조 기준">
      <button type="button" data-fx-mode="usd" aria-pressed="${focus === "usd"}">달러</button>
      <button type="button" data-fx-mode="krw" aria-pressed="${focus === "krw"}">원화</button>
    </div>
  </div>`;
}

// Keep the tips at ordinary text sizes; when they do not physically fit,
// move all four values into the existing in-flow legend without resizing text.
function observeFxLabels(chart) {
  if (!chart || chart.hasAttribute("data-fx-long")) return;
  const plot = chart.querySelector(".pk-fx-plot");
  const numbers = [...chart.querySelectorAll(".pk-fx-values dd")];
  const fit = () => {
    const height = plot.clientHeight;
    if (!height) return;
    chart.classList.toggle("is-dense", numbers.some(label => {
      const part = label.parentElement;
      const tip = parseFloat(part.style.getPropertyValue("--fx-tip"));
      const room = part.dataset.fxNegative === "true" ? height - tip : tip;
      return label.offsetHeight + 1 > room;
    }));
  };
  fit();
  if (typeof ResizeObserver !== "function") return;
  const observer = new ResizeObserver(fit);
  [plot, ...numbers].forEach(el => observer.observe(el));
  return observer;
}

function setFxFocus(button) {
  const details = button.closest("[data-peek-fx]"), focus = button.dataset.fxMode;
  if (!details || (focus !== "usd" && focus !== "krw") || details.dataset.fxFocus === focus) return;
  const value = details.querySelector(`[data-fx-part="${focus}"] b`), readout = details.querySelector("[data-fx-value]");
  if (!value || !readout) return;
  details.dataset.fxFocus = focus;
  details.querySelector("[data-fx-base]").textContent = FX_FOCUS[focus];
  readout.className = value.className;
  readout.textContent = value.textContent;
  for (const option of details.querySelectorAll("[data-fx-mode]"))
    option.setAttribute("aria-pressed", String(option === button));
}

function fxDisclosure(code, basis, kept) {
  if (!basis.priceKeys?.some(k => basis.views.some(v => v.key === k &&
      v.rows.some(x => x.h.symbol === code && x.h.currency === "USD" && x.h.qty > 0)))) return "";
  const fx = fxPriceLayers(state.model.worth, code, basis.pricePeriod);
  const focus = kept?.focus === "krw" ? "krw" : "usd";
  return `<details class="pk-fx" data-peek-fx data-fx-focus="${focus}"${kept?.open ? " open data-fx-restored" : ""}>
    <summary>환율 영향 <span>종목 가격 기준</span></summary>
    <div class="pk-fx-layers">
      ${fx ? `<p class="hint">${fx.from} → ${fx.to} · 공통 관측일</p>
      ${fx.from !== basis.pricePeriod.from || fx.to !== basis.pricePeriod.to ? `<p class="hint">선택 기간 ${basis.pricePeriod.from} → ${basis.pricePeriod.to} · 두 값이 확인되는 날짜만 비교</p>` : ""}
      ${fxChart(fx, focus)}
      <p class="pk-fx-rate hint">USD/KRW 기준 환율 <span class="fig">${nf(2).format(fx.a.fx)} → ${nf(2).format(fx.b.fx)}원/$</span></p>
      <p class="hint">달러 가격 배율에 환율 배율을 곱해 환산합니다(교차효과 ${pp(fx.interaction,2)}). 같은 관측일이라도 종가·환율의 시각은 달라 환산값은 참고용입니다. 분할 기준은 평가 이력에 따르며 배당 포함 총수익률, 보유 손익이나 계좌의 환율 노출이 아닙니다.</p>`
      : `<p class="hint">선택 기간에 두 값이 모두 확인된 공통 관측일이 2개 이상 필요합니다.</p>`}
    </div>
  </details>`;
}
function waiting(code, failed) {
  // 가볍게 연 자산 화면은 주문을 아직 읽지 않았다. 없는 것과 모르는 것을 구분한다.
  if (state.model.light) return `<p class="hint${failed ? " tone-warn" : ""}" role="status">${failed ? "대기 주문을 확인하지 못했습니다. 화면 위쪽의 다시 읽기를 눌러 주세요." : "대기 주문을 확인하는 중…"}</p>`;
  const today = todayKST();
  const rows = state.model.openOrders.filter(o => o.code === code && (!o.expires || o.expires >= today)).map(o =>
    row(`<span class="tone-${o.side === "sell" ? "down" : "up"}">${o.side === "sell" ? "매도" : "매수"}</span> ${o.qty != null ? qtyText(o.qty) : ""}`, esc(accountName(o.account)), money(o.limit, o.market === "US" ? "USD" : "KRW"), o.expires ? `${dday(o.expires, today)} 만료` : "지정가"));
  return rows.length ? `<ul class="pk-list">${rows.join("")}</ul>` : "";
}
const partial = () => !!(state.model?.light || state.model?.summaryOnly);
function runsPart(code, failed) {
  if (partial()) return `<p class="hint">${failed ? "판단 기록을 읽지 못했습니다." : "최근 판단을 읽는 중…"}</p>`;
  const rs = shownRuns().filter(r => r.symbol === code);
  return rs.length ? `<div class="rows">${rs.slice(0, 3).map(r => runRow(r, { dated: true })).join("")}</div>` : `<p class="hint">불러온 판단 ${shownRuns().length}건 중에는 이 종목이 없습니다.</p>`;
}
const part = (name, html, label = name) => html ? `<section class="pk" data-part="${name}"><h3>${esc(label)}</h3>${html}</section>` : "";

function content(code, dated, failed = false, keptFx = null) {
  const m = state.model, q = m.quotes[code], items = levelItems().filter(x => x.code === code);
  const cur = q?.currency || items[0]?.currency || "KRW", name = m.names[code] || items[0]?.name || code;
  const basis = dated ? holdingsShown() : nowShown(), own = held(code, basis), today = todayKST(), past = basis.on;
  const holding = own.length ? `<ul class="pk-list">${own.join("")}</ul>${dated ? fxDisclosure(code, basis, keptFx) : ""}` : "";
  const title = `<h2>${esc(name)}</h2><p><span>${esc(code)}</span>${past ? "<span>현재</span>" : ""}${q?.price != null ? `<b class="fig">${money(q.price, cur)}</b>${q.chg != null && !q.invalid ? `<span class="fig tone-${tone(q.chg)}">${pct(q.chg, 2)}</span>` : ""}<small>${q.barDate ? `${q.invalid ? "지연 종가" : "종가"} ${esc(dayText(q.barDate))}` : "가격일 미확인"}</small>` : `<small class="tone-warn">시세 미확인</small>`}</p>`;
  return { title, html: `<nav class="pk-go" aria-label="이 종목으로 이동"><a href="#/market" data-go="chart">차트에서 보기${icon("next")}</a><a href="#/log/search/${encodeURIComponent(code)}" data-go="log">기록에서 찾기${icon("next")}</a></nav>`
    + (past ? part("보유", holding || `<p class="hint">이 날짜에는 보유하지 않았습니다.</p>`, `${past} 보유`) : "")
    + part("체결 대기 주문", waiting(code, failed), past ? "현재 체결 대기 주문" : undefined)
    + part("관심가", items.map(it => levelBody(it, today)).join(""), past ? "현재 관심가" : undefined)
    + (past ? "" : part("보유", holding))
    + part("최근 판단", `<div data-runs>${runsPart(code, failed)}</div>`) };
}

export function bindPeek(complete) {
  const fxBound = new WeakSet(), fxLayouts = new WeakMap();
  const stopFxLayout = body => {
    fxLayouts.get(body)?.disconnect();
    fxLayouts.delete(body);
  };
  const fitFxLayout = body => {
    stopFxLayout(body);
    const observer = observeFxLabels(body.querySelector("[data-peek-fx][open] .pk-fx-chart"));
    if (observer) fxLayouts.set(body, observer);
  };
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
  const refill = ({ code, dated, body }, failed, selection) => {
    const fx = body.querySelector("[data-peek-fx]");
    const active = document.activeElement;
    const focused = fx?.contains(active) ? (active.dataset.fxMode || "summary") : null;
    refillSheet(content(code, dated, failed, fx ? { open: fx.open, focus: fx.dataset.fxFocus } : null), selection);
    fitFxLayout(body);
    if (focused) {
      const next = body.querySelector("[data-peek-fx]");
      const control = focused === "summary" ? null : next?.querySelector(`[data-fx-mode="${focused}"]`);
      (control || next?.querySelector("summary"))?.focus({ preventScroll: true });
    }
  };
  const open = (code, from, dir = 0) => {
    const dated = !!from.closest(".asset-workspace");
    const body = openSheet({ ...content(code, dated), from, steps: steps(from), dir }), mine = shown = { code, dated, body, from };
    if (!fxBound.has(body)) {
      fxBound.add(body);
      body.addEventListener("toggle", e => {
        if (!e.target.matches("[data-peek-fx]")) return;
        if (!e.target.open) e.target.removeAttribute("data-fx-restored");
        fitFxLayout(body);
      }, { capture: true });
      body.closest(".sheet").addEventListener("close", () => stopFxLayout(body), { once:true });
    }
    fitFxLayout(body);
    body.onclick = e => {
      const choice = e.target.closest("[data-fx-mode]");
      if (choice) { setFxFocus(choice); return; }
      const a = e.target.closest('a[href^="#/"]');
      if (!a) return;
      e.preventDefault(); e.stopPropagation();
      if (a.dataset.go === "chart") window.saShell.symbol = code;
      const modal = !document.querySelector(".sheet.is-side");
      closeSheet({ silent: true });
      go(a.getAttribute("href").slice(2), "link", modal, mine.from); // 시트가 쌓은 기록 칸을 새 화면으로 바꿔, 뒤로 가면 보던 화면이 나온다
    };
    // 다 읽으면 판단뿐 아니라 주문까지 시트 전체를 새로 채운다
    const again = failed => { if (shown === mine && body.isConnected && state.model) refill(mine, failed); };
    if (partial()) complete().then(() => again(partial()), () => again(true));
  };
  view.addEventListener("sa:assets-drawn", () => {
    if (!shown?.dated || !shown.body.isConnected) return;
    // 날짜·계좌 변경 시 사라진 종목의 이웃으로 이동하지 않는다.
    shown.from = [...view.querySelectorAll(".holds [data-peek]")].find(el => el.dataset.peek === shown.code);
    refill(shown, false, { from: shown.from, steps: steps(shown.from) });
  });
  view.addEventListener("click", e => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // 새 탭으로 열면 원래 주소로 간다
    const el = e.target.closest("[data-peek]");
    if (!el || !state.model) return;
    e.preventDefault();
    open(el.dataset.peek, el);
  });
}
