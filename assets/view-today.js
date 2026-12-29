// 오늘: 가격 확인 전에 '지금 확인할 일'을 먼저 보여 주는 일일 점검판.
import { state, accountGroup, levelItems, levelLabel, nearest, upcoming, quoteStatus, todayKST, accountName, alignedViews, noBoardText, accountKeys, accountView, bigMoves, stoppedWatches } from "./store.js";
import { mergedView } from "./portfolio-merge.js";
import { dailyPnl, dailyPnlLabel, md } from "./today-pnl.js";
import { esc, view, head, money, krwShort, pct, tone, dday, distText, icon, nf } from "./ui.js";
import { drawdownSection, fillDrawdown } from "./today-drawdown.js";
import { readCalendar, calendarNotice } from "./publication.js";
import { eventClockDetails, eventKstClock } from "./event-clock.js";

const marketLevels = "#/market/levels";
const dayOnly = d => d ? d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "알 수 없음";
const signedWon = v => (v > 0 ? "+" : v < 0 ? "−" : "") + money(Math.abs(v), "KRW");

// 자산 요약(시안 형식): 총평가액 · 당일 손익 · 평가액 상위 보유 종목 · 현금 · 자산 전체 보기.
// 숫자는 전부 기존 데이터 연결에서 오며 시안 예시는 하드코딩하지 않는다.
function wealthSummary() {
  const keys = accountGroup(state.model.accounts, false);
  const views = alignedViews(keys);
  const mv = views.length ? mergedView(views) : null;
  const total = mv?.total ?? null;
  const names = state.model.names || {};
  const rows = (mv?.rows || []).filter(r => r.value != null).sort((a, b) => b.value - a.value).slice(0, 3);
  const daily = total == null ? null : dailyPnl(state.model, keys, views);
  const detail = [...rows.map(r => `${esc(names[r.h.symbol] || r.h.symbol)} ${krwShort(r.value)}`), mv?.cash != null ? `현금 ${krwShort(mv.cash)}` : ""].filter(Boolean).join(" · ");
  return `<section class="panel today-wealth" aria-label="자산 요약">
    ${head("자산 요약")}
    <div class="today-wealth-total"><b class="today-total fig">${total == null ? "평가액 미확인" : krwShort(total)}</b>${daily ? `<span class="today-daily tone-${tone(daily.pnl)}" title="${esc(daily.from)} → ${esc(daily.date)} · 한국 평가일 기준 · 순입출금 제외">${esc(dailyPnlLabel(daily))} ${signedWon(daily.pnl)} ${pct(daily.rate, 2)}</span>` : `<span class="today-daily hint">${mv?.fallbackWorthDate ? `${esc(mv.fallbackWorthDate.slice(5).replace("-", "/"))} 이력 기준 · ` : ""}당일 손익 미확인</span>`}</div>
    ${detail ? `<p class="today-wealth-rows">${detail}</p>` : ""}
    <a class="more" href="#/assets">자산 전체 보기${icon("next")}</a>
  </section>`;
}

// 받침에 맞는 이/가. "알림이", "감시가"
const josa = word => (word.charCodeAt(word.length - 1) - 0xac00) % 28 ? "이" : "가";

