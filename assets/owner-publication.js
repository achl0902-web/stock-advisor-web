// Opt-in owner publication. Only the fixed data read endpoints and the single
// bundled workflow are reachable with this separate credential.
const SOURCE = "achl0902-web/stock-advisor";
export const OWNER_DATA = SOURCE + "-data";
export const OWNER_EXECUTOR = SOURCE + "-runner";
const DATA = "/repos/" + OWNER_DATA;
const RUNNER = "/repos/" + OWNER_EXECUTOR;
const WORKFLOW = RUNNER + "/actions/workflows/board.yml";
const KEY = "sa:owner-publication-token";
const RAW = "application/vnd.github.raw+json";
const PAT = /^github_pat_[A-Za-z0-9_]{30,250}$/;
const GIT_SHA = /^[0-9a-f]{40}$/;
const FIELDS = { board: "board-data", heat: "market-heatmap" };
const HEAT = { KR: "heatmap-kr.json", US: "heatmap-us.json" };
const LABEL = { board:"시세판·평가손익", KR:"국내 히트맵", US:"미국 히트맵" };
const nap = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = text => new Error(text);
const family = () => {
  if (globalThis.window?.saFamily) return true;
  try { return localStorage.getItem("sa:view") === "family"; } catch { return false; }
};
const allowed = cfg => !family() && !!cfg?.token && !cfg.share && cfg.owner + "/" + cfg.repo === SOURCE;
const sameToken = token => {
  try { return !family() && localStorage.getItem(KEY) === token; } catch { return false; }
};
const ensure = token => { if (!sameToken(token)) throw fail("개인용 데이터 연결이 바뀌었어요."); };
const record = x => x && typeof x === "object" && !Array.isArray(x);
const at = x => Date.parse(x);

export function ownerPublicationCredential(config) {
  if (!allowed(config)) return null;
  try {
    const token = localStorage.getItem(KEY);
    return PAT.test(token ?? "") ? token : null;
  } catch { return null; }
}
export function clearOwnerPublicationCredential() {
  if (family()) return false;
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem("sa:market-heatmap:owner:v3:KR");
    localStorage.removeItem("sa:market-heatmap:owner:v3:US");
    return true;
  } catch { return false; }
}

async function send(token, path, { method = "GET", accept = "application/vnd.github+json", body, signal = AbortSignal.timeout(12_000) } = {}) {
  if (family()) throw fail("가족 보기에서는 별도 연결을 사용할 수 없어요.");
  let response;
  try {
    response = await fetch("https://api.github.com" + path, {
      method, body, signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { Authorization: `Bearer ${token}`, Accept: accept,
        ...(body ? { "Content-Type": "application/json", "X-GitHub-Api-Version": "2026-03-10" } : {}) },
    });
  } catch { throw fail("별도 데이터의 GitHub 연결을 확인하지 못했어요."); }
  if (family()) throw fail("가족 보기에서는 별도 연결을 사용할 수 없어요.");
  if (!response.ok) {
    if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0"))
      throw fail("GitHub 요청 한도에 걸렸어요.");
    if ([401, 403, 404].includes(response.status))
      throw fail(method === "POST" ? "갱신 요청을 보내지 못했어요. Runner의 Actions 쓰기 권한을 확인해 주세요."
        : "별도 데이터나 워크플로를 읽지 못했어요. 저장소 선택, 토큰 만료 및 읽기 권한을 확인해 주세요.");
    throw fail("GitHub에서 별도 갱신 요청을 처리하지 못했어요.");
  }
  try { return response.status === 204 ? null : await (accept === RAW ? response.text() : response.json()); }
  catch { throw fail("GitHub의 별도 데이터 응답 형식이 올바르지 않아요."); }
}

const controls = Object.freeze({
  run: id => `${RUNNER}/actions/runs/${id}`,
  dispatch: WORKFLOW + "/dispatches",
});
function dataPath(path) {
  const tail = path.startsWith(DATA + "/") ? path.slice(DATA.length) : "";
  return /^\/(?:branches\/(?:board-data|market-heatmap)|git\/(?:trees|blobs)\/[0-9a-f]{40}|contents\/heatmap-(?:kr|us)\.json\?ref=market-heatmap)$/.test(tail);
}
export async function readOwnerPublication(token, path, accept, signal) {
  ensure(token);
  if (!dataPath(path)) throw fail("별도 데이터의 지정 경로만 읽을 수 있어요.");
  const r = await send(token, path, { accept, signal });
  ensure(token);
  return r;
}

