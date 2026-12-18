// Opt-in publication, isolated by local view and credential slot. Only the fixed data read endpoints and the single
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
const permittedMode = kind => kind === "family" ? family() : kind === "owner" && !family();
const allowed = (cfg, kind) => permittedMode(kind) && !!cfg?.token &&
  Boolean(cfg.share) === (kind === "family") && cfg.owner + "/" + cfg.repo === SOURCE;
const sameToken = (token,kind) => {
  try { return permittedMode(kind) && localStorage.getItem(KEY) === token; } catch { return false; }
};
const ensure = (token,kind) => { if (!sameToken(token,kind)) throw fail("별도 데이터 연결이 바뀌었어요."); };
const record = x => x && typeof x === "object" && !Array.isArray(x);
const at = x => Date.parse(x);

export function publicationKind(cfg) { return cfg?.share ? "family" : "owner"; }
export function publicationCredential(config, kind = publicationKind(config)) {
  if (!allowed(config,kind)) return null;
  try {
    const token = localStorage.getItem(KEY);
    return PAT.test(token ?? "") ? token : null;
  } catch { return null; }
}
export function ownerPublicationCredential(config) { return publicationCredential(config,"owner"); }
export function clearPublicationCredential(kind) {
  if (!permittedMode(kind)) return false;
  try {
    localStorage.removeItem(KEY);
    for (const view of ["owner","family"]) for (const m of ["KR","US"]) localStorage.removeItem(`sa:market-heatmap:${view}:v3:${m}`);
    return true;
  } catch { return false; }
}
export function clearOwnerPublicationCredential() { return clearPublicationCredential("owner"); }