function actionPanel() {
  const m = state.model, today = todayKST();
  const items = levelItems();
  const alerts = nearest(items, m.quotes, Infinity);
  const reached = alerts.filter(x => x.reached);
  const unknown = items.flatMap(item => {
    const q = m.quotes[item.code];
    return !q?.price || q.invalid ? item.prices.filter(level => !level.fired).map(level => ({item,level})) : [];
  });
  const condition = ({item, level}) => {
    const op = level.op === "<=" ? "이하" : level.op === ">=" ? "이상" : "";
    const message = levelLabel(level.msg);
    return esc([message, op && `${money(level.price, item.currency)} ${op}`].filter(Boolean).join(" · "));
  };
  const unknownRows = list => `<ul class="today-list">${list.map(x => `<li><a data-peek="${esc(x.item.code)}" href="${marketLevels}/${encodeURIComponent(x.item.code)}"><span><b>${esc(x.item.name)}</b><small>${condition(x)}</small></span><span class="today-result tone-warn">시세 미확인${icon("next")}</span></a></li>`).join("")}</ul>`;
  const quoteBasis = q => {
    if (q.barDate) return `${q.barDate} 가격 관측일`;
    const source = q.source === "alert" ? "알림 수집" : q.source ? "시세 수집" : "판단 시세 수집";
    return q.at instanceof Date && Number.isFinite(q.at.getTime())
      ? `${source} ${dayOnly(q.at)} · 가격일 미확인`
      : "가격일 미확인";
  };
  const reachedRows = `<ul class="today-list">${reached.map(x => `<li>
    <a data-peek="${esc(x.item.code)}" href="${marketLevels}/${encodeURIComponent(x.item.code)}">
      <span><b>${esc(x.item.name)}</b><small>${condition(x)}</small>
        <small>${esc(quoteBasis(x.quote))}</small></span>
      <span class="today-result today-quote"><b class="fig">${money(x.quote.price, x.quote.currency || x.item.currency)}</b>
        <small class="tone-warn">조건 도달 · 확인${icon("next")}</small></span>
    </a></li>`).join("")}</ul>`;
  // 지금 시세에서 주문가까지. 주문가에 닿아도 체결됐다고 말하지 않고, 늦은 시세로는 거리를 재지 않는다.
  const orderGap = o => {
    const q = m.quotes[o.code];
    if (!(o.limit > 0)) return "";
    if (!(q?.price > 0) || q.invalid) return `<small class="order-gap">${q?.barDate ? `시세 지연 · ${esc(q.barDate)} 가격이라 거리를 재지 않음` : "시세 미확인 · 거리를 재지 않음"}</small>`;
    const sell = o.side === "sell", met = sell ? q.price >= o.limit : q.price <= o.limit;
    const gap = (o.limit / q.price - 1) * 100, near = met ? 1 : 1 - Math.min(20, Math.abs(gap)) / 20;
    return `<span class="near-rail" aria-hidden="true" data-near="${esc(`order:${o.account}:${o.code}:${o.side}:${o.limit}`)}" style="--near:${near.toFixed(4)}"><i></i></span>
      <small class="order-gap"><span>최근 시세 <b class="fig">${money(q.price, q.currency || (o.market === "US" ? "USD" : "KRW"))}</b></span><span>${met ? `주문가 ${sell ? "이상" : "이하"} · 체결 미확인` : `주문가까지 ${pct(gap, 1)}`}</span></small>`;
  };
  const orders = m.openOrders.filter(o => !o.expires || o.expires >= today)
    .sort((a, b) => (a.expires || "9999-12-31").localeCompare(b.expires || "9999-12-31"));
  const moves = bigMoves(m, accountKeys(m.accounts).map(accountView), today), stopped = stoppedWatches(m);
  const nameOf = x => m.names[x.code] || x.code;
  const moved = moves.length > 1 ? `${nameOf(moves[0])} 외 ${moves.length - 1}종목이 크게 움직였어요` : moves.length ? `${nameOf(moves[0])} ${nf(1).format(Math.abs(moves[0].chg))}% ${moves[0].chg > 0 ? "올랐어요" : "내렸어요"}` : "";
  const moveRows = `<ul class="today-list">${moves.map(x => `<li><a data-peek="${esc(x.code)}" href="${marketLevels}/${encodeURIComponent(x.code)}">
      <span><b>${esc(nameOf(x))}</b><small>${esc(md(x.date))} 가격 ${money(x.price, x.currency)}${x.usual ? ` · 평소 하루 ${nf(1).format(x.usual)}%` : ""}</small></span>
      <span class="today-result today-quote"><b class="fig tone-${tone(x.chg)}">${pct(x.chg)}</b><small>내 손익 ${x.effect > 0 ? "+" : "−"}${krwShort(Math.abs(x.effect))}</small></span>
    </a></li>`).join("")}</ul>${moves.some(x => x.currency === "USD") ? `<p class="hint">달러 종목의 손익은 가격 변화만 잰 값이고 환율 변화는 뺐습니다.</p>` : ""}`;
  return `<section class="panel today-actions">
    <div class="today-action-intro">
      <h2 class="today-sentence">${reached.length ? `관심가에 도달한 조건이 ${reached.length}건 있어요` : unknown.length ? `시세를 확인하지 못한 조건이 ${unknown.length}건 있어요` : orders.length ? `체결을 기다리는 주문이 ${orders.length}건 있어요` : moved ? esc(moved) : stopped.length ? "확인된 새 할 일은 없어요" : "오늘은 새로 할 일이 없어요"}</h2>
      ${stopped.length ? `<p class="today-stopped tone-warn" role="status">${icon("warn")}<span>${stopped.map(x => `${x.name}${josa(x.name)} ${md(x.at.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }))}`).join(", ")} 뒤로 멈춰 있어, 그 뒤 일은 알림이 오지 않았을 수 있어요.</span></p>` : ""}
    </div>
    ${reached.length || orders.length || unknown.length || moves.length ? `<div class="today-action-details">
    ${reached.length ? `<h3>조건 도달</h3>${reachedRows}` : ""}
    ${orders.length ? `<h3>체결 대기 주문</h3><ul class="today-list">${orders.map(o => `<li><a class="today-order-action" href="#/log/search/${encodeURIComponent(o.code)}" aria-label="${esc(o.name || m.names[o.code] || o.code)} 관련 판단 기록 찾기">
      <span><b>${esc(o.name || m.names[o.code] || o.code)}</b><small><span class="tone-${o.side === "sell" ? "down" : "up"}">${o.side === "sell" ? "매도" : "매수"}</span> · ${esc(accountName(o.account))} · 관련 판단 보기</small></span>
      <span class="today-result"><b class="fig">${money(o.limit, o.market === "US" ? "USD" : "KRW")}${icon("next")}</b>${o.expires ? `<small>${dday(o.expires, today)} 만료</small>` : ""}</span>${orderGap(o)}
    </a></li>`).join("")}</ul>` : ""}
    ${moves.length ? `<h3>크게 움직인 보유 종목</h3><div>${moveRows}</div>` : ""}
    ${unknown.length ? `<h3>시세 미확인 · ${unknown.length}건</h3>${unknownRows(unknown)}` : ""}
    </div>` : ""}
  </section>`;
}