export function validateOwnerBoard(snapshot, worth) {
  const collected = at(snapshot?.asof), completed = at(snapshot?.history_asof), valued = at(worth?.asof);
  return Number.isFinite(collected) && completed >= collected && at(snapshot.history_source_asof) === collected &&
    snapshot.quality === "ok" && Array.isArray(snapshot.errors) && !snapshot.errors.length &&
    Array.isArray(snapshot.stale_quotes) && !snapshot.stale_quotes.length &&
    valued >= Math.floor(collected / 60_000)*60_000 && valued <= completed &&
    Array.isArray(worth?.missing) && !worth.missing.length && Array.isArray(worth.t) && !!worth.t.length && record(worth.v);
}
const indexIds = { KR: ["kospi200","kosdaq150"], US: ["sp500","nasdaq100"] };
function validHeat(wire, market) {
  return wire?.schema === 3 && wire.market === market && Number.isFinite(at(wire.collected_at)) &&
    /^\d{4}-\d{2}-\d{2}$/.test(wire.trade_date) && ["open","closed"].includes(wire.session) &&
    indexIds[market].every(id => {
      const members = wire?.indexes?.[id]?.members;
      return Array.isArray(members) && !!members.length && members.every(sid => {
        const security = wire?.securities?.[sid];
        return typeof security?.sym === "string" && !!security.sym && typeof security?.name === "string" && !!security.name;
      });
    });
}

const ref = branch => `${DATA}/branches/${branch}`;
const tree = sha => `${DATA}/git/trees/${sha}`;
const blob = sha => `${DATA}/git/blobs/${sha}`;
const getHead = async (req, branch) => {
  const sha = (await req(ref(branch)))?.commit?.sha;
  if (!GIT_SHA.test(sha ?? "")) throw fail("게시 브랜치의 기준 커밋을 확인하지 못했어요.");
  return sha;
};
const getTree = async (req, sha) => {
  const doc = await req(tree(sha));
  if (doc?.truncated || !Array.isArray(doc?.tree)) throw fail("게시 파일 목록을 확인하지 못했어요.");
  return doc.tree;
};
const entry = (files, name) => files.find(x => x?.type === "blob" && x.path === name && GIT_SHA.test(x.sha));
const unpack = async (req, f) => {
  if (!f) throw fail("필수 게시 파일이 없어요.");
  try { return JSON.parse(await req(blob(f.sha), RAW)); }
  catch { throw fail("필수 게시 파일을 읽지 못했어요."); }
};
const boardNames = ["market--snapshot.json","networth--history.json"];
async function loadBoard(req, head) {
  const files = await getTree(req, head);
  const wanted = boardNames.map(name => entry(files, name));
  const [snapshot, worth] = await Promise.all(wanted.map(f => unpack(req, f)));
  if (!validateOwnerBoard(snapshot, worth)) throw fail("시세판과 평가손익의 기준 시각 또는 품질이 일치하지 않아요.");
  return { dataRepo:OWNER_DATA, head, files, snapshot, worth, worthSha:wanted[1].sha };
}
export async function readPairedOwnerBoard(token, head) {
  const req = (path, accept) => readOwnerPublication(token,path,accept);
  return loadBoard(req, head ?? await getHead(req,FIELDS.board));
}
async function loadHeat(req, files, market) {
  const wire = await unpack(req, entry(files, HEAT[market]));
  if (!validHeat(wire, market)) throw fail(`${LABEL[market]} 게시 형식이 올바르지 않아요.`);
  return wire;
}

export async function saveOwnerPublicationCredential(config, value, configStillCurrent = () => true) {
  const token = String(value ?? "").trim();
  if (!allowed(config) || !PAT.test(token) || token === config.token)
    throw fail("기존 연결과 다른 개인용 fine-grained 토큰을 넣어 주세요.");
  const req = (path, accept) => send(token, path, { accept });
  const [boardHead, heatHead, workflow] = await Promise.all([
    getHead(req, FIELDS.board), getHead(req, FIELDS.heat), req(WORKFLOW),
  ]);
  const filesPromise = getTree(req, heatHead);
  await Promise.all([loadBoard(req, boardHead), ...Object.keys(HEAT).map(m => filesPromise.then(files => loadHeat(req, files, m)))]);
  if (workflow?.path !== ".github/workflows/board.yml" || workflow.state !== "active")
    throw fail("갱신 워크플로가 준비되지 않았어요.");
  if (!allowed(config) || !configStillCurrent()) throw fail("기존 연결이 바뀌었어요. 다시 확인해 주세요.");
  try { localStorage.setItem(KEY, token); } catch { throw fail("이 브라우저에 토큰을 저장하지 못했어요."); }
}

