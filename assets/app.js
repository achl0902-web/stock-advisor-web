import { createPublicationRefresh, readBoardPair } from "./publication.js";
// 판단 일지: 연결·불러오기·화면 이동. 화면은 view-*.js, 데이터 모델은 store.js, 공통 조각은 ui.js.
import { Repo, ApiError, settings, shareSettings, fetchStrategyStatus } from "./data.js";
import "./update.js";
import { state, loadModel, loadAssetModel, adoptMarketSnapshot, FIRST_PAGE, noBoardText } from "./store.js";
import { view, esc, ago, icon, sealChars, note } from "./ui.js";
import { renderRuns, renderScore, renderRun } from "./view-log.js";
import { renderToday } from "./view-today.js";
import { renderAccounts, renderLevels, renderEtf, resetAssetScenario, clearPeriodDock, resumePeriodDock } from "./view-assets.js";
import { homeOf, arrive, play, remember, goBackTo, bindNavigation, sourceOf, restoreSource, recordOrigin } from "./navigate.js";
import { finishAmountRolls, rememberAmounts } from "./asset-motion.js";
import { showMarket, dropMarket, restoreMarketSpot } from "./market-host.js";
import { closeSheet } from "./sheet.js";
import { changedHoldings, forgetSeen } from "./asset-glance.js";
import { collectedRows, createTop, stampText } from "./top-status.js";
import "./fold.js";
import { bindPeek } from "./peek.js";

const DEFAULT_REPO = "achl0902-web/stock-advisor";

