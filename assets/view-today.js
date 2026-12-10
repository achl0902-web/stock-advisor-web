// 오늘: 가격 확인 전에 '지금 확인할 일'을 먼저 보여 주는 일일 점검판.
import { state, accountGroup, accountView, accountShort, levelItems, nearest, upcoming, quoteStatus, shownRuns, todayKST } from "./store.js";
import { mergedView } from "./portfolio-merge.js";
import { cryptoHidden } from "./crypto-visibility.js";
import { esc, view, head, money, krwShort, dateLabel, dday, distText, icon, executionBlockedMark } from "./ui.js";
import { drawdownSection, fillDrawdown } from "./today-drawdown.js";

const marketLevels = "#/market/levels";
const dayOnly = d => d ? d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "알 수 없음";

function wealthSummary() {
  const keys = accountGroup(state.model.accounts, false);
  const views = keys.map(accountView);
  const rows = keys.map((key, i) => ({ key, value: views[i].total }));
  const total = views.length ? mergedView(views).total : null;
  void rows; void cryptoHidden;
  return `<section class="today-wealth" aria-label="운용 계좌 합계">
    <a href="#/assets"><span>운용 계좌</span><b class="today-total fig">${total == null ? "평가액 확인 중" : krwShort(total)}</b>${icon("next")}</a>
  </section>`;
}

// 오늘 탭 순서(2026-12-10): (1) 오늘 문장·할 일, (2) QLD 복귀 카드,
// (3) 자산 요약, (4) 나스닥100 하락 비교, (5) 미도달 관심가,
// (6) 관심 일정. 데이터·값·판단 로직은 바꾸지 않고 배치만 바꾼다.
// 4탭 구조는 유지하고 오늘 탭을 홈으로 바꾸지 않는다.
// 할 일(도달·체결 대기·시세 미확인)은 (1) 문장 패널에, 미도달 관심가와
// 관심 일정은 (5)(6) 참고 패널에 둔다. 두 패널 모두 .today-actions
// 클래스를 유지해 관심가 링크·텍스트를 찾는 기존 검사가 그대로 동작한다.
function actionPanel() {
  const m = state.model, today = todayKST();
  const items = levelItems();
  const alerts = nearest(items, m.quotes, Infinity);
  const reached = alerts.filter(x => x.reached);
  const unknown = items.flatMap(item => {
    const q = m.quotes[item.code];
    return !q?.price || q.invalid ? item.prices.filter(level => !level.fired).map(level => ({item,level})) : [];
  });
  const unknownRows = list => `<ul class="today-list">${list.map(x => `<li><a href="${marketLevels}/${encodeURIComponent(x.item.code)}"><span><b>${esc(x.item.name)}</b><small>${esc(String(x.level.msg || "").split(":")[0])}</small></span><span class="today-result tone-warn">시세 미확인${icon("next")}</span></a></li>`).join("")}</ul>`;
  const alertRows = list => `<ul class="today-list">${list.map(x => `<li><a href="${marketLevels}/${encodeURIComponent(x.item.code)}"><span><b>${esc(x.item.name)}</b><small>${esc(String(x.level.msg || "").split(":")[0])}</small></span><span class="today-result ${x.reached ? "tone-warn" : ""}">${x.reached ? "조건 도달 · 확인" : distText(x.dist)}${icon("next")}</span></a></li>`).join("")}</ul>`;
  const orders = m.openOrders.filter(o => !o.expires || o.expires >= today)
    .sort((a, b) => (a.expires || "9999-12-31").localeCompare(b.expires || "9999-12-31"));
  const dates = upcoming(items, 2);
  return `<section class="panel today-actions">
    <div class="today-action-intro">
      <h2 class="today-sentence">${reached.length ? `관심가에 도달한 조건이 ${reached.length}건 있어요` : unknown.length ? `시세를 확인하지 못한 조건이 ${unknown.length}건 있어요` : "오늘은 새로 할 일이 없어요"}</h2>
      <p class="today-sentence-sub">${reached.length ? "조건을 확인하고 판단을 기록하세요" : orders.length ? `체결을 기다리는 주문 ${orders.length}건은 아래에 있어요` : dates.length ? `다음 일정 · ${esc(dates[0].item.name)} ${dday(dates[0].date, today)}` : "지켜보기만 하면 돼요"}</p>
    </div>
    <div class="today-action-details">
    ${reached.length ? `<h3>조건 도달</h3>${alertRows(reached)}` : ""}
    ${orders.length ? `<h3>체결 대기 주문</h3><ul class="today-list">${orders.map(o => `<li><a class="today-order-action" href="#/log/search/${encodeURIComponent(o.code)}" aria-label="${esc(o.name || m.names[o.code] || o.code)} 관련 판단 기록 찾기">
      <span><b>${esc(o.name || m.names[o.code] || o.code)}</b><small>${o.side === "sell" ? "매도" : "매수"} · ${esc(o.account || "")} · 관련 판단 보기</small></span>
      <span class="today-result"><b class="fig">${money(o.limit, o.market === "US" ? "USD" : "KRW")}${icon("next")}</b>${o.expires ? `<small>${dday(o.expires, today)} 만료</small>` : ""}</span>
    </a></li>`).join("")}</ul>` : ""}
    ${unknown.length ? `<h3>시세 미확인 · ${unknown.length}건</h3>${unknownRows(unknown)}` : ""}
    </div>
  </section>`;
}