function referencePanel() {
  const m = state.model, today = todayKST();
  const items = levelItems();
  const approaching = nearest(items, m.quotes, Infinity).filter(x => !x.reached);
  // 레일 전체가 가격의 20%. 오른쪽 끝이 관심가이고 점이 현재가다. 숫자는 옆에 그대로 있다.
  const rail = x => `<span class="near-rail" aria-hidden="true" data-near="${esc(`${x.item.code}:${x.level.op}:${x.level.price}`)}" style="--near:${(1 - Math.min(20, Math.abs(x.dist)) / 20).toFixed(4)}"><i></i></span>`;
  const alertRows = list => `<ul class="today-list">${list.map(x => `<li><a data-peek="${esc(x.item.code)}" href="${marketLevels}/${encodeURIComponent(x.item.code)}"><span><b>${esc(x.item.name)}</b></span><span class="today-result">${distText(x.dist)}${icon("next")}</span>${rail(x)}</a></li>`).join("")}</ul>`;
  const dates = upcoming(items, 2);
  if (!approaching.length && !dates.length) return "";
  return `<section class="panel today-actions today-ref">
    ${approaching.length ? `<h3 class="today-reference">미도달 관심가 · 참고 ${approaching.length}건</h3>${alertRows(approaching.slice(0,3))}<p class="hint near-key">점이 오른쪽 끝에 가까울수록 관심가에 가깝습니다(끝까지 20%).</p>${approaching.length>3 ? `<a class="more" href="${marketLevels}">전체 관심가 보기${icon("next")}</a>` : ""}` : ""}
    ${dates.length ? `<h3>관심 일정</h3><ul class="today-list">${dates.map(d => `<li class="today-order"><span><b>${esc(d.item.name)}</b><small>${esc(d.msg)}</small></span><span class="today-result">${dday(d.date, today)}</span></li>`).join("")}</ul>` : ""}
  </section>`;
}

