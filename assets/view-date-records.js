import { state, accountKeys, accountGroup, accountLabel, todayKST, DEC, levelItems, worthSeries, analysisPath, loadRun } from "./store.js";
import { cryptoHidden, cryptoSymbols } from "./crypto-visibility.js";
import { esc, icon, mark, money, pct, tone } from "./ui.js";
import { slideFrom, swipeable } from "./flow-motion.js";
import { isDay, kstDay, shiftDay, shiftMonth, monthDays, indexedDay, runsForDay, ledgerDay, eventsForDay, scheduleStatus, regimeForecast } from "./date-records.js";

import { eventClockDetails, eventKstClock } from "./event-clock.js";

const shelf = new WeakMap();

const cachesFor = repo => {
  if (!shelf.has(repo)) shelf.set(repo, {runs: new Map(), books: new Map()});
  return shelf.get(repo);
};
function cached(map, key, load) {
  if (!map.has(key)) map.set(key, Promise.resolve().then(load).catch(e => { map.delete(key); throw e; }));
  return map.get(key);
}
// 그날 손익: 오늘의 자산 요약과 같은 계좌 묶음을 평가 이력으로 하루씩 잰다(입출금 제외, 한국 평가일 기준).
// 이력이 비었거나 전날 값이 없으면 셈하지 않는다.
const gains = new WeakMap();
function dayGain(d) {
  const worth = state.model?.worth;
  if (!worth?.t?.includes(d)) return null;
  if (!gains.has(worth)) gains.set(worth, new Map());
  const memo = gains.get(worth);
  if (!memo.has(d)) {
    const sum = worthSeries(worth, accountGroup(state.model.accounts, false), { from: d, to: d }).sum;
    memo.set(d, sum?.from === shiftDay(d, -1) && sum.to === d && Number.isFinite(sum.rate) ? { pnl: sum.pnl, rate: sum.rate } : null);
  }
  return memo.get(d);
}
const signed = n => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(1);
const pickBook = doc => Array.isArray(doc?.trades) ? {
  through: doc.through,
  trades: doc.trades.filter(x => x && isDay(x.d)).map(({d,sym,side,qty,market}) => ({d,sym,side,qty,market})),
} : null;
const bookPath = key => `config/trade_history/${key}.json`;
const allAccounts = () => accountKeys(state.model?.accounts || {}).filter(k => !cryptoHidden() || k !== "crypto");
const h = s => `<p class="hint">${esc(s)}</p>`;
const dayName = d => `${d.slice(0,4)}년 ${+d.slice(5,7)}월 ${+d.slice(8,10)}일`;
const https = url => { try { const u = new URL(url); return u.protocol === "https:" && !u.username && !u.password ? u.href : null; } catch { return null; } };
const link = (url, label) => url ? `<a class="more" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}${icon("next")}</a>` : "";
const source = (repo, path) => repo?.head?.sha ? `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/blob/${encodeURIComponent(repo.head.sha)}/${path.split("/").map(encodeURIComponent).join("/")}` : null;
const list = (label, rows) => rows.length ? `<h4>${esc(label)}</h4><ul class="day-rows">${rows.join("")}</ul>` : "";

// Today can finish its existing idle preload while the records are loading. The
// replacement Repo is equivalent only when the connection and source commit match.
function isCurrent(repo) {
  const current = state.repo;
  return !window.saFamily && !!state.model && current && !current.blocked &&
    current.owner === repo.owner && current.repo === repo.repo && current.token === repo.token &&
    current.head?.sha === repo.head?.sha;
}
async function readPrivate(repo, path, pick) {
  const sha = repo.files.get(path)?.sha;
  return sha && isCurrent(repo) ? pick(JSON.parse(await repo.blob(sha))) : null;
}
async function inputs(keys) {
  if (window.saFamily || !state.model || !state.repo || state.model.light) return null;
  const { repo, model } = state, cache = cachesFor(repo);
  const books = await Promise.all(keys.map(async key => {
    const path = bookPath(key);
    try {
      const doc = repo.has(path) ? await cached(cache.books, key, () => readPrivate(repo, path, pickBook)) : null;
      return { key, doc: Array.isArray(doc?.trades) ? doc : null, bad: repo.has(path) && !Array.isArray(doc?.trades), path };
    } catch { return { key, bad: true, path }; }
  }));
  if (!isCurrent(repo)) return null;
  return {repo, model, cache, books};
}

