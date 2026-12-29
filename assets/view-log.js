// 기록: 판단 목록, 추천 성적표, 판단 상세.
import { DEC, ACCOUNT_ORDER, state, shownRuns, moreLeft, loadMoreRuns, ensureRun, accountLabel, accountShort, scoreSummary, scoreObservation, scoreGroups, verdict, MORE_PAGE } from "./store.js";
import { markdown } from "./md.js";
import { view, esc, money, nf, pct, pp, tone, dateLabel, krwShort, qtyText, seal, mark, confidence, ticket, runRow, head, subtabs, chips, bindChips, note, icon, LOG_TABS as TABS } from "./ui.js";

const PREMORTEM = { skip: "생략", pass: "통과", revise: "계획 수정", block: "중단" };

/* ---------- 판단 목록 ---------- */
let acct = "all";
let query = "", linked = false; // linked: 다른 화면의 링크로 들어온 검색어(기록 탭으로 다시 오면 남기지 않는다)

let scoped = false; // 자산에서 고른 계좌·기간으로 거르기(기본은 모든 판단)
function matchedRuns() {
  const q = query.trim().toLocaleLowerCase("ko");
  const sc = scoped ? state.assetScope?.() : null;
  return shownRuns().filter(r => {
    if (acct !== "all" && r.accountKey !== acct) return false;
    const day = r.at?.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }) || "";
    if (sc) {
      if (!sc.keys.includes(r.accountKey)) return false;
      if (sc.from && day < sc.from) return false;
      if (sc.to && day > sc.to) return false;
    }
    if (!q) return true;
    const decision = DEC[r.dec?.decision]?.label || "";
    return [r.name, r.symbol, accountLabel(r.accountKey), day,
      day.slice(5).replace("-", "/"), day.slice(5).replace("-", "."), dateLabel(r.at, false), decision]
      .join(" ").toLocaleLowerCase("ko").includes(q);
  });
}

function renderRunResults() {
  const matches = matchedRuns();
  const days = new Map();
  for (const r of matches) {
    const k = dateLabel(r.at, false);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push(r);
  }
  const target = view.querySelector("#run-results");
  if (!target) return;
  target.innerHTML = [...days].map(([d, rs]) => `<section class="day"><h2>${esc(d)}</h2><div class="panel rows">${rs.map(r => runRow(r)).join("")}</div></section>`).join("")
    || `<p class="none">${query.trim() ? "불러온 판단에서 검색 결과가 없습니다. 검색어를 바꾸거나 이전 판단을 더 불러오세요." : "불러온 판단 중에는 이 계좌의 판단이 없습니다."}</p>`;
  view.querySelector("#run-search-summary").textContent = `전체 ${state.model.doneIds.length}건 · 불러온 ${shownRuns().length}건 중 ${matches.length}건 표시${moreLeft() ? " · 이전 판단은 아래에서 추가로 불러올 수 있습니다." : ""}`;
}

function logSentence() {
  const ss = scoreSummary();
  if (!ss.n) return "";
  return `<p class="log-sentence">판단 ${ss.n}건 중 ${ss.comparable}건에 동일 시점 관찰 데이터가 있습니다.</p>
    <p class="log-sentence-sub">독립 거래 횟수나 실제 수익률이 아닙니다 · <a href="#/score">기록별 비교</a></p>`;
}

function scopeToggle() {
  const sc = state.assetScope?.();
  if (!sc) return "";
  return `<div class="log-scope" role="group" aria-label="판단 범위">
    <button type="button" data-scope="all" aria-pressed="${!scoped}">모든 판단</button>
    <button type="button" data-scope="asset" aria-pressed="${scoped}" aria-describedby="log-scope-detail">자산에서 고른 범위</button>
    <p class="log-scope-detail" id="log-scope-detail">${esc(sc.label)}</p>
  </div>`;
}