function eventsPanel(doc) {
  const now = todayKST();
  const upcoming = (doc?.items || []).filter(x => (x.end_date || x.date) >= now)
    .sort((a,b) => a.date.localeCompare(b.date) || (a.time || "99:99").localeCompare(b.time || "99:99"));
  const major = upcoming.filter(x => x.kind !== "holiday");
  const holidays = upcoming.filter(x => x.kind === "holiday");
  const priority = new Set(["cpi","ppi","pce","jobs","fomc","fomc_minutes","fed_chair","boj","ecb","gdp","ism_mfg","ism_services","retail","index_rebalance","options_expiry","discovered","conf_jpm","conf_gtc","conf_aacr","conf_asco","conf_wclc","conf_slas","conf_ces"]);
  const topEarnings = new Set(["NVDA","ORCL","MSFT","AAPL","AMZN","GOOGL","META","AVGO","AMD","TSM","MU","ASML"]);
  const urgent = major.filter(x => priority.has(x.kind) || (x.kind === "earnings" && topEarnings.has(x.code)));
  const chosen = new Set();
  for (const x of [...urgent.slice(0,6), ...major]) { if (chosen.size >= 8) break; chosen.add(x); }
  const first = major.filter(x => chosen.has(x)), rest = major.filter(x => !chosen.has(x));
  const rows = items => `<ul class="today-list">${items.map(x => {
    const time = eventKstClock(x);
    const local = eventClockDetails(x, { sourceLink: true });
    const date = `${esc(x.date)}${x.end_date && x.end_date !== x.date ? ` ~ ${esc(x.end_date)}` : ""}`;
    const basis = time ? ` ${esc(time)} KST` : x.kind === "holiday" ? "" :
      `${typeof x.date_zone === "string" && x.date_zone ? ` (${x.date_zone === "ET" || x.date_zone.startsWith("America/") ? "미국" : "현지"} 날짜)` : ""} · 시간 미정`;
    const note = `${x.sub ? esc(x.sub) : ""}${x.stale ? " · 갱신 실패(이전 일정)" : x.status === "tentative" ? " · 잠정" : ""}`;
    return `<li class="today-order"><div><b>${esc(x.title)}</b>${local || `<small>${date}${basis}${note ? " · " + note.replace(/^ · /, "") : ""}</small>`}${local && note ? `<small>${note}</small>` : ""}</div><span class="today-result">${dday(x.date, now)}</span></li>`;
  }).join("")}</ul>`;
  return `${major.length ? rows(first) : '<p class="hint">확인된 주요 발표 일정이 없습니다.</p>'}
    ${rest.length ? `<details><summary>그 외 발표 일정 ${rest.length}건</summary>${rows(rest)}</details>` : ""}
    ${holidays.length ? `<details><summary>거래소 운영 일정 ${holidays.length}건</summary>${rows(holidays)}</details>` : ""}
    ${doc?.errors?.length ? '<p class="hint" role="status">일부 일정 수집 실패 · 최신 일정이 누락될 수 있습니다.</p>' : ""}
    ${calendarNotice(doc) ? `<p class="hint" role="status">${esc(calendarNotice(doc))}</p>` : ""}`;
}

