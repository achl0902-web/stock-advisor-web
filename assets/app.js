// 판단 일지: 연결·불러오기·화면 이동. 화면은 view-*.js, 데이터 모델은 store.js, 공통 조각은 ui.js.
import { Repo, ApiError, settings, shareSettings, fetchStrategyStatus } from "./data.js";
import "./update.js";
import { state, loadModel, loadAssetModel, FIRST_PAGE } from "./store.js";
import { view, esc, ago, icon, sealChars, note } from "./ui.js";
import { renderRuns, renderScore, renderRun } from "./view-log.js";
import { renderToday } from "./view-today.js";
import { renderAccounts, renderLevels, renderEtf, resetAssetScenario } from "./view-assets.js";
import { renderDrawdown } from "./view-drawdown.js";

const DEFAULT_REPO = "achl0902-web/stock-advisor";
const syncEl = document.getElementById("sync");

// 주소(#/탭/갈래) → [아래 탭, 그리는 함수]. 예전 주소(#/runs·#/score·#/accounts·#/etf·#/assets/levels·#/assets/etf)도 받는다. 빈 주소는 홈(index.html)으로 넘긴다.
const ROUTES = {
  "today": ["today", renderToday],
  "log": ["log", renderRuns, "narrow"], "log/score": ["log", renderScore, "narrow"],
  "market/levels": ["sise", renderLevels], "market/etf": ["sise", renderEtf], "market/drawdown": ["sise", renderDrawdown],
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
const scrolls = new Map(); // 목록에서 상세로 갔다 돌아오면 보던 자리로
let lastPath = null;
// 가족 보기(nav.js가 정한다): 자산 화면만. 기록·설정으로 이동할 수 없게 한다.
const FAMILY = !!window.saFamily;
if (FAMILY) {
  const b = document.querySelector(".brand");
  b.textContent = "우리 자산";
  b.href = "#/assets";
  document.title = "우리 자산";
  document.getElementById("settings-link").remove();
}

function route({ keep = false } = {}) {
  let path = currentPath();
  document.documentElement.classList.remove("has-period-dock"); // 자산 화면이 다시 그릴 때만 기간 칩 줄을 붙인다
  if (path === "") { location.replace("#/assets"); return; }
  // 없어진 DC·코인 상세 주소는 단일 통합 자산 화면으로 보낸다.
  if (["assets/pension", "assets/crypto", "assets/long"].includes(path)) { history.replaceState(null, "", "#/assets"); path = "assets"; }
  if (FAMILY && path !== "assets") { history.replaceState(null, "", "#/assets"); path = "assets"; }
  // 자산만 보고 들어온 경우 판단 기록은 읽지 않았다. 기록을 열 때 처음 한 번만 전체 모델로 바꾼다.
  if (state.model?.light && path !== "settings" && !ASSET_ROUTES.has(path)) {
    state.model = null;
    // 다른 갱신이 진행 중이면 완료 후 전환한다. 그렇지 않으면 경량 모델을 다시 불러올 수 있다.
    if (booting) booting.finally(() => {
      if (currentPath() !== "settings" && !ASSET_ROUTES.has(currentPath()) && (!state.model || state.model.light)) {
        state.model = null;
        boot();
      }
    });
    else boot();
    return;
  }
  // 오늘 첫 진입은 최신 판단 한 건만 읽는다. 기록을 열 때만 최근 20건으로 확장한다.
  if (state.model?.summaryOnly && /^(log(?:\/|$)|runs$|score$|run\/)/.test(path)) {
    state.model = null;
    if (booting) booting.finally(() => boot());
    else boot();
    return;
  }
  if (lastPath != null) scrolls.set(lastPath, scrollY);
  const y = keep ? scrollY : (lastPath?.startsWith("run/") && scrolls.get(path)) || 0;
  lastPath = path;
  if (path === "settings") { setTab(null); document.body.classList.add("narrow"); renderSetup(); scrollTo(0, 0); return; }
  if (!state.model) return;
  const [tab, render, width] = path.startsWith("run/") ? ["log", () => renderRun(decodeURIComponent(path.slice(4)))]
    : path.startsWith("log/search/") ? ["log", () => renderRuns(decodeURIComponent(path.slice("log/search/".length))), "narrow"]
    : path.startsWith("market/levels/") ? ["sise", () => renderLevels(decodeURIComponent(path.slice("market/levels/".length)))]
    : ROUTES[path] || ROUTES.log;
  const draw = () => {
    setTab(tab);
    document.body.classList.toggle("narrow", !!width); // 목록 화면은 넓은 모니터에서도 읽기 좋은 폭으로
    try { Promise.resolve(render()).catch(fail); } catch (e) { fail(e); }
    scrollTo(0, y);
  };
  // 화면이 바뀔 때 짧게 겹쳐 넘긴다(지원하는 브라우저, 움직임 줄이기를 켜지 않았을 때만)
  if (!keep && document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(draw);
  else draw();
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
          <li>Repository access에서 <b>Only select repositories</b>를 고르고 stock-advisor 하나만 넣습니다.</li>
          <li>Repository permissions에서 <b>Contents: Read-only</b>를 켭니다. 시세 탭에서 새로 수집하려면 <b>Actions: Read and write</b>도 켭니다. Metadata 읽기는 자동으로 붙습니다.</li>
          <li>만든 토큰을 위 칸에 붙여 넣고 연결하기를 누릅니다.</li>
        </ol>
        <p class="hint">이 토큰으로는 저장소 코드를 바꿀 수 없고, Actions 권한으로는 이미 있는 수집 작업만 실행합니다. 기기를 잃어버리면 GitHub에서 토큰을 지우면 됩니다.</p>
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
    Object.assign(state,{repo:null,model:null,strategy:null});
    lastPath = null;
    const start = "#/assets";
    if (location.hash !== start) location.hash = start;
    if (booting) booting.finally(() => boot()); else boot();
  });
  document.getElementById("forget")?.addEventListener("click", () => {
    settings.clear();
    Object.assign(state, { repo: null, model: null, strategy: null });
    setSync("연결 안 됨", "off");
    renderSetup("토큰을 지웠습니다.");
  });
}

