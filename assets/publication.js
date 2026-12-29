// 시세판·평가손익·히트맵 데이터와 새 수집 요청.
// 데이터는 비공개 stock-advisor-data(board-data·market-heatmap·market-calendar 브랜치)에서 읽고, 새 수집은 공개
// stock-advisor-runner의 publish.yml을 실행한다. 둘 다 기존 연결 토큰 하나로 한다(토큰에 세 저장소 선택).
export const SOURCE = "achl0902-web/stock-advisor";
export const DATA = SOURCE + "-data";
export const RUNNER = SOURCE + "-runner";
export const BOARD_BRANCH = "board-data";
export const HEAT_BRANCH = "market-heatmap";
export const HEAT_FILES = { KR: "heatmap-kr.json", US: "heatmap-us.json" };
export const CALENDAR_BRANCH = "market-calendar";
const WATCH_FILE = "etf_watch.json?ref=disclosure-watch"; // 공시 감시 상태(stock-advisor-runner disclosures.yml)
export const CALENDAR_STALE_MS = 36 * 3_600_000; // Runner는 하루 두 번 게시한다: 한 번 놓치고 지연돼도 넘지 않는 선
const WORKFLOW = `/repos/${RUNNER}/actions/workflows/publish.yml`;
const RAW = "application/vnd.github.raw+json";
const GIT_SHA = /^[0-9a-f]{40}$/;
const LABEL = { board: "시세판·평가손익", KR: "국내 히트맵", US: "미국 히트맵" };
const nap = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = text => new Error(text);
const at = x => Date.parse(x);
const record = x => x && typeof x === "object" && !Array.isArray(x);

export const viewKind = () => globalThis.window?.saFamily ? "family" : "owner";
// 지금 이 보기의 연결 토큰. 보기나 토큰이 바뀌면 진행 중인 작업은 결과를 버린다.
function currentToken(kind) {
  if (kind !== viewKind()) return null;
  try {
    const v = JSON.parse(localStorage.getItem(kind === "family" ? "sa:share" : "sa:settings") || "null");
    return kind === "family" || `${v?.owner}/${v?.repo}` === SOURCE ? v?.token ?? null : null;
  } catch { return null; }
}
const ensure = (token, kind) => { if (currentToken(kind) !== token) throw fail("연결이 바뀌었어요."); };

// 데이터 저장소의 정해진 읽기 경로와 Runner 실행 조회·요청만 보낸다.
const ALLOWED = [
  new RegExp(`^/repos/${DATA}/(?:branches/(?:${BOARD_BRANCH}|${HEAT_BRANCH}|${CALENDAR_BRANCH})|git/(?:trees|blobs)/[0-9a-f]{40}|git/trees/${BOARD_BRANCH}|contents/heatmap-(?:kr|us)\\.json\\?ref=${HEAT_BRANCH}|contents/etf_watch\\.json\\?ref=disclosure-watch)$`),
  new RegExp(`^${WORKFLOW}(?:/dispatches|/runs\\?per_page=10)?$`),
  new RegExp(`^/repos/${RUNNER}/actions/runs/\\d+(?:/jobs)?$`),
];
export async function send(token, path, { method = "GET", accept = "application/vnd.github+json", body, signal = AbortSignal.timeout(12_000), kind = viewKind() } = {}) {
  if (!ALLOWED.some(re => re.test(path))) throw fail("허용하지 않은 GitHub 경로예요.");
  ensure(token, kind);
  let response;
  try {
    response = await fetch("https://api.github.com" + path, {
      method, body, signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { Authorization: `Bearer ${token}`, Accept: accept,
        ...(body ? { "Content-Type": "application/json", "X-GitHub-Api-Version": "2026-03-10" } : {}) },
    });
  } catch { throw fail("GitHub에 연결하지 못했어요. 인터넷 연결을 확인해 주세요."); }
  ensure(token, kind);
  if (!response.ok) {
    if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0"))
      throw fail("GitHub 요청 한도에 걸렸어요.");
    if ([401, 403, 404].includes(response.status))
      throw fail(method === "POST" ? "수집 요청을 보내지 못했어요. 토큰에 stock-advisor-runner의 Actions 쓰기 권한이 있는지 확인해 주세요."
        : "시세 데이터를 읽지 못했어요. 토큰에 stock-advisor-data 읽기 권한이 있는지 확인해 주세요.");
    throw fail(`GitHub 응답 오류 (${response.status})`);
  }
  try { return response.status === 204 ? null : await (accept === RAW ? response.text() : response.json()); }
  catch { throw fail("GitHub 응답 형식이 올바르지 않아요."); }
}