function referencePanel() {
  const m = state.model, today = todayKST();
  const items = levelItems();
  const approaching = nearest(items, m.quotes, Infinity).filter(x => !x.reached);
  const alertRows = list => `<ul class="today-list">${list.map(x => `<li><a href="${marketLevels}/${encodeURIComponent(x.item.code)}"><span><b>${esc(x.item.name)}</b><small>${esc(String(x.level.msg || "").split(":")[0])}</small></span><span class="today-result">${distText(x.dist)}${icon("next")}</span></a></li>`).join("")}</ul>`;
  const dates = upcoming(items, 2);
  if (!approaching.length && !dates.length) return "";
  return `<section class="panel today-actions today-ref">
    ${approaching.length ? `<h3 class="today-reference">미도달 관심가 · 참고 ${approaching.length}건</h3>${alertRows(approaching.slice(0,3))}${approaching.length>3 ? `<a class="more" href="${marketLevels}">전체 관심가 보기${icon("next")}</a>` : ""}` : ""}
    ${dates.length ? `<h3>관심 일정</h3><ul class="today-list">${dates.map(d => `<li class="today-order"><span><b>${esc(d.item.name)}</b><small>${esc(d.msg)}</small></span><span class="today-result">${dday(d.date, today)}</span></li>`).join("")}</ul>` : ""}
  </section>`;
}

function judgmentSummary() {
  const r = shownRuns()[0];
  if (!r) return "";
  return `<section class="panel today-judgment">
    ${head("최근 판단", `<a class="more" href="#/log">기록 보기${icon("next")}</a>`)}
    <a class="today-latest" href="#/run/${encodeURIComponent(r.id)}"><span><b>${esc(r.name)}</b><small>${dateLabel(r.at)} · ${esc(accountShort(r.accountKey))}${r.executionBlocked ? ` · ${executionBlockedMark(r.executionBlocked)}` : ""}</small></span><span>${esc(r.dec.gist || r.dec.decision || "판단 보기")}${icon("next")}</span></a>
  </section>`;
}

function eventsPanel(items) {
  const now = todayKST();
  const next = (items || []).filter(x => x.date >= now).slice(0, 4);
  if (!next.length) return `<p class="hint">예정된 주요 일정이 없습니다.</p>`;
  return `<ul class="today-list">${next.map(x => `<li class="today-order"><span><b>${esc(x.title)}</b><small>${esc(x.kind)} · ${esc(x.date)}${x.time ? ` ${esc(x.time)}` : ""}</small></span><span class="today-result">${dday(x.date, now)}</span></li>`).join("")}</ul>`;
}

const QLD_PAGE = "https://achl0902-web.github.io/back-testing/qld/";
// 참고용 QLD 전략(가상): 상태·복귀일·예상 매매일만 짧게. 자세한 표는 백테스터.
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
  const trade = pending ? `다음 거래일 ${s.next === "in" ? "QLD 매수" : "QLD 매도"}` : md(rg?.date) ? `${md(rg.date)} 전후 ${out ? "QLD 매수" : "QLD 매도"}` : "예정 없음";
  return `<section class="panel today-qld ${out || pending ? "is-out" : ""}">${head("QLD 전략", link)}
    <dl class="today-qld-rows"><div><dt>상태</dt><dd>${esc(state1)}</dd></div><div><dt>복귀일</dt><dd class="fig">${esc(back)}</dd></div><div><dt>예상 매매일</dt><dd class="fig">${esc(trade)}</dd></div></dl>
    <p class="hint">가상 전략 · 실계좌 지시와 별도${s.stale ? " · 최신 종가 미확인" : ""}</p></section>`;
}

export function renderToday() {
  const status = quoteStatus(state.model), stamp = status.asof ? `${dayOnly(status.asof)} 수집` : "시세 수집 이력 없음";
  view.innerHTML = `<div class="today-page">
    <div class="today-heading"><h1>오늘</h1></div>
    <p class="today-fresh ${status.level === "error" || status.level === "old" ? "tone-warn" : ""}" role="status">${icon(status.level === "error" ? "warn" : "refresh")} ${esc(stamp)}${status.level === "old" ? " · 최신 시세가 아닐 수 있습니다" : ""}${status.stale.length ? ` · ${status.stale.length}종목 시세 지연(${esc(status.stale.map(x => x.sym).join("·"))})` : ""}${status.errors.filter(x => !status.stale.some(s => s.sym === x)).length ? ` · 일부 수집 실패 ${status.errors.filter(x => !status.stale.some(s => s.sym === x)).length}건` : ""}</p>
    <div class="today-overview">${actionPanel()}</div>
    <div class="today-primary">${qldBrief()}${wealthSummary()}${drawdownSection()}</div>
    <div class="today-secondary">${referencePanel()}${judgmentSummary()}
    <section class="panel today-events">${head("주요 시장 일정", `<span class="hint">가까운 일정 4건</span>`)}<div data-today-events><p class="hint">일정을 불러오는 중…</p></div></section></div>
  </div>`;
  fillDrawdown(view).catch(() => { const t = view.querySelector("[data-today-dd]"); if (t?.isConnected) t.innerHTML = `<p class="hint">나스닥100 일봉을 읽지 못했습니다.</p>`; });
  const target = view.querySelector("[data-today-events]");
  state.repo.raw("reports/events.json").then(doc => {
    if (target?.isConnected) target.innerHTML = eventsPanel(doc?.items);
  }).catch(() => {
    if (target?.isConnected) target.innerHTML = `<p class="hint">일정을 가져오지 못했습니다.</p>`;
  });
}