// 주소(#/탭/갈래) → [아래 탭, 그리는 함수]. 예전 주소(#/runs·#/score·#/accounts·#/etf·#/assets/levels·#/assets/etf)도 받는다. 빈 주소는 홈(index.html)으로 넘긴다.
const ROUTES = {
  "today": ["today", renderToday],
  "log": ["log", renderRuns, "narrow"], "log/score": ["log", renderScore, "narrow"],
  "market/levels": ["sise", renderLevels], "market/etf": ["sise", renderEtf],
  "log/levels": ["sise", renderLevels], "log/etf": ["sise", renderEtf],
  "runs": ["log", renderRuns, "narrow"], "score": ["log", renderScore, "narrow"],
  "assets": ["assets", renderAccounts],
  "accounts": ["assets", renderAccounts], "assets/levels": ["sise", renderLevels], "assets/etf": ["sise", renderEtf], "etf": ["sise", renderEtf],
};
const ASSET_ROUTES = new Set(["assets", "accounts"]);
const currentPath = () => location.hash.replace(/^#\/?/, "").replace(/\/$/, "");

function setTab(tab) {
  document.querySelectorAll("#tabbar a").forEach(a => a.dataset.tab === tab ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
}
const fail = e => { view.innerHTML = note(e?.message || String(e)); };

/* ---------- 화면 이동 ---------- */
let lastPath = null, waiting = null; // waiting: 판단 기록을 읽는 동안 기억해 둔 도착 위치
// 가족 보기: 자산과 가족용 연결 설정만 열고, 개인 기록·설정은 열지 않는다.
const FAMILY = !!window.saFamily;
if (FAMILY) {
  const b = document.querySelector(".brand");
  b.textContent = "우리 자산";
  b.href = "#/assets";
  document.title = "우리 자산";
  document.getElementById("settings-link").setAttribute("aria-label","가족 보기 연결 설정");
  document.getElementById("settings-link").hidden = !shareSettings.load();
}

// 자산·오늘은 그려 둔 화면을 떼어 보관했다가 그대로 다시 붙인다. 펼친 항목·읽던 날짜·불러온 일정이 남는다.
const KEEP = new Set(["assets", "today"]);
const kept = new Map(); // 주소 → {nodes, model}
const settled = new Set(); // 늦게 채우는 칸까지 다 그린 화면만 보관한다
function putAway(path) {
  if (!KEEP.has(path) || !settled.has(path) || !state.model) return;
  if (path === "assets") { finishAmountRolls(view); rememberAmounts(view); }
  const nodes = document.createDocumentFragment();
  nodes.append(...view.childNodes);
  kept.set(path, { nodes, model: state.model });
}
function takeOut(path) {
  const k = kept.get(path);
  kept.delete(path);
  if (!k || k.model !== state.model) return false;
  view.replaceChildren(k.nodes);
  if (path === "assets") resumePeriodDock();
  return true;
}
const needsRuns = path => path !== "settings" && path !== "market" && !ASSET_ROUTES.has(path);
const isLog = path => /^(log(?:\/|$)|runs$|score$|run\/)/.test(path);

function route({ keep = false } = {}) {
  let path = currentPath();
  if (path === "") { location.replace("#/assets"); return; }
  // 없어진 DC·코인 상세 주소는 단일 통합 자산 화면으로 보낸다.
  if (["assets/pension", "assets/crypto", "assets/long"].includes(path)) { history.replaceState(null, "", "#/assets"); path = "assets"; }
  if (FAMILY && path !== "assets" && path !== "settings") { history.replaceState(null, "", "#/assets"); path = "assets"; }
  if (path === "market" && !settings.load()?.token) { history.replaceState(null, "", "#/settings"); path = "settings"; }
  closeSheet({ silent: true });
  // 자산만 보고 들어온 경우 판단 기록은 읽지 않았다. 뒤에서 읽고 있으면 그것을 기다리고, 아니면 지금 읽는다.
  if (state.model?.light && needsRuns(path) || state.model?.summaryOnly && isLog(path)) {
    const want = path;
    if (lastPath !== path) {
      remember(lastPath); waiting = { path, ...arrive(lastPath, path) };
      putAway(lastPath); lastPath = path;
    }
    setTab(homeOf(path)); // 누른 탭은 바로 켜진다
    clearPeriodDock(); showMarket(false);
    view.innerHTML = loadingView("판단 기록을 읽는 중…");
    scrollTo(0, 0);
    completeModel().then(() => { if (currentPath() === want) route({ keep }); }, () => {});
    return;
  }
  const from = lastPath;
  if (from !== path) remember(from);
  const move = waiting?.path === path ? { ...waiting, kind: "none" } : keep || from === path ? { kind: "none", y: scrollY } : arrive(from, path);
  waiting = null;
  if (path !== "market" && path !== "settings" && !state.model) return;
  const [tab, render, width] = path === "settings" ? [null, () => FAMILY ? shareUnavailable() : renderSetup(), "narrow"]
    : path === "market" ? ["sise", () => {}]
    : path.startsWith("run/") ? [homeOf(path), () => renderRun(decodeURIComponent(path.slice(4)), goBackTo(path))]
    : path.startsWith("log/search/") ? ["log", () => renderRuns(decodeURIComponent(path.slice("log/search/".length))), "narrow"]
    : path.startsWith("market/levels/") ? ["sise", () => renderLevels(decodeURIComponent(path.slice("market/levels/".length)))]
    : ROUTES[path] || ROUTES.log;
  const draw = () => {
    lastPath = path;
    if (from !== path) putAway(from);
    clearPeriodDock(); // 자산·ETF 비교 화면을 벗어나면 도크 여백과 높이 상태를 함께 복원한다
    setTab(tab);
    showMarket(path === "market");
    if (state.model || path === "market") paintTop();
    if (path === "market") { restoreMarketSpot(move.y, from !== path); return; }
    document.body.classList.toggle("narrow", !!width); // 목록 화면은 넓은 모니터에서도 읽기 좋은 폭으로
    if (from === path || !takeOut(path)) {
      settled.delete(path);
      try { Promise.resolve(render()).then(() => settled.add(path)).catch(fail); } catch (e) { fail(e); }
    }
    scrollTo(0, move.y);
    restoreSource(move.source);
    if (move.kind === "push") view.querySelector(".run .hero h1")?.focus({ preventScroll: true }); // 새로 연 화면의 제목부터 읽고 옮겨 다니게 한다
  };
  const detailIdentity = () => ({ title:view.querySelector(".run .hero h1"), symbol:view.querySelector(".run [data-record-symbol]") });
  play(move.kind, draw, {
    before: () => move.kind === "push" ? recordOrigin(path, move.openingSource) : detailIdentity(),
    after: () => move.kind === "push" ? detailIdentity() : recordOrigin(from, move.source),
  });
}

/* ---------- 연결 설정 ---------- */
function renderSetup(message) {
  const cur = settings.load();
  document.body.classList.toggle("no-token", !cur?.token);
  view.innerHTML = `
    <section class="setup">
      ${sealChars(["판", "단", "일", "지"], "up", "판단 일지")}
      <h1>저장소 연결</h1>
      <p class="lede">이 페이지에는 데이터가 없습니다. 비공개 <b>stock-advisor</b> 저장소를 이 기기에서만 읽어 와 보여 줍니다. 토큰은 이 브라우저에만 저장되고 GitHub 말고는 어디로도 보내지 않습니다.</p>
      ${message ? note(message) : ""}
      <form id="setup-form" autocomplete="off">
        <label>저장소<input name="repo" value="${esc(cur ? `${cur.owner}/${cur.repo}` : DEFAULT_REPO)}" spellcheck="false" autocapitalize="off"></label>
        <label>읽기 전용 토큰<input name="token" type="password" placeholder="github_pat_…" value="${esc(cur?.token || "")}" spellcheck="false" autocapitalize="off" required></label>
        <button class="btn" type="submit">연결하기</button>
      </form>
      <details class="panel howto" ${cur ? "" : "open"}>
        <summary>토큰 만드는 법</summary>
        <ol>
          <li>GitHub에서 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">새 fine-grained 토큰 만들기</a>를 엽니다.</li>
          <li>이름은 아무거나(예: 판단 일지), 만료는 원하는 기간으로 둡니다.</li>
          <li>Resource owner는 achl0902-web, Repository access는 <b>Only select repositories</b>로 <b>stock-advisor</b>, <b>stock-advisor-data</b>, <b>stock-advisor-runner</b> 세 개를 넣습니다.</li>
          <li>Repository permissions에서 <b>Contents: Read-only</b>와 <b>Actions: Read and write</b>를 켭니다. Metadata 읽기는 자동으로 붙습니다. 기존 토큰은 GitHub 토큰 화면의 Edit에서 저장소와 권한만 추가하면 됩니다.</li>
          <li>만든 토큰을 위 칸에 붙여 넣고 연결하기를 누릅니다.</li>
        </ol>
        <p class="hint">이 토큰으로는 저장소 코드를 바꿀 수 없고, Actions 권한으로는 이미 있는 수집 작업(stock-advisor-runner)만 실행합니다. 기기를 잃어버리면 GitHub에서 토큰을 지우면 됩니다.</p>
      </details>
      ${cur ? `<button class="btn btn-ghost btn-danger" type="button" id="forget">이 기기에서 토큰 지우기</button>` : ""}
    </section>`;
  document.getElementById("setup-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const [owner, repo] = String(f.get("repo")).trim().split("/");
    const token = String(f.get("token")).trim();
    if (!owner || !repo || !token) return;
    settings.save({ owner, repo, token });
    forgetModel();
    const start = "#/assets";
    if (location.hash !== start) location.hash = start;
    if (dropMarket()) return;
    if (booting) booting.finally(() => boot()); else boot();
  });
  document.getElementById("forget")?.addEventListener("click", () => {
    settings.clear(); forgetSeen();
    if (dropMarket()) return;
    forgetModel();
    setSync("연결 안 됨", "off");
    renderSetup("토큰을 지웠습니다.");
  });
}

/* ---------- 불러오기 ---------- */
// 상태 점: busy는 깜빡임, off는 연결 안 됨·실패(회색). 연결 상태 문구일 때는 펼칠 상세가 없다.
const setSync = (text, dot = "") => { top.text(text, dot); top.rows([]); };

// 머리글은 네 탭이 하나를 함께 쓴다. 평소에는 수집 시각, 갱신 중에는 실제 단계, 끝나면 결과를 같은 자리에 적는다.
function paintTop() {
  const model = state.model, market = lastPath === "market" ? marketView : null;
  if (!model && !market) return;
  const delayed = model?.boardStale || [], at = market?.snapshot?.asof ?? model?.boardAt;
  const late = market ? market.snapshot.stale_quotes?.length || 0 : delayed.length;
  const changed = lastPath === "assets" && model && +model.boardAt > refreshFrom ? changedHoldings() : 0;
  const seed = state.repo?.boardSeed?.snapshot; // 자산 모델에는 이력 완료시각이 없어 같은 수집분의 원본에서 읽는다
  const shot = market?.snapshot ?? (Date.parse(seed?.asof) === +model.boardAt ? seed : null);
  top.show({
    refresh: lastRefresh, paintedAt: market?.snapshot.asof, reading: !!booting || !!market?.busy,
    late: late ? FAMILY ? "일부 시세 지연" : `시세 ${late}건 지연` : "",
    rest: at ? `${stampText(at)} 수집` : noBoardText(model),
    suffix: changed ? ` · ${changed}종목 바뀜` : "",
    notes: [
      ...(shot ? collectedRows(shot) : [at && `시세 수집 ${stampText(at)}`]),
      !at && model?.boardError,
      model?.head && `판단 기록 ${ago(new Date(model.head.date))}`,
      delayed.length && (FAMILY ? "일부 종목의 시세 날짜가 지연됐습니다." : `지연 종목: ${delayed.map(x => `${x.sym} ${x.date || "가격 없음"}(기준 ${x.expected || "확인 불가"})`).join(", ")}`),
    ],
  });
}

// 새로 불러오기(Runner 수집 요청)는 판단 일지와 시장 화면이 같은 작업 하나를 함께 본다.
// 게시가 확인된 시세판·평가 이력 한 쌍만 지금 보는 모델에 반영한다(판단 기록까지 다시 받지는 않는다).
const ownerRefresh = createPublicationRefresh();
let marketView = null; // 시장 화면이 실제로 그린 수집분 {snapshot, busy, collect}
const top = createTop({
  header: document.querySelector("header.top"),
  ready: () => !ownerRefresh.busy && !document.querySelector(".sheet") &&
    (lastPath === "market" ? !!marketView && !marketView.busy : KEEP.has(lastPath) && !!state.model && !booting),
  start() {
    if (lastPath === "market" && marketView) { marketView.collect(); return; } // 시장은 자기 시세판에서 같은 요청을 시작한다
    resetAssetScenario();
    const cfg = viewerConfig();
    const shown = state.model?.boardAt ? {snapshot:{asof:state.model.boardAt, history_asof:latestPair?.snapshot?.history_asof}} : null;
    // 저장소 기록(판단·장부)을 다시 읽고, 시세판·히트맵은 새 수집을 요청한다.
    boot();
    if (cfg?.token) ownerRefresh.start(cfg, { board: shown })?.catch(() => {
      if (!booting) setSync("갱신 실패 · 기존 데이터 유지", "off");
    });
  },
});
const viewerConfig = () => FAMILY ? shareSettings.load() : settings.load();
let latestPair = null; // 이번 문서에서 확인한 가장 새 수집분. 느린 첫 읽기가 이보다 오래된 것을 덮지 않게 한다.
function applyLatestPair(model, repo) {
  if (latestPair && Date.parse(latestPair.snapshot.asof) > (+model.boardAt || 0)) {
    repo.adoptBoard(latestPair);
    model.worth = latestPair.worth;
    adoptMarketSnapshot(model, latestPair.snapshot, {sharedAssets:FAMILY});
  }
}
if (window.saShell) Object.assign(window.saShell, { ownerRefresh, readBoardPair, report(view) { marketView = view; if (lastPath === "market") paintTop(); } });
ownerRefresh.subscribe(paintRefresh);
let refreshFrom = Infinity, lastRefresh = null; // 기록 읽기가 끝나 머리글을 다시 쓴 뒤에도 진행 중인 갱신을 이어 보인다
function paintRefresh(status, docs, phase) {
  lastRefresh = [status, docs, phase];
  // 새 시세는 게시 확인이나 기록 읽기 중 먼저 끝난 쪽으로 들어온다. 어느 쪽이든 시작 때보다 새 시세일 때만 센다.
  if (phase === "requesting" && !Object.values(status).some(item => item.state === "done")) refreshFrom = +state.model?.boardAt || 0;
  if (status.board?.state === "done") applyPair(docs.board);
  // Market publication can finish before the independent foreground repository read.
  // Apply the validated pair immediately, but only the read can end its pending header.
  paintTop();
}
function applyPair(pair) {
  if (!pair || Date.parse(pair.snapshot.asof) <= Date.parse(latestPair?.snapshot.asof)) return;
  latestPair = pair;
  if (!state.repo || !state.model || Date.parse(pair.snapshot.asof) <= (+state.model.boardAt || 0)) return;
  // Snapshot and history enter the financial model together, at one validated revision.
  state.repo.adoptBoard(pair);
  state.model.worth = pair.worth;
  if (adoptMarketSnapshot(state.model, pair.snapshot, {sharedAssets:FAMILY})) redrawBoard();
}
function redrawBoard() {
  kept.clear();
  if (!booting) paintTop();
  if (lastPath !== currentPath() || !KEEP.has(lastPath)) return;
  // 수집 도중 돌아와 연 상세 창을 닫지 않는다.
  const redraw = () => {
    if (!KEEP.has(currentPath()) || lastPath !== currentPath() || document.querySelector(".sheet")) return;
    const source = sourceOf(document.activeElement?.closest("[data-peek]"));
    route({ keep: true });
    restoreSource(source);
  };
  const sheet = document.querySelector(".sheet");
  if (sheet) sheet.addEventListener("close", redraw, { once: true }); else redraw();
}

let booting = null;
// 금방 끝나는 읽기에서는 로딩 표시가 번쩍이지 않게 CSS가 잠시 뒤에 드러낸다.
const loadingView = text => `<div class="loading">${sealChars(["읽", "는", "중", "…"], "flat", "불러오는 중")}<p class="hint" id="progress">${esc(text)}</p></div>`;
// 가족 보기 연결. 토큰은 개인 보기와 같은 세 저장소 권한이 필요하고(새로 불러오기는 Actions 쓰기),
// 화면에는 주 계좌·비트코인 자산과 시장만 보여 준다. GitHub 권한 자체가 줄어들지는 않는다.
// 연결을 바꾸거나 지우면 이미 읽은 자산도 이 화면에서 비운다.
function forgetModel() {
  Object.assign(state, { repo: null, model: null, strategy: null });
  latestPair = null; lastPath = null; kept.clear();
}
function shareUnavailable(message = "") {
  setSync("공유 데이터 없음", "off");
  const had = !!shareSettings.load();
  view.innerHTML = `<section class="setup"><h1>공유 화면은 아직 준비 중이에요</h1><p class="lede">공유 전용 데이터가 아직 준비되지 않았습니다. 개인용 GitHub 토큰을 입력하거나 다른 사람에게 전달하지 마세요.</p>
    ${message ? note(message) : ""}
    <form id="share-form" autocomplete="off" class="share-form">
      <p class="hint">가족용 토큰을 받았다면 여기에 넣으세요. 이 기기에만 저장됩니다. 토큰에는 stock-advisor·stock-advisor-data 읽기와, 새로 불러오기를 쓰려면 stock-advisor-runner의 Actions 쓰기 권한이 필요합니다.</p>
      <label>가족용 읽기 토큰<input name="share_token" type="password" placeholder="github_pat_…" spellcheck="false" autocapitalize="off" required></label>
      <button class="btn" type="submit">공유 화면 열기</button>
    </form>
    ${had ? `<button class="btn btn-ghost" type="button" id="share-forget">이 기기에서 가족용 토큰 지우기</button>` : ""}</section>`;
  view.querySelector("#share-form").addEventListener("submit", e => {
    e.preventDefault();
    const token = String(new FormData(e.target).get("share_token")).trim();
    if (!token) return;
    shareSettings.save(token);
    document.getElementById("settings-link").hidden = false;
    forgetModel();
    if (location.hash !== "#/assets") location.hash = "#/assets"; // 설정에서 넣어도 연결 뒤에는 자산이 열린다
    if (booting) booting.finally(() => boot()); else boot();
  });
  view.querySelector("#share-forget")?.addEventListener("click", () => {
    shareSettings.clear();
    forgetModel();
    setSync("연결 안 됨", "off");
    shareUnavailable();
  });
}
async function boot() {
  if (booting) return booting;
  const cfg = FAMILY ? shareSettings.load() : settings.load();
  document.body.classList.toggle("no-token", !cfg?.token);
  if (FAMILY && !cfg) { shareUnavailable(); return; }
  if (!cfg?.token) { setSync("연결 안 됨", "off"); renderSetup(); return; }
  const repo = new Repo(cfg);
  state.repo = repo;
  const first = !state.model;
  if (first) view.innerHTML = loadingView("저장소를 읽는 중…");
  if (first && currentPath() === "market") { setTab("sise"); showMarket(true); lastPath = "market"; arrive(null, "market"); } // 시장은 자기 시세를 직접 읽는다
  if (!ownerRefresh.busy) { lastRefresh = null; top.clear(); } // 지난 갱신의 결과를 새 읽기의 결과처럼 남기지 않는다
  top.text("불러오는 중", "busy");
  booting = (async () => {
    try {
      const onProgress = (n, total) => { const el = document.getElementById("progress"); if (el && total) el.textContent = `판단 기록 ${n}/${total}`; };
      // 새로 불러올 때는 이미 펼쳐 둔 만큼 다시 읽는다(바뀐 파일만 받고 나머지는 캐시)
      const todayOnly = !FAMILY && first && currentPath() === "today";
      const count = Math.max(todayOnly ? 1 : FIRST_PAGE, state.model?.shown || 0);
      const assetOnly = FAMILY || first && (ASSET_ROUTES.has(currentPath()) || currentPath() === "market");
      const [model, strategy] = await Promise.all([
        assetOnly ? loadAssetModel(repo, { sharedAssets: FAMILY }) : loadModel(repo, onProgress, count),
        assetOnly ? Promise.resolve(null) : fetchStrategyStatus(),
      ]);
      if (state.repo !== repo || (window.saFamily && !cfg.share)) return; // connection revoked/replaced while awaiting data
      if (todayOnly) model.summaryOnly = true;
      // 가족 자산의 계좌 허용 목록은 loadAssetModel에서 적용한다.
      applyLatestPair(model, repo);
      Object.assign(state, { model, strategy, loadedAt: Date.now() });
      kept.clear();
      if (first || lastPath !== "settings") route({ keep: !first });
      if (model.light || model.summaryOnly) whenIdle(() => { if (state.model === model) completeModel().catch(() => {}); });
    } catch (e) {
      if (state.repo !== repo || (window.saFamily && !cfg.share)) return;
      // Failed refresh must not leave a prior model available as current data via hash navigation.
      Object.assign(state, {model:null,strategy:null});
      setSync("연결 실패", "off");
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        if (FAMILY) shareUnavailable(e.status === 404 ? "저장소를 찾을 수 없어요. 토큰의 저장소 권한을 확인해 주세요." : "가족용 토큰으로 저장소를 읽지 못했어요. 토큰을 다시 확인해 주세요."); else renderSetup(e.message);
      }
      else {
        view.innerHTML = `${note(e?.message || String(e))}<button class="btn" type="button" id="retry">다시 시도</button>`;
        document.getElementById("retry").addEventListener("click", boot);
      }
    } finally {
      booting = null;
      if (state.model) paintTop();
    }
  })();
  return booting;
}