// 시세와 평가 이력은 같은 수집분일 때만 함께 쓴다. 지연 종목(stale_quotes)은 거부하지 않고 화면에서 경고한다.
export function validateBoard(snapshot, worth) {
  const collected = at(snapshot?.asof), completed = at(snapshot?.history_asof), valued = at(worth?.asof);
  return Number.isFinite(collected) && completed >= collected && at(snapshot.history_source_asof) === collected &&
    snapshot.quality === "ok" && Array.isArray(snapshot.errors) && !snapshot.errors.length &&
    Array.isArray(snapshot.stale_quotes) &&
    valued >= Math.floor(collected / 60_000) * 60_000 && valued <= completed &&
    Array.isArray(worth?.missing) && !worth.missing.length && Array.isArray(worth.t) && !!worth.t.length && record(worth.v);
}
const indexIds = { KR: ["kospi200", "kosdaq150"], US: ["sp500", "nasdaq100"] };
function validHeat(wire, market) {
  return wire?.schema === 3 && wire.market === market && Number.isFinite(at(wire.collected_at)) &&
    /^\d{4}-\d{2}-\d{2}$/.test(wire.trade_date) && ["open", "closed"].includes(wire.session) &&
    indexIds[market].every(id => {
      const members = wire?.indexes?.[id]?.members;
      return Array.isArray(members) && !!members.length && members.every(sid => {
        const security = wire?.securities?.[sid];
        return typeof security?.sym === "string" && !!security.sym && typeof security?.name === "string" && !!security.name;
      });
    });
}

const getHead = async (req, branch) => {
  const sha = (await req(`/repos/${DATA}/branches/${branch}`))?.commit?.sha;
  if (!GIT_SHA.test(sha ?? "")) throw fail("게시 브랜치를 확인하지 못했어요.");
  return sha;
};
const getTree = async (req, sha) => {
  const doc = await req(`/repos/${DATA}/git/trees/${sha}`);
  if (doc?.truncated || !Array.isArray(doc?.tree)) throw fail("게시 파일 목록을 확인하지 못했어요.");
  return doc.tree;
};
// 브랜치 이름으로 물으면 목록과 그 커밋 sha가 함께 온다(브랜치 확인 → 목록의 두 왕복이 하나가 된다).
const getBranchTree = async (req, branch) => {
  const doc = await req(`/repos/${DATA}/git/trees/${branch}`);
  if (!GIT_SHA.test(doc?.sha ?? "") || doc.truncated || !Array.isArray(doc.tree)) throw fail("게시 파일 목록을 확인하지 못했어요.");
  return { head: doc.sha, files: doc.tree };
};
const entry = (files, name) => files.find(x => x?.type === "blob" && x.path === name && GIT_SHA.test(x.sha));
const unpack = async (req, f) => {
  if (!f) throw fail("필수 게시 파일이 없어요.");
  try { return JSON.parse(await req(`/repos/${DATA}/git/blobs/${f.sha}`, RAW)); }
  catch { throw fail("필수 게시 파일을 읽지 못했어요."); }
};
// 게시 커밋이 같으면 내용도 같다. 같은 연결이 같은 커밋을 다시 물으면 마지막 한 쌍을 메모리에서 쓴다(읽는 중이면 함께 기다린다).
let last = null;
function loadBoard(token, kind, head, files) {
  const req = reader(token, kind), link = `${kind} ${token}`;
  if (last?.head !== head || last.link !== link) {
    const entry = last = { head, link, pair: readPair(req, head, files) };
    entry.pair.catch(() => { if (last === entry) last = null; });
  }
  return last.pair;
}
async function readPair(req, head, files) {
  files ??= await getTree(req, head);
  const [snapshot, worth] = await Promise.all(["market--snapshot.json", "networth--history.json"].map(n => unpack(req, entry(files, n))));
  if (!validateBoard(snapshot, worth)) throw fail("시세판과 평가손익의 기준 시각 또는 품질이 일치하지 않아요.");
  return { head, files, snapshot, worth };
}
async function loadHeat(req, files, market) {
  const wire = await unpack(req, entry(files, HEAT_FILES[market]));
  if (!validHeat(wire, market)) throw fail(`${LABEL[market]} 게시 형식이 올바르지 않아요.`);
  return wire;
}
const reader = (token, kind) => (path, accept) => send(token, path, { accept, kind });

