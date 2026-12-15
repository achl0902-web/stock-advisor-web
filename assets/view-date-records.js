import { state, accountKeys, accountLabel, todayKST, DEC, levelItems } from "./store.js";
import { cryptoHidden, cryptoSymbols } from "./crypto-visibility.js";
import { esc, icon, mark } from "./ui.js";
import { isDay, kstDay, shiftDay, shiftMonth, monthDays, indexedDay, runsForDay, ledgerDay, eventsForDay, scheduleStatus, regimeForecast } from "./date-records.js";

const shelf = new WeakMap();
let complete = async () => {};
export const bindDateRecords = load => { complete = load; };

const cachesFor = repo => {
  if (!shelf.has(repo)) shelf.set(repo, {runs: new Map(), books: new Map()});
  return shelf.get(repo);
};
function cached(map, key, load) {
  if (!map.has(key)) map.set(key, Promise.resolve().then(load).catch(e => { map.delete(key); throw e; }));
  return map.get(key);
}
const pickBook = doc => Array.isArray(doc?.trades) ? {
  through: doc.through,
  trades: doc.trades.filter(x => x && isDay(x.d)).map(({d,sym,side,qty,market}) => ({d,sym,side,qty,market})),
} : null;
const bookPath = key => `config/trade_history/${key}.json`;
const allAccounts = () => accountKeys(state.model?.accounts || {}).filter(k => !cryptoHidden() || k !== "crypto");
const h = s => `<p class="hint">${esc(s)}</p>`;
const clockLabel = s => typeof s === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null;
const dayName = d => `${d.slice(0,4)}년 ${+d.slice(5,7)}월 ${+d.slice(8,10)}일`;
const https = url => { try { const u = new URL(url); return u.protocol === "https:" && !u.username && !u.password ? u.href : null; } catch { return null; } };
const link = (url, label) => url ? `<a class="more" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}${icon("next")}</a>` : "";
const source = (repo, path) => repo?.head?.sha ? `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/blob/${encodeURIComponent(repo.head.sha)}/${path.split("/").map(encodeURIComponent).join("/")}` : null;
const list = (label, rows) => rows.length ? `<h4>${esc(label)}</h4><ul class="day-rows">${rows.join("")}</ul>` : "";

async function inputs(keys) {
  if (window.saFamily || !state.model || !state.repo) return null;
  if (state.model.light || state.model.summaryOnly) await complete();
  if (window.saFamily || !state.model || !state.repo || state.model.light) return null;
  const { repo, model } = state, cache = cachesFor(repo);
  const books = await Promise.all(keys.map(async key => {
    const path = bookPath(key);
    try {
      const doc = repo.has(path) ? await cached(cache.books, key, () => repo.ephemeralJson(path, pickBook)) : null;
      return { key, doc: Array.isArray(doc?.trades) ? doc : null, bad: repo.has(path) && !Array.isArray(doc?.trades), path };
    } catch { return { key, bad: true, path }; }
  }));
  if (state.repo !== repo || state.model !== model) return null;
  return {repo, model, cache, books};
}