async function loadDayRun(repo, id) {
  if (repo.has(analysisPath(id))) return loadRun(repo, id);
  const pre = `runs/${id}/`, get = (file, pick) => readPrivate(repo, pre + file + ".json", pick);
  const [meta, dec, account] = await Promise.all([
    get("brief", x => x.meta), get("final_decision", x => ({ decision: x.decision })), get("account", x => ({ id: x.id })),
  ]);
  const siteDay = indexedDay(id), hm = id.split("-")[1]?.slice(0,4) || "";
  const fallback = siteDay ? new Date(`${siteDay}T${hm.slice(0,2)}:${hm.slice(2,4)}:00+09:00`) : null;
  const at = meta?.collected_at ? new Date(meta.collected_at) : fallback;
  return {id, dec, account, at, symbol: meta?.symbol || id.split("-").slice(2).join("-"), name: meta?.name };
}

async function datedRuns(inputs, date) {
  const {repo, model, cache} = inputs, a = shiftDay(date,-1), b = shiftDay(date,1);
  // 실행 ID와 수집 시각이 KST 자정을 사이에 둔 경우도 수집 시각으로 올바르게 모은다.
  // 그동안 읽은 판단은 즉시 재사용한다. 나머지는 인접 날짜만, 장부 모델이나 현재 시세에는 넣지 않는다.
  const ids = model.doneIds.filter(id => {
    const known = model.byId.get(id);
    if (known) return kstDay(known.at) === date;
    const d = indexedDay(id);
    return d && a <= d && d <= b;
  });
  const runs = await Promise.allSettled(ids.map(id => model.byId.get(id) ?? cached(cache.runs, id, () => loadDayRun(repo, id))));
  return {runs: runs.flatMap(x => x.status === "fulfilled" && x.value?.dec ? [x.value] : []),
    incomplete: runs.some(x => x.status === "rejected" || !x.value?.dec)};
}
function runLine(r, model) {
  const t = r.at?.toLocaleTimeString("en-GB", {timeZone: "Asia/Seoul", hour:"2-digit", minute:"2-digit"});
  const acct = r.account?.id;
  return `<li><a class="rr" href="#/run/${encodeURIComponent(r.id)}">
    ${mark(r.dec?.decision)}<span class="rr-main"><b data-record-name>${esc(model.names[r.symbol] || r.name || r.symbol)}</b><small>
    <span>${esc(acct ? accountLabel(acct) : "계좌 미확인")}</span><span>${esc(t || "")} KST</span>
    <span class="sr">${esc(DEC[r.dec?.decision]?.label || "")} 판단</span></small></span>
    <span class="rr-side"><small>판단 원문</small></span></a></li>`;
}
const ledgerQty = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 16});
const ledgerLabels = {buy:"매수 기록", sell:"매도 기록", in:"입고 기록", out:"출고 기록", split:"분할 기록"};