// 시장 일정: Runner가 market-calendar에 events.json·manifest.json을 한 커밋으로 게시한다.
// 개인 보기만 읽는다(가족 보기에는 일정 패널이 없고, 그 경계는 그대로 둔다).
export function validCalendar(events, manifest) {
  return manifest?.schema === 1 && GIT_SHA.test(manifest.approved_source_sha ?? "") && GIT_SHA.test(manifest.data_sha ?? "") &&
    Number.isFinite(at(manifest.published_at)) && Number.isFinite(at(events?.asof)) && manifest.events_asof === events.asof &&
    Array.isArray(events.items) && Array.isArray(events.errors) && record(events.sources) &&
    events.items.every(x => record(x) && typeof x.date === "string" && typeof x.title === "string");
}
export async function readCalendar(token, { kind = viewKind(), now = Date.now() } = {}) {
  if (kind === "family") throw fail("가족 보기에서는 시장 일정을 읽지 않아요.");
  const req = reader(token, kind);
  const files = await getTree(req, await getHead(req, CALENDAR_BRANCH));
  const [events, manifest] = await Promise.all(["events.json", "manifest.json"].map(n => unpack(req, entry(files, n))));
  if (!validCalendar(events, manifest)) throw fail("시장 일정 게시 형식이 올바르지 않아요.");
  return { ...events, publication: { published_at: manifest.published_at, stale: now - at(manifest.published_at) > CALENDAR_STALE_MS } };
}
// 공시 감시가 마지막으로 돈 시각. 못 읽으면 null이고, 화면은 멈췄다고도 돌고 있다고도 말하지 않는다.
export async function readWatchedAt(token, kind = viewKind()) {
  if (kind === "family") return null;
  try { return JSON.parse(await reader(token, kind)(`/repos/${DATA}/contents/${WATCH_FILE}`, RAW))?.checked_at || null; }
  catch { return null; }
}
const kstTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
export function calendarNotice(doc) {
  const p = doc?.publication;
  if (p?.stale) return `시장 일정이 36시간 넘게 갱신되지 않았습니다 · 마지막 게시 ${kstTime.format(new Date(p.published_at))}`;
  return "";
}

// 시세판과 평가 이력 한 쌍. head를 주면 그 커밋에서만 읽는다. 가족 보기는 공유 계좌만 남긴다.
export async function readBoardPair(token, head, kind = viewKind()) {
  const latest = head ? { head } : await getBranchTree(reader(token, kind), BOARD_BRANCH);
  const pair = await loadBoard(token, kind, latest.head, latest.files);
  return kind === "family" ? familyBoardPair(pair) : pair;
}

// 시세판과 같은 커밋에 게시된 다른 파일(일봉 등) 하나.
export const readBoardFile = (token, pair, name, kind = viewKind()) => unpack(reader(token, kind), entry(pair.files, name));

const sharedAccounts = new Set(["main", "crypto"]);
const accountOnly = v => Object.fromEntries(Object.entries(v || {}).filter(([id]) => sharedAccounts.has(id)));
export function familyBoardPair(pair) {
  const source = pair.snapshot;
  const visible = item => sharedAccounts.has(item?.account ?? item?.account_id ?? item?.account_key);
  // 공유하지 않는 계좌에만 있는 종목은 이름째 뺀다. 계좌 칸만 지우면 '관심가 대기' 종목으로 보인다.
  const privateOnly = x => x.accounts?.length && !x.accounts.some(visible);
  const snapshot = { ...source, plan_lines: {}, watch: source.watch?.filter(x => !privateOnly(x)).map(x => ({ ...x,
    accounts: (x.accounts || []).filter(visible), orders: (x.orders || []).filter(visible),
    fills: (x.fills || []).filter(visible), levels: (x.levels || []).filter(visible), lines: (x.lines || []).filter(visible),
  })) };
  const worth = { ...pair.worth };
  for (const k of ["v", "pos", "f", "labels", "historical_accounts", "events", "realized", "realized_usd", "income", "income_usd", "trades", "estimated", "breakdown_complete"])
    if (record(worth[k])) worth[k] = accountOnly(worth[k]);
  if (worth.lifecycle?.accounts) worth.lifecycle = { ...worth.lifecycle, accounts: accountOnly(worth.lifecycle.accounts) };
  const symbols = new Set(Object.values(worth.pos || {}).flatMap(rows => (rows || []).flatMap(row => Object.keys(row?.[1] || {}))));
  const symbolsOnly = obj => Object.fromEntries(Object.entries(obj || {}).filter(([code]) => symbols.has(code)));
  if (record(worth.cur)) worth.cur = symbolsOnly(worth.cur);
  if (record(worth.px)) worth.px = symbolsOnly(worth.px);
  if (record(worth.div)) worth.div = symbolsOnly(worth.div);
  if (record(worth.price_basis?.px)) worth.price_basis = { ...worth.price_basis, px: symbolsOnly(worth.price_basis.px) };
  return { ...pair, snapshot, worth };
}