export function renderRuns(initialQuery = null) {
  if (initialQuery != null) { query = String(initialQuery); linked = true; }
  else if (linked) { query = ""; linked = false; }
  const m = state.model;
  const done = shownRuns();
  const keys = ACCOUNT_ORDER.filter(k => done.some(r => r.accountKey === k));
  if (acct !== "all" && !keys.includes(acct)) acct = "all";
  const left = moreLeft();
  view.innerHTML = `
    <div class="log-intro"><h1>판단 기록</h1>${subtabs(TABS, "runs")}</div>
    ${logSentence()}
    <div class="log-search">
      <svg class="ic" aria-hidden="true" viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.75"/><path d="m13 13 4.5 4.5"/></svg>
      <label for="run-search">판단 검색</label>
      <input id="run-search" type="search" inputmode="search" autocomplete="off" placeholder="종목·티커·날짜·판단 검색" aria-controls="run-results" aria-describedby="run-search-summary" />
    </div>
    ${scopeToggle()}
    ${chips([["all", "전체"], ...keys.map(k => [k, accountShort(k)])], acct, "계좌")}
    <p class="hint foot" id="run-search-summary" role="status" aria-live="polite"></p>
    <p class="log-result-basis hint">판단별 결과: 같은 관찰 기간의 벤치마크 대비 가격 변화 · 비교할 수 없으면 판단 당시 가격</p>
    <div class="run-results" id="run-results"></div>
    ${left ? `<button class="btn btn-ghost" type="button" id="more-runs">이전 판단 ${Math.min(left, MORE_PAGE)}건 더 불러오기</button>` : ""}
    ${m.collectOnly || m.refCount ? `<p class="hint foot">${[
      m.refCount ? `궁금해서 돌린 참고용 판단 ${m.refCount}건` : "",
      m.collectOnly ? `데이터만 모으고 판단까지 가지 않은 실행 ${m.collectOnly}건` : "",
    ].filter(Boolean).join("과 ")}은 뺐습니다.</p>` : ""}`;
  const search = view.querySelector("#run-search");
  search.value = query;
  search.addEventListener("input", () => { query = search.value; linked = false; renderRunResults(); });
  renderRunResults();
  view.querySelectorAll("[data-scope]").forEach(b => b.addEventListener("click", () => {
    scoped = b.dataset.scope === "asset";
    view.querySelectorAll("[data-scope]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    renderRunResults();
  }));
  bindChips(v => {
    acct = v; renderRunResults();
    view.querySelectorAll("[data-chip]").forEach(button => button.setAttribute("aria-pressed",String(button.dataset.chip===acct)));
  });
  const more = document.getElementById("more-runs");
  more?.addEventListener("click", async () => {
    more.disabled = true;
    more.textContent = "불러오는 중…";
    const y = scrollY;
    try { await loadMoreRuns(); } catch (e) { more.disabled = false; more.textContent = e?.message || "다시 시도"; return; }
    if (!more.isConnected) return; // 불러오는 사이 다른 화면으로 넘어감
    renderRuns();
    scrollTo(0, y);
  });
}

/* ---------- 성적표 ---------- */
const HORIZONS = ["5", "21", "63", "126", "now"];
const H_LABEL = { 5: "1주", 21: "1개월", 63: "3개월", 126: "6개월", now: "오늘까지" };
const GROUP = { buy: "매수", hold: "관망", sell: "매도·축소", note: "분석" };
let horizon = "now";
const openGroups = new Set(); // 판단을 보고 돌아와도 펼쳐 둔 묶음이 남는다
export function renderScore() {
  const m = state.model, sc = m.scorecard;
  const avail = new Set(sc.flatMap(s => Object.keys(s.h || {})));
  if (!avail.has(horizon)) horizon = "now";
  const ss = scoreSummary(horizon);
  const rows = sc.filter(s => s.h?.[horizon]).map(s => ({ s, x: scoreObservation(s, horizon) })).sort((a, b) => (b.s.at || "").localeCompare(a.s.at || ""));
  const maxAbs = Math.max(0.05, ...rows.map(r => Math.abs(Number.isFinite(r.x?.excess) ? r.x.excess : 0)));
  const asof = sc.map(s => scoreObservation(s)?.date).filter(Boolean).sort().pop();
  view.innerHTML = `
    <div class="log-intro"><h1>판단 성적</h1>${subtabs(TABS, "score")}</div>
    <p class="lede">첫 완결 거래일 시가부터 표시한 종가까지 개별 관찰입니다.${asof ? ` 마지막 비교 종가 ${esc(asof)}.` : ""} 실제 수익이나 체결로 합산하지 않습니다.</p>
    <div class="seg seg-fill" role="group" aria-label="관찰 기간">${HORIZONS.map(h => `<button type="button" data-h="${h}" aria-pressed="${horizon === h}" ${avail.has(h) ? "" : "disabled"}>${H_LABEL[h]}</button>`).join("")}</div>
    <p class="hint score-days">${horizon === "now" ? "판단 뒤 첫 거래일부터 마지막 비교 종가까지입니다." : `판단 뒤 ${horizon}거래일째 종가 기준입니다.`}</p>
    <section class="panel">
      ${head("종목·판단별 벤치마크 대비", `<span class="hint">비교 ${ss.comparable}/${ss.n}건</span>`)}
      <p class="hint">관망은 매도처럼 채점하지 않습니다. 모의 접촉은 실제 주문·체결이 아닙니다. 같은 종목의 판단은 관찰 기간이 많이 겹치므로, 건수가 적은 묶음의 평균을 실력으로 읽지 마세요.</p>
      ${scoreGroups(rows).map(g => `<details class="score-group" data-score-group="${esc(g.key)}" ${openGroups.has(g.key) ? "open" : ""}>
        <summary><span class="sg-name"><b>${esc(m.names[g.symbol] || g.rows[0].s.name || g.symbol)}</b><small>${GROUP[g.group]} ${g.n}건${g.compared < g.n ? ` · 비교 ${g.compared}건` : ""}</small></span>
          <span class="sg-val"><b class="fig tone-${tone(g.mean)}">${g.mean === null ? "–" : pp(g.mean * 100)}</b><small>${g.compared > 1 ? g.worst === null ? `범위 ${pp(g.min * 100)} ~ ${pp(g.max * 100)}` : `가장 나쁜 결과 ${pp(g.worst * 100)}` : g.compared ? "1건뿐" : "비교 불가"}</small></span></summary>
        <ul class="bars">${g.rows.map(({ s, x }) => {
        const ex = Number.isFinite(x?.excess) ? x.excess : null;
        const v = verdict(s.decision, x);
        const memo = m.notes[s.run];
        const notes = [
          Number.isFinite(x?.mae) ? `최대 역행 ${pct(-x.mae * 100)}` : "",
          Array.isArray(x?.filled) ? `일봉 모의 접촉 ${x.filled.length ? x.filled.map(esc).join(", ") : "없음"}` : "",
          Number.isFinite(x?.plan_ret) ? `모의 결과 ${pct(x.plan_ret * 100)}${Number.isFinite(x.lump_ret) ? ` vs 일괄 ${pct(x.lump_ret * 100)}` : ""}` : "",
          Number.isFinite(x?.premortem_effect) ? `모의 계획 수정 차이 ${pp(x.premortem_effect * 100, 2)}` : "",
        ].filter(Boolean);
        return `<li>
          <a href="#/run/${encodeURIComponent(s.run)}">
            ${mark(s.decision)}
            <span class="bar-main"><b data-record-name>${esc(m.names[s.symbol] || s.name)}</b><small><span>${esc(String(s.at || "").slice(5, 10).replace("-", "/"))}</span>${x ? `<span>${esc(x.start)} → ${esc(x.date)}</span><span>가격 변화 ${pct(x.ret * 100)}</span>` : ""}</small></span>
            <span class="bar-val"><b class="fig tone-${tone(ex)}">${ex === null ? "–" : pp(ex * 100)}</b><small>${esc(!x ? "이전 비교 기준" : s.decision === "hold" ? "관망 · 미채점" : v?.text || "방향 미채점")}</small></span>
            ${ex === null ? "" : `<span class="plot" aria-hidden="true"><i class="plot-${tone(ex)}" style="${ex >= 0 ? "left" : "right"}:50%;width:${(Math.abs(ex) / maxAbs * 50).toFixed(2)}%"></i></span>`}
          </a>
          ${notes.length ? `<p class="hint">${notes.join(", ")}</p>` : ""}
          ${memo ? `<p class="memo">${esc(memo)}</p>` : ""}
        </li>`;
      }).join("")}</ul></details>`).join("") || `<p class="none">이 기간을 채운 판단이 아직 없습니다.</p>`}
    </section>`;
  view.querySelectorAll("[data-score-group]").forEach(el => el.addEventListener("toggle", () => {
    if (el.open) openGroups.add(el.dataset.scoreGroup); else openGroups.delete(el.dataset.scoreGroup);
  }));
  view.querySelectorAll("[data-h]").forEach(b => b.addEventListener("click", () => { horizon = b.dataset.h; renderScore(); }));
}

/* ---------- 판단 상세 ---------- */
function gradePanel(r) {
  const x = scoreObservation(state.model.byRun[r.id]);
  const v = verdict(r.dec?.decision, x);
  if (!x) return "";
  return `<a class="panel grade" href="#/log/score">
    <span class="grade-k">${x.days}일 뒤 채점${v ? `<b class="${v.ok === true ? "tone-ok" : v.ok === false ? "tone-warn" : ""}">${esc(v.text)}</b>` : ""}</span>
    <dl class="tiles">
      <div><dd class="fig tone-${tone(x.excess)}">${Number.isFinite(x.excess) ? pp(x.excess * 100) : "–"}</dd><dt>벤치마크 대비</dt></div>
      <div><dd class="fig tone-${tone(x.ret)}">${pct(x.ret * 100)}</dd><dt>관찰 가격 변화</dt></div>
      <div><dd class="fig tone-${tone(x.bench)}">${Number.isFinite(x.bench) ? pct(x.bench * 100) : "–"}</dd><dt>벤치마크</dt></div>
    </dl>
  </a>`;
}

export async function renderRun(id, { to = "log", label = "기록" } = {}) {
  let r = state.model.byId.get(id);
  if (!r) {
    view.innerHTML = `<a class="back" href="#/${to}">${icon("back")}${label}</a><p class="none">판단을 불러오는 중…</p>`;
    const want = location.hash;
    r = await ensureRun(id);
    if (location.hash !== want) return; // 불러오는 사이 다른 화면으로 넘어감
  }
  if (!r) { view.innerHTML = `<p class="none">이 판단을 찾지 못했습니다. <a href="#/log">기록으로 돌아가기</a></p>`; return; }
  const d = DEC[r.dec?.decision];
  const plan = r.plan || {};
  // 새 방식의 분석은 글 하나가 전부다. 제목은 위 칸에 있으므로 본문 첫 제목은 부제로만 쓴다.
  const title = r.analysis ? /^\s*# (.+)/.exec(r.text)?.[1] : null;
  const pm = r.premortem;
  const facts = [
    plan.weight_after_pct != null && ["주문 뒤 비중", `${nf(2).format(plan.weight_after_pct)}%`],
    plan.qty_after != null && ["전부 체결 시 보유", qtyText(plan.qty_after, plan.qty_unit) + (plan.goal_pct_after != null ? ` (목표의 ${nf(1).format(plan.goal_pct_after)}%)` : "")],
    plan.planned_krw != null && ["계획 금액", krwShort(plan.planned_krw)],
    plan.trim_zone?.price && ["비중 축소 구간", `${money(plan.trim_zone.price, plan.currency)} 이상`],
    plan.fx_conversion_needed_usd && ["환전 필요", `$${nf(2).format(plan.fx_conversion_needed_usd)}`],
    pm && ["사전 부검", PREMORTEM[pm.verdict] || pm.verdict],
  ].filter(Boolean);
  view.innerHTML = `
    <a class="back" href="#/${to}">${icon("back")}${label}</a>
    <div class="run">
      <div class="col">
        <section class="hero hero-${d?.tone || "flat"}">
          <div class="hero-top">
            ${seal(r.dec?.decision)}
            <span class="hero-id">
              <span class="hero-when"><span>${dateLabel(r.at)} 데이터</span><span>${esc(accountLabel(r.accountKey))}</span></span>
              <h1 tabindex="-1">${esc(r.name)}</h1>
              <span class="hero-meta"><b class="tone-${d?.tone || "flat"}">${esc(d?.label || r.dec?.decision || "")}</b><span class="fig">${money(r.price, r.currency)}</span>${confidence(r.dec?.confidence)}</span>
            </span>
          </div>
          <p class="hint"><span class="record-symbol" data-record-symbol>${esc(r.symbol)}</span>${r.exchange ? `, ${esc(r.exchange)}` : ""}${r.reference ? ". 궁금해서 돌린 참고용 판단이라 판단 일지·성적표에서 빠져 있습니다." : ""}</p>
        </section>
        ${gradePanel(r)}
        ${r.analysis ? "" : `<section class="panel">
          ${head("주문", plan.session ? `<span class="hint">${esc(plan.session)}</span>` : "")}
          ${ticket(plan)}
          ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
          ${(plan.notes || []).map(n => note(n)).join("")}
        </section>`}
        ${r.analysis ? "" : `<div id="checks"></div>`}
      </div>
      <article class="panel report" id="report">${r.analysis ? `${title ? `<h2>${esc(title)}</h2>` : ""}${markdown(title ? r.text.replace(/^\s*# .+/, "") : r.text)}` : `<p class="none">리포트를 불러오는 중…</p>`}</article>
    </div>`;
  if (r.analysis) return;
  const runShell = view.querySelector(".run");
  const rep = runShell.querySelector("#report");
  const checksNode = runShell.querySelector("#checks");
  // 파일이 없으면 null, 받지 못하면 undefined다.
  const [md, checks] = await Promise.all([
    state.repo.text(`runs/${id}/report.md`).catch(() => undefined),
    state.repo.json(`runs/${id}/checks.json`).catch(() => undefined),
  ]);
  if (!runShell.isConnected || location.hash !== `#/run/${encodeURIComponent(id)}`) return; // 다른 판단으로 바뀌면 오래된 응답을 폐기
  if (Array.isArray(checks) && checks.length) {
    const bad = checks.filter(c => !c.ok);
    checksNode.innerHTML = `<details class="panel checks" ${bad.length ? "open" : ""}>
      <summary><h2>최종 점검</h2><span class="${bad.length ? "tone-warn" : "hint"}">${bad.length ? `확인 필요 ${bad.length}건` : `${checks.length}개 모두 통과`}</span></summary>
      <ul>${checks.map(c => `<li class="${c.ok ? "ok" : "bad"}">${icon(c.ok ? "ok" : "warn")}<span><b>${esc(c.item)}</b>${c.detail ? ` ${esc(c.detail)}` : ""}</span></li>`).join("")}</ul>
    </details>`;
  }
  if (checks === undefined) checksNode.innerHTML = `<section class="panel checks">${head("최종 점검")}<p class="none">최종 점검 결과를 받지 못했습니다. 새로고침해 주세요.</p></section>`;
  if (!md) { rep.innerHTML = `<p class="none">${md === undefined ? "리포트를 받지 못했습니다. 새로고침해 주세요." : "리포트 파일이 없습니다."}</p>`; return; }
  const lines = md.split("\n");
  const start = lines.findIndex(l => /^\*\*(결론|핵심 근거)\*\*/.test(l));
  rep.innerHTML = `<h2>판단 근거</h2>${markdown(start > 0 ? lines.slice(start).join("\n") : md)}`;
}