/* ---------- 불러오기 ---------- */
// 상태 점: busy는 깜빡임, off는 연결 안 됨·실패(회색)
function setSync(text, dot = "") {
  syncEl.innerHTML = `<i class="${dot}"></i>${esc(text)}`;
}

let booting = null;
function shareUnavailable(message = "") {
  // 개인 저장소 토큰 대신 가족 기기용 읽기 전용 토큰을 받는다. 가족 보기는 주 계좌·비트코인 자산과 시장만 보여 준다.
  setSync("공유 데이터 없음", "off");
  const had = !!shareSettings.load();
  view.innerHTML = `<section class="setup"><h1>공유 화면은 아직 준비 중이에요</h1><p class="lede">공유 전용 데이터가 아직 준비되지 않았습니다. 개인용 GitHub 토큰을 입력하거나 다른 사람에게 전달하지 마세요.</p>
    ${message ? note(message) : ""}
    <form id="share-form" autocomplete="off" class="share-form">
      <p class="hint">가족용 읽기 토큰을 받았다면 여기에 넣으세요. 이 토큰은 <b>승인된 자산과 시장을 담은 공유 저장소</b>만 읽고, 이 기기에만 저장됩니다.</p>
      <label>가족용 읽기 토큰<input name="share_token" type="password" placeholder="github_pat_…" spellcheck="false" autocapitalize="off" required></label>
      <button class="btn" type="submit">공유 화면 열기</button>
    </form>
    ${had ? `<button class="btn btn-ghost" type="button" id="share-forget">이 기기에서 가족용 토큰 지우기</button>` : ""}</section>`;
  view.querySelector("#share-form").addEventListener("submit", e => {
    e.preventDefault();
    const token = String(new FormData(e.target).get("share_token")).trim();
    if (!token) return;
    shareSettings.save(token);
    boot();
  });
  view.querySelector("#share-forget")?.addEventListener("click", () => { shareSettings.clear(); shareUnavailable(); });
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
  if (first) view.innerHTML = `<div class="loading">${sealChars(["읽", "는", "중", "…"], "flat", "불러오는 중")}<p class="hint" id="progress">저장소를 읽는 중…</p></div>`;
  setSync("불러오는 중", "busy");
  booting = (async () => {
    try {
      const onProgress = (n, total) => { const el = document.getElementById("progress"); if (el && total) el.textContent = `판단 기록 ${n}/${total}`; };
      // 새로 불러올 때는 이미 펼쳐 둔 만큼 다시 읽는다(바뀐 파일만 받고 나머지는 캐시)
      const todayOnly = !FAMILY && currentPath() === "today";
      const count = Math.max(todayOnly ? 1 : FIRST_PAGE, state.model?.shown || 0);
      const assetOnly = FAMILY || ASSET_ROUTES.has(currentPath());
      const [model, strategy] = await Promise.all([
        assetOnly ? loadAssetModel(repo, { sharedAssets: FAMILY }) : loadModel(repo, onProgress, count),
        assetOnly ? Promise.resolve(null) : fetchStrategyStatus(),
      ]);
      if (state.repo !== repo || (window.saFamily && !cfg.share)) return; // connection revoked/replaced while awaiting data
      if (todayOnly) model.summaryOnly = true;
      // 가족 자산의 계좌 허용 목록은 loadAssetModel에서 적용한다.
      Object.assign(state, { model, strategy, loadedAt: Date.now() });
      const at = new Date(model.head.date);
      const delayed = model.boardStale || [];
      setSync(delayed.length ? (FAMILY ? "일부 시세 지연" : `시세 ${delayed.length}건 지연`) : `${ago(at)} 기록 갱신`);
      syncEl.title = delayed.length
        ? FAMILY ? "일부 시세 날짜가 지연됐습니다. 저장소 기록 갱신과 별개입니다."
          : `미갱신 종목: ${delayed.map(x => `${x.sym} ${x.date || "가격 없음"} (기준 ${x.expected || "확인 불가"})`).join(", ")}. 저장소 기록은 별도로 갱신됩니다.`
        : `저장소 기록 갱신(시세 수집과 별도): ${model.head.message} (${at.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })})`;
      if (first || lastPath !== "settings") route({ keep: !first });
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
    } finally { booting = null; }
  })();
  return booting;
}

/* ---------- 새 버전 확인 ---------- */

window.addEventListener("hashchange", () => state.model || (!FAMILY && currentPath() === "settings") ? route() : boot());
document.getElementById("refresh").innerHTML = icon("refresh");
document.getElementById("refresh").addEventListener("click", () => { resetAssetScenario(); boot(); });
if (!FAMILY) document.getElementById("settings-link").innerHTML = icon("gear");
document.addEventListener("visibilitychange", () => {
  // 오래 켜 두었다 다시 열면 새 커밋을 확인
  if (document.visibilityState === "visible" && state.model && Date.now() - state.loadedAt > 10 * 60 * 1000) boot();
});
boot();