function statusFor(kind, state, detail) {
  const text = state === "pending" ? `${LABEL[kind]} 갱신 중`
    : state === "done" ? `${LABEL[kind]} 갱신 완료`
    : `${LABEL[kind]}: ${detail} 기존 데이터를 유지합니다.`;
  return { state, text };
}
// One combined dispatch, then two independent observers. A queued/missing or failed
// run never results in a repeated POST. Job success is not a substitute for proof of publication.
export function createOwnerRefresh({ sleep = nap, attempts = 150 } = {}) {
  const listeners = new Set();
  let pending = null, status = {}, rec = {};
  const emit = (key, state, detail, document = null) => {
    status = { ...status, [key]: statusFor(key,state,detail) };
    if (document) rec = { ...rec, [key]: document };
    for (const cb of listeners) { try { cb(status, rec); } catch { /* one screen cannot stop observation */ } }
  };
  function subscribe(cb) {
    listeners.add(cb);
    if (Object.keys(status).length) cb(status, rec);
    return () => listeners.delete(cb);
  }
  async function run(token, shown) {
    const keys = Object.keys(LABEL);
    for (const key of keys) emit(key,"pending");
    const req = (path, accept) => readOwnerPublication(token,path,accept);
    // Obtain each baseline separately before dispatch. No source/account data is involved.
    const boardHeadP = getHead(req,FIELDS.board);
    const heatHeadP = getHead(req,FIELDS.heat);
    const heatFilesP = heatHeadP.then(head => getTree(req,head));
    const ready = await Promise.allSettled([
      boardHeadP.then(async head => ({head, publication:await loadBoard(req,head)})),
      ...Object.keys(HEAT).map(m => Promise.all([heatHeadP,heatFilesP]).then(async ([head,files]) => ({head, files, publication:await loadHeat(req,files,m)}))),
    ]);
    const base = Object.fromEntries(keys.map((k,i)=>[k,ready[i].value]));
    keys.filter(k=>!base[k]).forEach(k=>emit(k,"failed","기존 게시를 확인하지 못했어요."));
    const needed = keys.filter(k=>!!base[k]);
    if (!needed.length) return;
    let receipt;
    try {
      ensure(token);
      receipt = await send(token, controls.dispatch, {
        method:"POST", body:JSON.stringify({ref:"main",inputs:{target:"refresh"}}),
      });
      ensure(token);
    } catch (error) {
      for (const k of needed) emit(k,"failed",error.message);
      return;
    }
    const id = receipt?.workflow_run_id;
    const checkRun = async () => {
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      try {
        ensure(token);
        const r = await send(token, controls.run(id), {signal:AbortSignal.timeout(3000)});
        ensure(token);
        return r?.id === id && r.path === ".github/workflows/board.yml" && r.event === "workflow_dispatch" &&
          r.head_branch === "main" && r.status === "completed" ? r.conclusion : null;
      } catch { return null; }
    };
    const next = new Set(needed), visited = { board:base.board?.head, heat:base.KR?.head ?? base.US?.head };
    const baseline = k => base[k].publication;
    const lastShown = k => shown[k] ?? rec[k];
    const master = async kind => {
      const pendingKeys = kind === "board" ? ["board"] : ["KR","US"];
      const keysInGroup = pendingKeys.filter(k => next.has(k));
      if (!keysInGroup.length) return;
      const head = await getHead(req,FIELDS[kind]);
      if (head === visited[kind]) return;
      if (kind === "board") {
        const b = await loadBoard(req,head);
        ensure(token);
        if (at(b.snapshot.asof) > Math.max(at(baseline("board").snapshot.asof), at(lastShown("board")?.snapshot?.asof) || 0) &&
            at(b.snapshot.history_asof) > Math.max(at(baseline("board").snapshot.history_asof), at(lastShown("board")?.snapshot?.history_asof) || 0)) {
          next.delete("board");
          emit("board","done",null,b);
        }
      } else {
        const files = await getTree(req,head);
        await Promise.allSettled(keysInGroup.map(async k => {
          // The other market's update changes the branch too; do not re-download an unchanged shard.
          const nextFile = entry(files,HEAT[k])?.sha;
          if (!nextFile || nextFile === entry(base[k].files,HEAT[k])?.sha) return;
          const w = await loadHeat(req,files,k), old = baseline(k), shownWire = lastShown(k);
          ensure(token);
          if (at(w.collected_at) > Math.max(at(old.collected_at),at(shownWire?.collected_at) || 0) &&
              w.trade_date >= old.trade_date && (!shownWire || w.trade_date >= shownWire.trade_date)) {
            next.delete(k);
            emit(k,"done",null,w);
          }
        }));
      }
      visited[kind] = head;
    };
    let terminal = null, error = null;
    for (let i=0; next.size && i<attempts; i++) {
      await sleep(i ? 5000 : 1200);
      try { ensure(token); } catch (e) { error=e.message; break; }
      // Observe again after a terminal run because publication may have just landed.
      await Promise.allSettled([master("board"),master("heat")]);
      if (!next.size || terminal) break;
      if (i % 3 === 0) terminal = await checkRun();
    }
    for (const k of next) emit(k,"failed",error ?? (terminal && terminal !== "success"
      ? "이 항목의 새 게시 없이 수집이 끝났어요."
      : "이 항목의 새 게시를 아직 확인하지 못했어요."));
  }
  function start(config, shown = {}) {
    const token = ownerPublicationCredential(config);
    if (!token) return null;
    pending ??= run(token,shown).finally(()=>{pending=null;});
    return pending;
  }
  return { start, subscribe };
}
