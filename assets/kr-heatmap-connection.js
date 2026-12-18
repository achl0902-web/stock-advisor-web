// Personal KR heatmap only. The credential is deliberately separate from the
// journal/share credentials and cannot select a path, workflow, target or ref.

const OWNER = "achl0902-web";
const SOURCE = "stock-advisor";
const EXECUTOR = OWNER + "/" + SOURCE + "-runner";
const DATA = "/repos/" + OWNER + "/" + SOURCE + "-data";
const FILE = `${DATA}/contents/heatmap-kr.json?ref=market-heatmap`;
const WORKFLOW = `/repos/${EXECUTOR}/actions/workflows/market-heatmap.yml`;
const WORKFLOW_PATH = ".github/workflows/market-heatmap.yml";
const KEY = "sa:kr-heatmap-owner-token";
const RAW = "application/vnd.github.raw+json";
const FINE_GRAINED = /^github_pat_[A-Za-z0-9_]{30,250}$/;
const family = () => {
  if (globalThis.window?.saFamily) return true;
  try { return localStorage.getItem("sa:view") === "family"; } catch { return false; }
};
const allowed = config => !family() && !!config?.token && !config.share && config.owner === OWNER && config.repo === SOURCE;
const failure = message => new Error(message);
const sameToken = token => {
  try { return !family() && localStorage.getItem(KEY) === token; } catch { return false; }
};
const ensureToken = token => {
  if (!sameToken(token)) throw failure("개인용 국내 히트맵 연결이 바뀌었어요.");
};

export function krHeatmapCredential(config) {
  if (!allowed(config)) return null;
  try {
    const token = localStorage.getItem(KEY);
    return FINE_GRAINED.test(token ?? "") ? token : null;
  } catch { return null; }
}

export function clearKrHeatmapCredential() {
  if (family()) return false;
  try { localStorage.removeItem(KEY); return true; } catch { return false; }
}

async function send(token, path, { method = "GET", accept = "application/vnd.github+json",
  body, signal = AbortSignal.timeout(10_000) } = {}) {
  if (family()) throw failure("가족 보기에서는 별도 연결을 사용할 수 없어요.");
  let response;
  try {
    response = await fetch("https://api.github.com" + path, {
      method, body, signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { Authorization: `Bearer ${token}`, Accept: accept,
        ...(body ? { "Content-Type": "application/json", "X-GitHub-Api-Version": "2026-03-10" } : {}) },
    });
  } catch { throw failure("국내 히트맵의 GitHub 연결을 확인하지 못했어요."); }
  if (family()) throw failure("가족 보기에서는 별도 연결을 사용할 수 없어요.");
  if (!response.ok) {
    if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0"))
      throw failure("GitHub 요청 한도에 걸렸어요.");
    if ([401, 403, 404].includes(response.status))
      throw failure(method === "POST" ? "국내 히트맵을 요청하지 못했어요. Runner의 Actions 쓰기 권한을 확인해 주세요."
        : "국내 히트맵의 데이터 또는 워크플로를 읽지 못했어요. 저장소 선택, 토큰 만료 및 읽기 권한을 확인해 주세요.");
    throw failure("GitHub에서 국내 히트맵 요청을 처리하지 못했어요.");
  }
  try { return response.status === 204 ? null : await (accept === RAW ? response.text() : response.json()); }
  catch { throw failure("GitHub의 국내 히트맵 응답 형식이 올바르지 않아요."); }
}

function validated(raw) {
  let wire;
  try { wire = JSON.parse(raw); } catch {}
  if (wire?.schema !== 3 || wire.market !== "KR" || !Number.isFinite(Date.parse(wire.collected_at)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(wire.trade_date) ||
      !["kospi200", "kosdaq150"].every(id => {
        const members = wire?.indexes?.[id]?.members;
        return Array.isArray(members) && !!members.length && members.every(sid => {
          const security = wire?.securities?.[sid];
          return typeof security?.sym === "string" && !!security.sym && typeof security?.name === "string" && !!security.name;
        });
      }))
    throw failure("올바른 두 국내 지수 자료를 확인하지 못했어요.");
  return wire;
}

export async function saveKrHeatmapCredential(config, value, configStillCurrent = () => true) {
  const token = String(value ?? "").trim();
  if (!allowed(config) || !FINE_GRAINED.test(token) || token === config.token)
    throw failure("기존 연결과 다른 개인용 fine-grained 토큰을 넣어 주세요.");
  const [raw, workflow] = await Promise.all([
    send(token, FILE, { accept: RAW }), send(token, WORKFLOW),
  ]);
  validated(raw);
  if (workflow?.path !== WORKFLOW_PATH || workflow.state !== "active")
    throw failure("국내 히트맵 실행 워크플로가 준비되지 않았어요.");
  if (!allowed(config) || !configStillCurrent()) throw failure("기존 연결이 바뀌었어요. 다시 확인해 주세요.");
  try { localStorage.setItem(KEY, token); } catch { throw failure("이 브라우저에 토큰을 저장하지 못했어요."); }
  // GET verification does not establish Actions write. Only the explicit refresh makes a POST.
}

export async function readKrHeatmap(token) {
  ensureToken(token);
  const raw = await send(token, FILE, { accept: RAW });
  ensureToken(token);
  validated(raw);
  return raw;
}

export async function refreshKrHeatmap(token, { sleep, lastShown, dispatchId, inspectRun, attempts = 30 }) {
  const first = validated(await readKrHeatmap(token));
  ensureToken(token);
  const previous = lastShown?.market === "KR" ? lastShown : null;
  const afterDate = previous?.trade_date > first.trade_date ? previous.trade_date : first.trade_date;
  const afterTime = Math.max(Date.parse(first.collected_at), Date.parse(previous?.collected_at) || 0);
  const receipt = await send(token, WORKFLOW + "/dispatches", {
    method: "POST", body: JSON.stringify({ ref: "main", inputs: { target: "kr" } }),
  });
  const id = dispatchId(receipt);
  const statusBoard = { routes: { executor: EXECUTOR }, req(path, _accept, options) {
    const root = `/repos/${EXECUTOR}/actions/runs/${id}`;
    ensureToken(token);
    if (!id || (path !== root && path !== root + "/jobs")) throw failure("알 수 없는 수집 작업이에요.");
    return send(token, path, options);
  } };
  for (let i = 0; i < attempts; i++) {
    await sleep(i ? 4000 : 1500);
    ensureToken(token);
    // Read the publication (not workflow success) as the verification. A missing
    // 204 receipt is not guessed from the latest workflow, and never re-dispatched.
    const next = validated(await readKrHeatmap(token));
    if (next.trade_date >= afterDate && Date.parse(next.collected_at) > afterTime) return next;
    if (id && (i === 0 || i % 3 === 2)) {
      const status = await inspectRun(statusBoard, id, { market: "KR" });
      ensureToken(token);
      if (status?.collectionKind) throw failure(status.message);
    }
  }
  throw failure("새 국내 히트맵 게시를 아직 확인하지 못했어요.");
}