const QLD_PAGE = "https://achl0902-web.github.io/back-testing/qld/";
// 참고용 QLD 전략(가상): 상태·복귀일만 짧게. 자세한 표는 백테스터.
function qldBrief() {
  const s = state.strategy;
  if (!s || window.saFamily) return "";
  const link = `<a class="more" href="${QLD_PAGE}" target="_blank" rel="noopener noreferrer">백테스터${icon("next")}</a>`;
  if (s.unavailable) return `<section class="panel today-qld">${head("QLD 전략", link)}<p class="hint">전략 상태를 확인할 수 없습니다.</p></section>`;
  const out = s.regime === "out", pending = s.next && s.next !== s.regime;
  const rg = s.forecast?.v === 2 && !s.stale ? s.forecast.items?.find(x => x?.k === "regime") : null;
  const md = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${+d.slice(5,7)}/${+d.slice(8,10)}` : null;
  const state1 = pending ? (s.next === "in" ? "다음 거래일 복귀" : "다음 거래일 이탈") : out ? "이탈 중 · SGOV 대기" : "QLD 보유 중";
  const back = out ? (pending ? "다음 거래일" : md(rg?.date) || "전망 없음") : "보유 중";
  return `<section class="panel today-qld ${out || pending ? "is-out" : ""}">${head("QLD 전략", link)}
    <dl class="today-qld-rows"><div><dt>상태</dt><dd>${esc(state1)}</dd></div><div><dt>복귀일</dt><dd class="fig">${esc(back)}</dd></div></dl>
    <p class="hint">가상 전략 · 실계좌 지시와 별도${s.stale ? " · 최신 종가 미확인" : ""}</p></section>`;
}

// 다시 그렸을 때 거리가 달라진 점만 이전 자리에서 새 자리로 옮긴다
let rails = new Map();
function glideRails() {
  const next = new Map(), calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches !== false || document.visibilityState !== "visible";
  for (const el of view.querySelectorAll("[data-near]")) {
    const to = parseFloat(el.style.getPropertyValue("--near")), from = rails.get(el.dataset.near), dot = el.firstElementChild;
    next.set(el.dataset.near, to);
    if (!calm && dot.animate && from !== undefined && Math.abs(from - to) > .002)
      dot.animate({ transform: [`translateX(${(from - to) * el.clientWidth}px)`, "none"] }, { duration: 340, easing: "cubic-bezier(.32,.72,0,1)" });
  }
  rails = next;
}

export function renderToday() {
  const status = quoteStatus(state.model), stamp = status.asof ? `${dayOnly(status.asof)} 수집` : noBoardText(state.model);
  view.innerHTML = `<div class="today-page">
    <p class="today-fresh ${status.level === "error" || status.level === "old" ? "tone-warn" : "sr"}" role="status">${icon(status.level === "error" ? "warn" : "refresh")} ${esc(stamp)}${status.level === "old" ? " · 최신 시세가 아닐 수 있습니다" : ""}${status.stale.length ? ` · ${status.stale.length}종목 시세 지연(${esc(status.stale.map(x => x.sym).join("·"))})` : ""}${status.errors.filter(x => !status.stale.some(s => s.sym === x)).length ? ` · 일부 수집 실패 ${status.errors.filter(x => !status.stale.some(s => s.sym === x)).length}건` : ""}</p>
    <div class="today-overview">${actionPanel()}</div>
    <div class="today-primary">${qldBrief()}${wealthSummary()}${drawdownSection()}</div>
    <div class="today-secondary">${referencePanel()}
    <section class="panel today-events">${head("주요 시장 일정", `<span class="hint">한국 시간 기준</span>`)}<div data-today-events><p class="hint">일정을 불러오는 중…</p></div><details class="day-feature" data-date-calendar><summary>날짜별 보기 <small>시장 일정 · 투자 기록</small></summary>
      <div data-today-calendar><p class="hint" role="status">달력을 불러오는 중…</p></div></details></section></div>
  </div>`;
  glideRails();
  const dd = fillDrawdown(view).catch(() => { const t = view.querySelector("[data-today-dd]"); if (t?.isConnected) t.innerHTML = `<p class="hint">나스닥100 일봉을 읽지 못했습니다.</p>`; });
  const target = view.querySelector("[data-today-events]");
  const doc = readCalendar(state.repo.token, { kind: "owner" });
  const calendar = view.querySelector("[data-date-calendar]");
  let opening = false;
  const openCalendar = async () => {
    if (!calendar.open || opening || window.saFamily) return;
    opening = true;
    try {
      // 자산·오늘의 기본 진입을 건드리지 않도록 펼친 경우에만 코드·스타일을 읽는다.
      if (!document.getElementById("date-records-style")) {
        const css = document.createElement("link");
        css.id = "date-records-style";
        css.rel = "stylesheet";
        css.href = new URL("./date-records.css", import.meta.url);
        document.head.append(css);
      }
      const { mountCalendar } = await import("./view-date-records.js");
      mountCalendar(calendar, doc.catch(() => null));
      calendar.removeEventListener("toggle", openCalendar);
    } catch {
      opening = false;
      calendar.querySelector("[data-today-calendar]").textContent = "달력을 읽지 못했습니다. 닫았다 다시 열어 주세요.";
    }
  };
  calendar.addEventListener("toggle", openCalendar);
  const events = doc.then(doc => {
    if (target?.isConnected) target.innerHTML = eventsPanel(doc);
  }).catch(() => {
    if (target?.isConnected) target.innerHTML = `<p class="hint">일정을 가져오지 못했습니다.</p>`;
  });
  return Promise.all([dd, events]); // 늦게 채우는 칸까지 끝난 화면만 탭을 떠날 때 보관한다
}