async function investRows(data, date, keys) {
  const { repo, model, books } = data, { runs, incomplete } = await datedRuns(data, date);
  const includeCrypto = !cryptoHidden();
  const syms = includeCrypto ? null : cryptoSymbols(model.accounts);
  const sides = books.flatMap(({ key, doc, path }) => ledgerDay(doc, date)
    .filter(x => includeCrypto || x.market !== "CRYPTO" && !syms.has(x.sym))
    .map(x => `<li class="day-row"><span class="day-kind">${ledgerLabels[x.side]}</span>
      <div><b>${esc(model.names[x.sym] || x.sym)}</b><small>${esc(accountLabel(key))} · 증권사 자료의 기록일${Number.isFinite(x.qty) && x.qty > 0 ? " · 수량 " + esc(ledgerQty.format(x.qty)) : ""}</small></div>
      ${link(source(repo, path), "출처")}</li>`));
  const annotated = keys.flatMap(key => (model.worth?.events?.[key] || []).filter(e => e?.d === date && e.label)
    .map(e => `<li class="day-row"><span class="day-kind">계좌 기록</span><div><b>${esc(e.label)}</b><small>${esc(accountLabel(key))} · 평가 이력 표식</small></div></li>`));
  const matching = runsForDay(runs, date).sort((a,b) => b.at - a.at);
  const missing = books.filter(b => !b.doc).map(b => accountLabel(b.key));
  const coverage = books.filter(b => isDay(b.doc?.through) && b.doc.through < date).map(b => accountLabel(b.key));
  return list("판단 · 체결 아님", matching.map(r => runLine(r, model))) +
    list("증권사 거래내역 · 기록일(일부 결제일)", sides) + list("계좌 이력", annotated) +
    (!matching.length && !sides.length && !annotated.length ? h("표시할 투자 기록이 없습니다.") : "") +
    (incomplete ? h("일부 판단 기록을 읽지 못했습니다.") : "") +
    (missing.length ? h(`거래내역 확인 불가: ${missing.join(" · ")}`) : "") +
    (coverage.length ? h(`거래내역 제공일 이후: ${coverage.join(" · ")}`) : "");
}

function marketRows(doc, date) {
  const rows = eventsForDay(doc, date).map(x => {
    const time = eventKstClock(x);
    const local = eventClockDetails(x);
    const zone = typeof x.date_zone === "string" && x.date_zone ? (x.date_zone === "ET" || x.date_zone.startsWith("America/") ? "미국 날짜" : "현지 날짜") : "자료 표기일";
    const basis = time ? `${x.date} ${time} KST` : `${x.date} · ${zone}`;
    return `<li class="day-row"><span class="day-kind">${scheduleStatus(x)}</span><div><b>${esc(x.title)}</b>${local || `<small>${esc(basis)}${isDay(x.end_date) && x.end_date !== x.date ? ` ~ ${esc(x.end_date)}` : ""}${x.sub ? " · " + esc(x.sub) : ""}</small>`}${local && x.sub ? `<small>${esc(x.sub)}</small>` : ""}</div>${link(https(x.url || x.source_url || x.source), "원문")}</li>`;
  });
  return list("시장 일정", rows) + (!doc ? h("시장 일정을 확인하지 못했습니다.") : !rows.length ? h("수록된 시장 일정이 없습니다.") : "") +
    (doc?.errors?.length ? h("일부 일정 수집 실패로 최신 일정이 빠질 수 있습니다.") : "") +
    (isDay(doc?.from) && isDay(doc?.to) && (date < doc.from || date > doc.to) ? h(`시장 일정 제공 범위: ${doc.from} ~ ${doc.to}`) : "");
}
function alertRows(date) {
  const rows = levelItems().flatMap(it => it.dates.filter(d => d.date === date).map(d =>
    `<li class="day-row"><span class="day-kind">관심 일정</span><div><b>${esc(it.name || it.code)}</b><small>${esc(d.msg || "설정한 관심 날짜")} · ${d.fired ? "알림 기록" : "설정한 일정"}</small></div></li>`));
  return list("관심 일정 · 사용자 설정", rows);
}
function forecastRows(date) {
  const f = regimeForecast(state.strategy, todayKST());
  return f?.date === date ? list("예측 · 일정·주문 아님", [`<li class="day-row"><span class="day-kind">모델 예측</span><div><b>${esc(f.title)}</b><small>가상 전략 · 예상 거래일 · 날짜는 바뀔 수 있습니다.</small></div>${link("https://achl0902-web.github.io/back-testing/qld/", "전략")}</li>`]) : "";
}

function gainRow(d) {
  const gain = dayGain(d);
  return gain ? `<p class="day-gain">그날 손익 <b class="fig tone-${tone(gain.pnl)}">${gain.pnl > 0 ? "+" : gain.pnl < 0 ? "−" : ""}${money(Math.abs(gain.pnl), "KRW")} ${pct(gain.rate, 2)}</b><small>입출금 제외 · 한국 평가일 기준</small></p>`
    : d <= todayKST() ? h("그날 손익을 셈할 평가 이력이 없습니다.") : "";
}