function statusFor(key, state, detail) {
  const text = state === "pending" ? `${LABEL[key]} 갱신 중`
    : state === "done" ? `${LABEL[key]} 갱신 완료`
    : `${LABEL[key]}: ${detail} 기존 데이터를 유지합니다.`;
  return { state, text };
}

// 보통 1분 안에 끝난다. 처음 2분은 2.5초, 그 뒤 Runner 작업 제한(12분)과 대기열을 넘길 때까지 15초 간격으로 확인한다.
const FAST = 48, SLOW = 100;
const pause = i => i === 0 ? 1200 : i < FAST ? 2500 : 15_000;
const ACTIVE = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);

// 새로 불러오기: 수집 요청 한 번(target=refresh) 뒤 시세판·국내·미국 게시를 각각 확인한다.
// 다른 기기·GitHub 화면에서 시작한 refresh가 진행 중이면 새로 요청하지 않고 그 실행에 합류한다.
// 작업 성공은 게시 증거가 아니며, 실패하거나 차례를 기다리는 중이어도 요청을 반복하지 않는다.
// 예외: GitHub이 접수만 하고 작업을 하나도 만들지 않은 요청(평소 1초 안에 생긴다)은 시작되지 않으므로 다시 보낸다.
const STUCK = 5, RESEND = 2; // 요청 뒤 다섯 번째 확인(약 12초)부터, 최대 두 번
export function createPublicationRefresh({ sleep = nap, attempts = FAST + SLOW, kind = viewKind() } = {}) {
  const listeners = new Set();
  let pending = null, status = {}, docs = {}, phase = null;
  const notify = () => {
    for (const cb of listeners) { try { cb(status, docs, phase); } catch { /* 한 화면의 오류가 확인을 멈추지 않는다 */ } }
  };
  const emit = (key, state, detail, document = null) => {
    status = { ...status, [key]: statusFor(key, state, detail) };
    if (document) docs = { ...docs, [key]: document };
    notify();
  };
  function subscribe(cb) {
    listeners.add(cb);
    if (Object.keys(status).length) cb(status, docs, phase);
    return () => listeners.delete(cb);
  }
  async function run(token, shown) {
    phase = "requesting";
    const keys = Object.keys(LABEL);
    for (const key of keys) emit(key, "pending");
    const req = reader(token, kind);
    const boardHead = getHead(req, BOARD_BRANCH);
    const heatHead = getHead(req, HEAT_BRANCH);
    const heatFiles = heatHead.then(head => getTree(req, head));
    const ready = await Promise.allSettled([
      boardHead.then(async head => ({ head, publication: await loadBoard(token, kind, head) })),
      ...Object.keys(HEAT_FILES).map(m => Promise.all([heatHead, heatFiles]).then(async ([head, files]) => ({ head, files, publication: await loadHeat(req, files, m) }))),
    ]);
    const base = Object.fromEntries(keys.map((k, i) => [k, ready[i].value]));
    keys.filter(k => !base[k]).forEach(k => emit(k, "failed", "기존 게시를 확인하지 못했어요."));
    const next = new Set(keys.filter(k => base[k]));
    if (!next.size) return;
    // 실행 목록을 못 읽으면 합류 없이 요청한다(같은 그룹이라 Runner에서 차례로 실행된다).
    const running = await send(token, WORKFLOW + "/runs?per_page=10", { kind, signal: AbortSignal.timeout(5000) })
      .then(list => list?.workflow_runs?.find(r => ACTIVE.has(r.status) && r.display_title === "publish refresh")?.id)
      .catch(() => null);
    const request = async () => (await send(token, WORKFLOW + "/dispatches", { kind, method: "POST", body: JSON.stringify({ ref: "main", inputs: { target: "refresh" } }) }))?.workflow_run_id;
    let id = running, sentAt = 0, resent = 0;
    if (!running) {
      try {
        id = await request();
      } catch (error) {
        for (const k of next) emit(k, "failed", error.message);
        return;
      }
    }
    // A dispatch reply (often 204) or a joined job is not evidence of execution.
    // The next confirmed milestone is a newer, validated data publication.
    phase = "waiting";
    notify();
    const runConclusion = async i => {
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      try {
        const r = await send(token, `/repos/${RUNNER}/actions/runs/${id}`, { signal: AbortSignal.timeout(3000), kind });
        if (r?.id === id && r.status === "queued" && resent < RESEND && i - sentAt >= STUCK) {
          const jobs = await send(token, `/repos/${RUNNER}/actions/runs/${id}/jobs`, { signal: AbortSignal.timeout(3000), kind });
          if (jobs?.total_count === 0) {
            resent++; sentAt = i; // 응답을 못 받아도 센다: 요청이 끝없이 늘지 않는다
            id = await request();
          }
          return null;
        }
        return r?.id === id && r.status === "completed" ? r.conclusion : null;
      } catch { return null; }
    };
    const seen = { board: base.board?.head, heat: base.KR?.head ?? base.US?.head };
    const newest = (k, field) => Math.max(at(base[k].publication.snapshot?.[field] ?? base[k].publication[field]),
      at((shown[k] ?? docs[k])?.snapshot?.[field] ?? (shown[k] ?? docs[k])?.[field]) || 0);
    const observe = async group => {
      const pendingKeys = (group === "board" ? ["board"] : ["KR", "US"]).filter(k => next.has(k));
      if (!pendingKeys.length) return;
      const head = await getHead(req, group === "board" ? BOARD_BRANCH : HEAT_BRANCH);
      if (head === seen[group]) return;
      if (group === "board") {
        const b = await loadBoard(token, kind, head);
        // 이력만 바뀐 커밋은 새 시세가 아니다.
        if (at(b.snapshot.asof) > newest("board", "asof") && at(b.snapshot.history_asof) > newest("board", "history_asof")) {
          next.delete("board");
          emit("board", "done", null, kind === "family" ? familyBoardPair(b) : b);
        }
      } else {
        const files = await getTree(req, head);
        const read = await Promise.allSettled(pendingKeys.map(async k => {
          const sha = entry(files, HEAT_FILES[k])?.sha;
          if (!sha || sha === entry(base[k].files, HEAT_FILES[k])?.sha) return; // 다른 시장만 바뀐 커밋
          const w = await loadHeat(req, files, k);
          if (at(w.collected_at) > newest(k, "collected_at") && w.trade_date >= base[k].publication.trade_date) {
            next.delete(k);
            emit(k, "done", null, w);
          }
        }));
        if (read.some(r => r.status === "rejected")) return; // 일시적 읽기 실패: 다음 확인에서 같은 커밋을 다시 읽는다
      }
      seen[group] = head;
    };
    let conclusion = null, error = null;
    for (let i = 0; next.size && i < attempts; i++) {
      await sleep(pause(i));
      try { ensure(token, kind); } catch (e) { error = e.message; break; }
      // 작업이 끝난 직후에도 한 번 더 게시를 확인한다.
      await Promise.allSettled([observe("board"), observe("heat")]);
      if (!next.size || conclusion) break;
      if (i % 2 === 0 || i >= FAST) conclusion = await runConclusion(i);
    }
    for (const k of next) emit(k, "failed", error ?? (conclusion
      ? "수집이 끝났지만 이 항목의 새 게시는 없어요(장 마감 뒤 이미 게시됐거나 수집 보류)."
      : "이 항목의 새 게시를 아직 확인하지 못했어요."));
  }
  // shown: 화면이 이미 보여 주는 가장 최근 자료({board:{snapshot}, KR, US}). 이보다 새 게시만 완료로 본다.
  function start(config, shown = {}) {
    const token = currentToken(kind);
    if (!token || token !== config?.token) return null;
    pending ??= run(token, shown).finally(() => { pending = null; });
    return pending;
  }
  return { start, subscribe, get busy() { return !!pending; } };
}