async function send(token, path, { method = "GET", accept = "application/vnd.github+json", body, signal = AbortSignal.timeout(12_000), kind = "owner" } = {}) {
  if (!permittedMode(kind)) throw fail("현재 보기에서는 이 별도 연결을 사용할 수 없어요.");
  let response;
  try {
    response = await fetch("https://api.github.com" + path, {
      method, body, signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { Authorization: `Bearer ${token}`, Accept: accept,
        ...(body ? { "Content-Type": "application/json", "X-GitHub-Api-Version": "2026-03-10" } : {}) },
    });
  } catch { throw fail("별도 데이터의 GitHub 연결을 확인하지 못했어요."); }
  if (!permittedMode(kind)) throw fail("현재 보기에서는 이 별도 연결을 사용할 수 없어요.");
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
export async function readOwnerPublication(token, path, accept, signal, kind="owner") {
  ensure(token,kind);
  if (!dataPath(path)) throw fail("별도 데이터의 지정 경로만 읽을 수 있어요.");
  const r = await send(token, path, { accept, signal, kind });
  ensure(token,kind);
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
export async function readPairedOwnerBoard(token, head, kind="owner") {
  const req = (path, accept) => readOwnerPublication(token,path,accept,undefined,kind);
  const pair = await loadBoard(req,head ?? await getHead(req,FIELDS.board));
  return kind === "family" ? familyBoardPair(pair) : pair;
}
async function loadHeat(req, files, market) {
  const wire = await unpack(req, entry(files, HEAT[market]));
  if (!validHeat(wire, market)) throw fail(`${LABEL[market]} 게시 형식이 올바르지 않아요.`);
  return wire;
}

export async function savePublicationCredential(config, value, configStillCurrent = () => true, kind = publicationKind(config)) {
  const token = String(value ?? "").trim();
  if (!allowed(config,kind) || !PAT.test(token) || token === config.token)
    throw fail("기존 연결과 다른 전용 fine-grained 토큰을 넣어 주세요.");
  const req = (path, accept) => send(token, path, { accept,kind });
  const [boardHead, heatHead, workflow] = await Promise.all([
    getHead(req, FIELDS.board), getHead(req, FIELDS.heat), req(WORKFLOW),
  ]);
  const filesPromise = getTree(req, heatHead);
  await Promise.all([loadBoard(req, boardHead), ...Object.keys(HEAT).map(m => filesPromise.then(files => loadHeat(req, files, m)))]);
  if (workflow?.path !== ".github/workflows/board.yml" || workflow.state !== "active")
    throw fail("갱신 워크플로가 준비되지 않았어요.");
  if (!allowed(config,kind) || !configStillCurrent()) throw fail("기존 연결이 바뀌었어요. 다시 확인해 주세요.");
  try { localStorage.setItem(KEY, token); } catch { throw fail("이 브라우저에 토큰을 저장하지 못했어요."); }
}

export const saveOwnerPublicationCredential = (config,value,stillCurrent) => savePublicationCredential(config,value,stillCurrent,"owner");

const sharedAccounts = new Set(["main","crypto"]);
const accountOnly = v => Object.fromEntries(Object.entries(v || {}).filter(([id])=>sharedAccounts.has(id)));
export function familyBoardPair(pair) {
  const source=pair.snapshot;
  const visible = item => sharedAccounts.has(item?.account ?? item?.account_id ?? item?.account_key);
  const snapshot={...source,plan_lines:{},watch:source.watch?.map(x=>({...x,
    accounts:(x.accounts||[]).filter(visible),orders:(x.orders||[]).filter(visible),
    fills:(x.fills||[]).filter(visible),levels:(x.levels||[]).filter(visible),lines:(x.lines||[]).filter(visible),
  }))};
  const worth={...pair.worth};
  for (const k of ["v","pos","f","labels","historical_accounts","events","realized","realized_usd","income","income_usd","trades","estimated","breakdown_complete"])
    if (record(worth[k])) worth[k]=accountOnly(worth[k]);
  if (worth.lifecycle?.accounts) worth.lifecycle={...worth.lifecycle,accounts:accountOnly(worth.lifecycle.accounts)};
  const symbols=new Set(Object.values(worth.pos || {}).flatMap(rows => (rows || []).flatMap(row=>Object.keys(row?.[1] || {}))));
  const symbolsOnly = obj => Object.fromEntries(Object.entries(obj || {}).filter(([code])=>symbols.has(code)));
  if (record(worth.cur)) worth.cur=symbolsOnly(worth.cur);
  if (record(worth.px)) worth.px=symbolsOnly(worth.px);
  if (record(worth.price_basis?.px)) worth.price_basis={...worth.price_basis,px:symbolsOnly(worth.price_basis.px)};
  return {...pair,snapshot,worth};
}

function statusFor(kind, state, detail) {
  const text = state === "pending" ? `${LABEL[kind]} 갱신 중`
    : state === "done" ? `${LABEL[kind]} 갱신 완료`
    : `${LABEL[kind]}: ${detail} 기존 데이터를 유지합니다.`;
  return { state, text };
}
// One combined dispatch, then two independent observers. A queued/missing or failed
// run never results in a repeated POST. Job success is not a substitute for proof of publication.
export function createPublicationRefresh({ sleep = nap, attempts = 150, kind = "owner" } = {}) {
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
    const req = (path, accept) => readOwnerPublication(token,path,accept,undefined,kind);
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
      ensure(token,kind);
      receipt = await send(token, controls.dispatch, {
        kind, method:"POST", body:JSON.stringify({ref:"main",inputs:{target:"refresh"}}),
      });
      ensure(token,kind);
    } catch (error) {
      for (const k of needed) emit(k,"failed",error.message);
      return;
    }
    const id = receipt?.workflow_run_id;
    const checkRun = async () => {
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      try {
        ensure(token,kind);
        const r = await send(token, controls.run(id), {signal:AbortSignal.timeout(3000),kind});
        ensure(token,kind);
        return r?.id === id && r.path === ".github/workflows/board.yml" && r.event === "workflow_dispatch" &&
          r.head_branch === "main" && r.status === "completed" ? r.conclusion : null;
      } catch { return null; }
    };
    const next = new Set(needed), visited = { board:base.board?.head, heat:base.KR?.head ?? base.US?.head };
    const baseline = k => base[k].publication;
    const lastShown = k => shown[k] ?? rec[k];
    const master = async group => {
      const pendingKeys = group === "board" ? ["board"] : ["KR","US"];
      const keysInGroup = pendingKeys.filter(k => next.has(k));
      if (!keysInGroup.length) return;
      const head = await getHead(req,FIELDS[group]);
      if (head === visited[group]) return;
      if (group === "board") {
        const b = await loadBoard(req,head);
        ensure(token,kind);
        if (at(b.snapshot.asof) > Math.max(at(baseline("board").snapshot.asof), at(lastShown("board")?.snapshot?.asof) || 0) &&
            at(b.snapshot.history_asof) > Math.max(at(baseline("board").snapshot.history_asof), at(lastShown("board")?.snapshot?.history_asof) || 0)) {
          next.delete("board");
          emit("board","done",null,kind === "family" ? familyBoardPair(b) : b);
        }
      } else {
        const files = await getTree(req,head);
        await Promise.allSettled(keysInGroup.map(async k => {
          // The other market's update changes the branch too; do not re-download an unchanged shard.
          const nextFile = entry(files,HEAT[k])?.sha;
          if (!nextFile || nextFile === entry(base[k].files,HEAT[k])?.sha) return;
          const w = await loadHeat(req,files,k), old = baseline(k), shownWire = lastShown(k);
          ensure(token,kind);
          if (at(w.collected_at) > Math.max(at(old.collected_at),at(shownWire?.collected_at) || 0) &&
              w.trade_date >= old.trade_date && (!shownWire || w.trade_date >= shownWire.trade_date)) {
            next.delete(k);
            emit(k,"done",null,w);
          }
        }));
      }
      visited[group] = head;
    };
    let terminal = null, error = null;
    for (let i=0; next.size && i<attempts; i++) {
      await sleep(i ? 5000 : 1200);
      try { ensure(token,kind); } catch (e) { error=e.message; break; }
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
    const token = publicationCredential(config,kind);
    if (!token) return null;
    pending ??= run(token,shown).finally(()=>{pending=null;});
    return pending;
  }
  return { start, subscribe };
}

export const createOwnerRefresh = options => createPublicationRefresh({...options, kind:"owner"});