// 펼쳐 보기 전에는 장부·과거 판단을 요청하지 않는다. 탭 이동 후 원본 DOM이 돌아오므로 조작 상태도 남는다.
export function mountCalendar(disclosure, docPromise) {
  if (!disclosure || window.saFamily) return;
  const where = disclosure.querySelector("[data-today-calendar]");
  const today = todayKST();
  let date = today, token = 0, resolved, loaded, doc, eventDays = new Set();
  where.className = "day-panel";
  where.innerHTML = `<div class="day-month"><button type="button" data-date-month="-1" aria-label="이전 달">${icon("back")}</button>
      <b data-month-label aria-live="polite"></b><button type="button" data-date-month="1" aria-label="다음 달">${icon("next")}</button></div>
    <div class="day-grid" role="group" aria-label="달력 날짜" data-month-grid></div>
    <div class="day-caption"><span>색과 숫자는 그날 손익률(%) · 점은 일정·기록</span><button type="button" data-date-today>오늘</button></div>
    <div class="day-film-head"><button type="button" data-date-step="-1" aria-label="전날 기록">${icon("back")}</button>
      <h3 data-day-label aria-live="polite"></h3><button type="button" data-date-step="1" aria-label="다음 날 기록">${icon("next")}</button></div>
    <div class="day-film" data-day-film><p class="hint">날짜 선택은 한국 시간, 시각이 없는 자료는 원래 날짜 기준입니다.</p>
    <div data-day-body></div></div>`;
  const label = where.querySelector("[data-month-label]"), grid = where.querySelector("[data-month-grid]"),
    heading = where.querySelector("[data-day-label]"), out = where.querySelector("[data-day-body]");
  function marks(day) {
    if (eventDays.has(day)) return true;
    if (loaded?.model.doneIds.some(id => (kstDay(loaded.model.byId.get(id)?.at) || indexedDay(id)) === day)) return true;
    return loaded?.books.some(x => ledgerDay(x.doc, day).length || (loaded.model.worth?.events?.[x.key] || []).some(e => e.d === day));
  }
  function drawGrid(focus = false) {
    const { inset, days } = monthDays(date);
    eventDays = new Set(levelItems().flatMap(it => it.dates.map(d => d.date)));
    const forecastDay = regimeForecast(state.strategy, today)?.date;
    if (forecastDay) eventDays.add(forecastDay);
    for (const d of days) if (eventsForDay(doc, d).length) eventDays.add(d);
    label.textContent = dayName(date).replace(/ \d+일$/, "");
    const title = "일월화수목금토".split("").map(x=>`<span aria-hidden="true">${x}</span>`).join("");
    grid.innerHTML = title + '<span aria-hidden="true"></span>'.repeat(inset) + days.map(d => {
      const present = marks(d), gain = dayGain(d), move = gain && Math.abs(gain.rate) >= .05 ? gain.rate : null;
      return `<button type="button" data-date-day="${d}" aria-label="${dayName(d)}${move == null ? "" : ` · 그날 손익률 ${pct(move, 1)}`}${present ? " · 기록 있음" : ""}"${move == null ? "" : ` data-gain="${tone(move)}" style="--gain:${(8 + Math.min(3, Math.abs(move)) / 3 * 26).toFixed(1)}%"`} aria-pressed="${d === date}"${d === today ? ' aria-current="date"' : ""} tabindex="${d === date ? 0 : -1}"><span>${+d.slice(-2)}</span>${move == null ? "" : `<small aria-hidden="true">${signed(move)}</small>`}${present ? '<i aria-hidden="true"></i>' : ""}</button>`;
    }).join("");
    if (focus) {
      const active = grid.querySelector('[aria-pressed="true"]');
      active?.focus({preventScroll:true});
      const box = active?.getBoundingClientRect(), bar = document.getElementById("tabbar")?.getBoundingClientRect();
      if (!box) return;
      const vp = window.visualViewport, ceiling = Math.max(vp?.offsetTop || 0, document.querySelector("header.top")?.getBoundingClientRect().bottom || 0) + 6;
      const floor = Math.min((vp?.offsetTop || 0) + (vp?.height ?? innerHeight),
        bar && bar.right > box.left && box.right > bar.left ? bar.top : Infinity) - 6;
      if (box.bottom > floor) scrollBy({top: box.bottom - floor, behavior: "instant"});
      else if (box.top < ceiling) scrollBy({top: box.top - ceiling, behavior: "instant"});
    }
  }
  const film = where.querySelector("[data-day-film]");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let entry = null, pen = null;
  // Sliding belongs to the selected day's supported facts. Old financial records must never
  // be shown/announced under a new heading, even when that date's source is delayed.
  function reveal(direction) {
    if (!direction || calm.matches || !out.animate || !out.isConnected) return;
    entry = out.animate([{transform:`translateX(${direction * 32}px)`,opacity:.3},
      {transform:"none",opacity:1}],{duration:260,easing:"cubic-bezier(.22,.74,.12,1)"});
  }
  film.addEventListener("pointerdown", e => {
    pen = e.isPrimary && e.button === 0 && e.clientX > 24 && e.clientX < innerWidth-24 &&
      !e.target.closest("a,button,input,summary") ? {id:e.pointerId,x:e.clientX,y:e.clientY} : null;
  });
  film.addEventListener("pointercancel", () => { pen=null; });
  film.addEventListener("pointerup", e => {
    const a=pen; pen=null;
    if (!a || a.id !== e.pointerId) return;
    const dx=e.clientX-a.x, dy=e.clientY-a.y;
    if(Math.abs(dx)>=48 && Math.abs(dx)>Math.abs(dy)*1.5 && !window.getSelection()?.toString())
      pick(shiftDay(date, dx<0 ? 1 : -1));
  });
  async function pick(d, focus = false) {
    if (!isDay(d)) return;
    const direction = Math.sign(d.localeCompare(date));
    const current = ++token; date = d;
    entry?.cancel(); entry = null;
    delete out.dataset.dateRendered;
    drawGrid(focus); heading.textContent = dayName(date);
    out.innerHTML = `<p class="hint" role="status">이 날짜의 기록을 읽는 중…</p>`;
    resolved ??= Promise.all([docPromise, inputs(allAccounts()).catch(() => null)]).then(([p, q]) => { doc = p; loaded = q; });
    await resolved;
    if (current !== token || !disclosure.open) return;
    drawGrid(grid.contains(document.activeElement));
    const rows = loaded ? await investRows(loaded, d, allAccounts()) : h("투자 기록을 읽지 못했습니다. 위쪽 다시 읽기를 이용하세요.");
    if (current !== token || !disclosure.open) return;
    if (loaded && !isCurrent(loaded.repo)) {
      loaded = resolved = null;
      if (disclosure.isConnected) pick(date);
      return;
    }
    out.innerHTML = gainRow(d) + marketRows(doc,d) + forecastRows(d) + alertRows(d) + rows;
    out.dataset.dateRendered = d;
    reveal(direction);
  }
  const turnMonth = dir => { pick(shiftMonth(date, dir)); slideFrom(grid, dir); };
  swipeable(grid, turnMonth);
  disclosure.addEventListener("toggle", () => { if (disclosure.open && out.dataset.dateRendered !== date) pick(date); });
  where.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b?.dataset.dateDay) pick(b.dataset.dateDay, true);
    else if (b?.dataset.dateStep) pick(shiftDay(date,+b.dataset.dateStep));
    else if (b?.dataset.dateMonth) turnMonth(+b.dataset.dateMonth);
    else if (b?.hasAttribute("data-date-today")) pick(today);
  });
  grid.addEventListener("keydown", e => {
    if (!e.target.matches("[data-date-day]") || e.altKey || e.ctrlKey || e.metaKey) return;
    const days = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    const d = days[e.key] ? shiftDay(date, days[e.key]) : e.key === "PageUp" ? shiftMonth(date,-1) : e.key === "PageDown" ? shiftMonth(date,1) : null;
    if (d) { e.preventDefault(); pick(d, true); }
  });
  if (disclosure.open) pick(date);
}