// 첫 화면은 가볍게 열고, 그린 뒤에 최근 판단까지 뒤에서 이어 읽는다. 그래서 다른 탭이 로딩 화면 없이 열린다.
// 읽는 동안 화면은 건드리지 않고, 그사이 새 수집이 있었을 때만 지금 화면을 다시 그린다.
let completing = null;
// 화면이 켜져 있고 브라우저가 한가할 때만 시작한다. 꺼져 있으면 다시 켤 때까지 미루고, 데이터 절약 모드면 누를 때 읽는다.
function whenIdle(start) {
  if (navigator.connection?.saveData) return;
  const ready = () => {
    if (document.visibilityState === "visible") { start(); return; }
    document.addEventListener("visibilitychange", () => whenIdle(start), { once: true });
  };
  if (window.requestIdleCallback) requestIdleCallback(ready, { timeout: 4000 });
  else setTimeout(ready, 1200); // 유휴 신호가 없는 브라우저
}
function completeModel() {
  if (FAMILY) return Promise.resolve();
  // 수동 다시 읽기는 시작한 순간부터 연결의 소유권을 갖는다.
  if (booting) return booting;
  if (!state.model?.light && !state.model?.summaryOnly) return Promise.resolve();
  if (completing) return completing;
  const old = state.model, source = state.repo, cfg = settings.load();
  if (!cfg?.token) return Promise.resolve();
  const repo = new Repo(cfg);
  const current = () => state.model === old && state.repo === source && !window.saFamily;
  const onProgress = (n, total) => {
    if (!current()) return;
    const el = document.getElementById("progress");
    if (el && total) el.textContent = `판단 기록 ${n}/${total}`;
  };
  completing = Promise.all([loadModel(repo, onProgress, FIRST_PAGE), state.strategy ?? fetchStrategyStatus()]).then(([model, strategy]) => {
    if (!current()) return; // 더 최근의 읽기나 연결에 덮어쓰지 않는다
    applyLatestPair(model, repo);
    const same = model.head.sha === old.head.sha && +model.boardAt === +old.boardAt && model.worth?.t?.at(-1) === old.worth?.t?.at(-1);
    Object.assign(state, { repo, model, strategy });
    if (!booting) paintTop();
    if (same) kept.forEach(k => { k.model = model; }); else kept.clear();
    if (!same && KEEP.has(currentPath()) && lastPath === currentPath()) route({ keep: true });
  }).catch(e => {
    if (!current()) return;
    if (view.querySelector(".loading")) { // 기다리던 화면이 있으면 실패를 알린다(권한 문제는 처음 불러올 때와 같이 연결 화면으로)
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) { Object.assign(state, { model: null, strategy: null }); setSync("연결 실패", "off"); renderSetup(e.message); throw e; }
      view.innerHTML = `${note(e?.message || String(e))}<button class="btn" type="button" id="retry">다시 시도</button>`;
      document.getElementById("retry").addEventListener("click", () => route());
    }
    throw e;
  }).finally(() => { completing = null; });
  return completing;
}

/* ---------- 새 버전 확인 ---------- */

bindNavigation(currentPath);
if (!FAMILY) bindPeek(completeModel);
window.addEventListener("hashchange", () => state.model || currentPath() === "market" || currentPath() === "settings" ? route() : boot());
document.getElementById("settings-link").innerHTML = icon("gear");
document.addEventListener("visibilitychange", () => {
  // 오래 켜 두었다 다시 열면 새 커밋을 확인
  if (document.visibilityState === "visible" && state.model && Date.now() - state.loadedAt > 10 * 60 * 1000) boot();
});
boot();