async function loadDayRun(repo, id) {
  const pre = `runs/${id}/`, get = (file, pick) => repo.ephemeralJson(pre + file + ".json", pick);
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
    ${mark(r.dec?.decision)}<span class="rr-main"><b>${esc(model.names[r.symbol] || r.name || r.symbol)}</b><small>
    <span>${esc(acct ? accountLabel(acct) : "계좌 미확인")}</span><span>${esc(t || "")} KST</span>
    <span class="sr">${esc(DEC[r.dec?.decision]?.label || "")} 판단</span></small></span>
    <span class="rr-side"><small>판단 원문</small></span></a></li>`;
}
const ledgerQty = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 16});
const ledgerLabels = {buy:"매수 기록", sell:"매도 기록", in:"입고 기록", out:"출고 기록", split:"분할 기록"};

async function investRows(data, date, keys, chart) {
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
  const matching = runsForDay(runs, date, chart ? keys : null).sort((a,b) => b.at - a.at);
  const unknown = chart && runsForDay(runs, date).some(r => !r.account?.id);
  const missing = books.filter(b => !b.doc).map(b => accountLabel(b.key));
  const coverage = books.filter(b => isDay(b.doc?.through) && b.doc.through < date).map(b => accountLabel(b.key));
  return list("판단 · 체결 아님", matching.map(r => runLine(r, model))) +
    list("증권사 거래내역 · 기록일(일부 결제일)", sides) + list("계좌 이력", annotated) +
    (!matching.length && !sides.length && !annotated.length ? h("표시할 투자 기록이 없습니다.") : "") +
    (incomplete ? h("일부 판단 기록을 읽지 못했습니다.") : "") +
    (unknown ? h("계좌가 명시되지 않은 판단은 선택 계좌에 포함하지 않았습니다. 오늘의 날짜별 보기에서 확인할 수 있습니다.") : "") +
    (missing.length ? h(`거래내역 확인 불가: ${missing.join(" · ")}`) : "") +
    (coverage.length ? h(`거래내역 제공일 이후: ${coverage.join(" · ")}`) : "");
}

function marketRows(doc, date) {
  const rows = eventsForDay(doc, date).map(x => {
    const time = clockLabel(x.time);
    const zone = typeof x.date_zone === "string" && x.date_zone ? (x.date_zone === "ET" || x.date_zone.startsWith("America/") ? "미국 날짜" : "현지 날짜") : "자료 표기일";
    const basis = time ? `${x.date} ${time} KST` : `${x.date} · ${zone}`;
    return `<li class="day-row"><span class="day-kind">${scheduleStatus(x)}</span><div><b>${esc(x.title)}</b><small>${esc(basis)}${isDay(x.end_date) && x.end_date !== x.date ? ` ~ ${esc(x.end_date)}` : ""}${x.sub ? " · " + esc(x.sub) : ""}</small></div>${link(https(x.url || x.source_url || x.source), "원문")}</li>`;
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

// 펼쳐 보기 전에는 장부·과거 판단을 요청하지 않는다. 탭 이동 후 원본 DOM이 돌아오므로 조작 상태도 남는다.
export function mountCalendar(where, docPromise) {
  if (!where || window.saFamily) return;
  const today = todayKST();
  let date = today, token = 0, resolved, loaded, doc, eventDays = new Set();
  where.innerHTML = `<details class="day-feature" data-date-calendar>
    <summary>날짜별 보기 <small>시장 일정 · 투자 기록</small></summary>
    <div class="day-panel"><div class="day-month"><button type="button" data-date-month="-1" aria-label="이전 달">${icon("back")}</button>
      <b data-month-label aria-live="polite"></b><button type="button" data-date-month="1" aria-label="다음 달">${icon("next")}</button></div>
    <div class="day-grid" role="group" aria-label="달력 날짜" data-month-grid></div>
    <div class="day-caption"><span>점은 불러온 일정·기록이 있는 날</span><button type="button" data-date-today>오늘</button></div>
    <h3 data-day-label></h3><p class="hint">시각은 한국 시간, 시각이 없는 자료는 원래 날짜 기준입니다.</p>
    <div data-day-body></div></div></details>`;
  const disclosure = where.querySelector("details"), label = where.querySelector("[data-month-label]"), grid = where.querySelector("[data-month-grid]"),
    heading = where.querySelector("[data-day-label]"), out = where.querySelector("[data-day-body]");
  const accounts = () => allAccounts();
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
      const present = marks(d);
      return `<button type="button" data-date-day="${d}" aria-label="${dayName(d)}${present ? " · 기록 있음" : ""}" aria-pressed="${d === date}"${d === today ? ' aria-current="date"' : ""} tabindex="${d === date ? 0 : -1}">${+d.slice(-2)}${present ? '<i aria-hidden="true"></i>' : ""}</button>`;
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
  async function pick(d, focus = false) {
    if (!isDay(d)) return;
    const current = ++token; date = d;
    drawGrid(focus); heading.textContent = dayName(date);
    out.innerHTML = `<p class="hint" role="status">이 날짜의 기록을 읽는 중…</p>`;
    resolved ??= Promise.all([docPromise, inputs(accounts()).catch(() => null)]).then(([p, q]) => { doc = p; loaded = q; });
    await resolved;
    if (current !== token || !disclosure.open) return;
    drawGrid(grid.contains(document.activeElement));
    const rows = loaded ? await investRows(loaded, d, accounts(), false) : h("투자 기록을 읽지 못했습니다. 위쪽 다시 읽기를 이용하세요.");
    if (current !== token || !disclosure.open || (loaded && state.repo !== loaded.repo)) return;
    out.innerHTML = marketRows(doc,d) + forecastRows(d) + alertRows(d) + rows;
    out.dataset.dateRendered = d;
  }
  disclosure.addEventListener("toggle", () => { if (disclosure.open && out.dataset.dateRendered !== date) pick(date); });
  where.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b?.dataset.dateDay) pick(b.dataset.dateDay, true);
    else if (b?.dataset.dateMonth) pick(shiftMonth(date,+b.dataset.dateMonth));
    else if (b?.hasAttribute("data-date-today")) pick(today);
  });
  grid.addEventListener("keydown", e => {
    if (!e.target.matches("[data-date-day]") || e.altKey || e.ctrlKey || e.metaKey) return;
    const days = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    const d = days[e.key] ? shiftDay(date, days[e.key]) : e.key === "PageUp" ? shiftMonth(date,-1) : e.key === "PageDown" ? shiftMonth(date,1) : null;
    if (d) { e.preventDefault(); pick(d, true); }
  });
}

export const chartRecords = () => `<details class="day-feature chart-records" data-chart-records>
  <summary>선택 날짜 기록 <small data-chart-date></small></summary><div class="day-panel" data-day-body></div></details>`;
const chartState = new WeakMap();
export function connectChartRecords(chart, point, keys, hover) {
  const details = chart?.querySelector("[data-chart-records]");
  if (!details || window.saFamily) return;
  if (hover && details.open) return false;
  const date = point?.t === "지금" ? todayKST() : point?.t;
  if (!isDay(date)) return;
  const out = details.querySelector("[data-day-body]");
  let data = chartState.get(details);
  if (!data) {
    data = { date: null, pending: null, rendered: null, keys, seq: 0 };
    chartState.set(details, data);
    const read = async () => {
      if (!details.open || data.rendered === data.date) return;
      const d = data.date, seq = ++data.seq;
      out.innerHTML = `<p class="hint" role="status">이 날짜의 기록을 읽는 중…</p>`;
      try {
        const input = await (data.pending ??= inputs(data.keys).catch(e => { data.pending = null; throw e; }));
        const rows = input ? await investRows(input, d, data.keys, true) : h("기록을 읽지 못했습니다. 위쪽 다시 읽기를 이용하세요.");
        if (seq !== data.seq || d !== data.date || input && state.repo !== input.repo) return;
        data.rendered = d;
        out.innerHTML = `<h3>${dayName(d)}</h3><p class="day-scope">${esc(data.keys.map(accountLabel).join(" · "))}</p>
          ${h("같은 날짜에 기록된 항목입니다. 평가액 변화의 원인을 뜻하지 않습니다.")}${rows}`;
      } catch {
        if (seq === data.seq && d === data.date && details.isConnected) out.innerHTML = h("기록을 읽지 못했습니다. 닫았다 다시 열어 주세요.");
      }
    };
    data.update = () => { clearTimeout(data.timer); data.timer = setTimeout(read, 160); };
    details.addEventListener("toggle", () => { if (details.open) read(); });
  }
  if (data.date === date) return;
  data.date = date;
  details.querySelector("[data-chart-date]").textContent = date;
  if (details.open) { out.innerHTML = `<p class="hint" role="status">이 날짜의 기록을 읽는 중…</p>`; data.rendered = null; data.update(); }
}
