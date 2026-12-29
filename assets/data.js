import { readBoardFile, readBoardPair, readWatchedAt, viewKind } from "./publication.js";
import { applyQuoteExpiry, statusForDisplay } from "./freshness.js";
// 비공개 stock-advisor 저장소를 GitHub REST API로 읽는다. 시세판·평가 이력은 stock-advisor-data에서 읽는다(publication.js).
// 토큰은 이 기기 브라우저(localStorage)에만 두고 api.github.com 말고는 어디에도 보내지 않는다.
// 파일 내용은 blob sha 기준으로 캐시한다. sha가 같으면 내용도 같으므로 다시 받지 않는다.
// 큰 JSON(brief·final_decision)은 화면에 쓰는 부분만 추려 캐시한다. 통째로 넣으면 localStorage 한도(약 5MB)를 넘겨 캐시가 매번 비워진다.

const API = "https://api.github.com";
const CACHE_PREFIX = "sa:b3:";
// 예전 캐시는 한 번 지운다(b2에는 수집마다 새로 생긴 평가액 추이가 쌓여 한도를 채웠다)
// 별도 갱신 토큰(sa:owner-publication-token)은 연결 토큰 하나로 합쳐 더 쓰지 않으므로 지운다.
try { Object.keys(localStorage).filter(k => k.startsWith("sa:blob:") || k.startsWith("sa:b2:") || k === "sa:owner-publication-token" || k.startsWith("sa:market-heatmap:v3:")).forEach(k => localStorage.removeItem(k)); } catch { /* 무시 */ }
const MAX_CACHE_BYTES = 400_000; // 한 파일이 이보다 크면 캐시하지 않는다

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const settings = {
  load() {
    if (globalThis.window?.saFamily) return null;
    try { return JSON.parse(localStorage.getItem("sa:settings") || "null"); } catch { return null; }
  },
  save(v) {
    if (globalThis.window?.saFamily) return;
    try { localStorage.setItem("sa:settings", JSON.stringify(v)); } catch { /* 저장소가 막힌 브라우저 */ }
  },
  clear() {
    try {
      localStorage.removeItem("sa:settings");
      Object.keys(localStorage).filter(k => k.startsWith(CACHE_PREFIX)).forEach(k => localStorage.removeItem(k));
    } catch { /* 무시 */ }
  },
};

// 가족 보기 연결. 같은 저장소를 읽고, 화면에서 주 계좌·비트코인과 시장만 보여 준다(GitHub 권한 분리는 아님).
export const SHARE_REPO = { owner: "achl0902-web", repo: "stock-advisor" };
export const shareSettings = {
  load() {
    if (!globalThis.window?.saFamily) return null;
    try {
      const v = JSON.parse(localStorage.getItem("sa:share") || "null");
      return v?.token ? { ...SHARE_REPO, token: v.token, share: true } : null;
    } catch { return null; }
  },
  save(token) { try { localStorage.setItem("sa:share", JSON.stringify({ token })); } catch { /* 저장소가 막힌 브라우저 */ } },
  clear() { try { localStorage.removeItem("sa:share"); } catch { /* 무시 */ } },
};
const isShare = cfg => !!cfg?.share && cfg.owner === SHARE_REPO.owner && cfg.repo === SHARE_REPO.repo;

function cacheGet(sha) {
  if (globalThis.window?.saFamily) return null;
  try { return localStorage.getItem(CACHE_PREFIX + sha); } catch { return null; }
}
function cachePut(sha, text) {
  if (globalThis.window?.saFamily) return;
  if (text.length > MAX_CACHE_BYTES) return;
  try { localStorage.setItem(CACHE_PREFIX + sha, text); }
  catch {
    // 용량이 차면 캐시를 비우고 한 번만 다시 시도
    try {
      Object.keys(localStorage).filter(k => k.startsWith(CACHE_PREFIX)).forEach(k => localStorage.removeItem(k));
      localStorage.setItem(CACHE_PREFIX + sha, text);
    } catch { /* 포기 */ }
  }
}

// 동시에 12개까지만 요청
function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    const { fn, res, rej } = queue.shift();
    fn().then(res, rej).finally(() => { active--; next(); });
  };
  return fn => new Promise((res, rej) => { queue.push({ fn, res, rej }); next(); });
}

export class Repo {
  constructor(cfg) {
    const { owner, repo, token } = cfg;
    // 가족 보기에서는 공유 저장소만 읽는다. 원본 저장소 요청은 계속 차단한다.
    this.blocked = !!globalThis.window?.saFamily && !isShare(cfg);
    this.owner = owner;
    this.repo = repo;
    this.token = token;
    this.files = new Map();
    this.head = null;
    this.limit = limiter(12);
    this.inflight = new Map();
    this.pack = null;
    this.personal = !globalThis.window?.saFamily && !cfg.share;
  }

  async req(path, accept = "application/vnd.github+json") {
    if (this.blocked || (globalThis.window?.saFamily && this.personal)) throw new ApiError(403, "공유용 원본 접근 차단");
    let r;
    try {
      r = await fetch(API + path, { headers: { Authorization: `Bearer ${this.token}`, Accept: accept }, cache: "no-store" });
    } catch {
      throw new ApiError(0, "GitHub에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    }
    if (this.blocked || (globalThis.window?.saFamily && this.personal)) throw new ApiError(403, "공유용 원본 접근 차단");
    if (r.status === 401) throw new ApiError(401, "토큰이 맞지 않거나 만료됐습니다. 설정에서 새 토큰을 넣어 주세요.");
    if (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0") throw new ApiError(403, "GitHub 요청 한도에 걸렸습니다. 잠시 뒤 다시 열어 주세요.");
    if (r.status === 404 || r.status === 403) throw new ApiError(r.status, `${this.owner}/${this.repo} 저장소를 읽을 수 없습니다. 토큰에 이 저장소 Contents 읽기 권한이 있는지 확인해 주세요.`);
    if (!r.ok) throw new ApiError(r.status, `GitHub 응답 오류 (${r.status})`);
    return accept.includes("raw") ? r.text() : r.json();
  }

  // 자산 화면은 판단 기록 전체 트리(수천 파일)가 필요 없으므로 HEAD만 확인한다.
  async headOnly() {
    const base = `/repos/${this.owner}/${this.repo}`;
    const [commit] = await this.req(`${base}/commits?per_page=1`);
    this.head = {
      sha: commit.sha,
      date: commit.commit.committer?.date || commit.commit.author?.date,
      message: commit.commit.message.split("\n")[0],
    };
    return this.head;
  }

  async index() {
    // 최신 커밋과 파일 목록을 함께 묻는다. 이름(HEAD)으로 물은 목록에는 그 커밋 sha가 적혀 와, 사이에 새 커밋이
    // 생겨 둘이 어긋났거나 못 받았으면 그 커밋의 목록을 다시 받는다.
    const at = name => this.req(`/repos/${this.owner}/${this.repo}/git/trees/${name}?recursive=1`);
    const early = at("HEAD").catch(() => null);
    const head = await this.headOnly();
    let tree = await early;
    if (tree?.sha !== head.sha) tree = await at(head.sha);
    if (tree.truncated) throw new ApiError(0, "판단 기록 파일 목록이 너무 커 일부가 생략됐습니다. 기록을 분할해야 합니다.");
    this.files.clear();
    for (const e of tree.tree) if (e.type === "blob") this.files.set(e.path, { sha: e.sha, size: e.size });
    return head;
  }

  // 트리(index) 없이 파일 하나를 바로 읽는다(시세판 홈처럼 판단 기록이 필요 없는 화면). 없으면 null.
  async raw(path) {
    try { return JSON.parse(await this.req(`/repos/${this.owner}/${this.repo}/contents/${path}`, "application/vnd.github.raw+json")); }
    catch (e) { if (e instanceof ApiError && e.status === 404) return null; throw e; }
  }

  has(path) { return this.files.has(path); }

  list(prefix) {
    return [...this.files.keys()].filter(p => p.startsWith(prefix));
  }

  blob(sha) {
    if (this.inflight.has(sha)) return this.inflight.get(sha);
    const p = this.limit(() => this.req(`/repos/${this.owner}/${this.repo}/git/blobs/${sha}`, "application/vnd.github.raw+json"))
      .finally(() => this.inflight.delete(sha));
    this.inflight.set(sha, p);
    return p;
  }

  async text(path) {
    if (this.blocked) return null;
    const f = this.files.get(path);
    if (!f) return null;
    const hit = cacheGet(f.sha);
    if (hit !== null) return hit;
    const t = await this.blob(f.sha);
    cachePut(f.sha, t);
    return t;
  }

  // tag·pick을 주면 pick(원본)의 결과만 캐시한다. pick을 고치면 tag도 바꿔야 옛 캐시를 안 쓴다.
  async json(path, tag, pick) {
    const f = this.files.get(path);
    if (!f) return null;
    return this.jsonBySha(f.sha, tag, pick);
  }

  // 판단 파일을 추려 한 파일로 묶은 것(stock-advisor advisor/runs_pack.py). 열쇠가 캐시와 같은 `sha~tag`라서
  // 내용이 바뀐 파일은 열쇠가 맞지 않아 원본을 읽는다. 없거나 못 읽어도 원본을 읽을 뿐이다.
  async usePack(path) {
    const doc = await this.json(path).catch(() => null);
    this.pack = doc?.schema === 1 && doc.items ? new Map(Object.entries(doc.items)) : null;
  }

  async jsonBySha(sha, tag, pick) {
    if (this.blocked) return null;
    const key = tag ? `${sha}~${tag}` : sha;
    if (this.pack?.has(key)) return structuredClone(this.pack.get(key));
    try {
      const hit = cacheGet(key);
      if (hit !== null) return JSON.parse(hit);
      const t = await this.blob(sha);
      if (!tag) { cachePut(key, t); return JSON.parse(t); }
      const v = pick(JSON.parse(t));
      cachePut(key, JSON.stringify(v));
      return v;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      return null; // JSON이 깨진 파일
    }
  }

  // 시세판 수집(stock-advisor-data board-data 브랜치): 관심종목 현재가·환율(market--snapshot.json)과
  // 평가액 추이(networth--history.json). 같은 수집분 한 쌍만 함께 쓴다. 기기 저장소에는 남기지 않는다.
  adoptBoard(pair) {
    if (pair?.snapshot && Date.parse(this.boardPair?.snapshot?.asof) > Date.parse(pair.snapshot.asof)) return false;
    this.boardPair = pair;
    // 시장 탭이 같은 문서 안에서 열릴 때 방금 읽은 수집분으로 먼저 그린다(다시 받지 않는다).
    this.boardSeed = { head: pair.head, files: pair.files, snapshot: pair.snapshot };
    return true;
  }

  async board(file, pick = x => x) {
    if (this.blocked) return null;
    try {
      if (!this.boardPair) {
        this.boardPending ??= readBoardPair(this.token, undefined, viewKind()).finally(() => { this.boardPending = null; });
        this.adoptBoard(await this.boardPending);
      }
      const pair = this.boardPair;
      this.boardError = null;
      if (file === "market--snapshot.json") return pick(applyQuoteExpiry(pair.snapshot));
      if (file === "networth--history.json") return pick(pair.worth);
    } catch (e) { this.boardError = e?.message || "시세 데이터를 읽지 못했어요."; return null; }
    // 일봉 같은 나머지 게시 파일은 같은 커밋의 목록에서 찾아 읽는다.
    try { return pick(await readBoardFile(this.token, this.boardPair, file, viewKind())); }
    catch { return null; }
  }

  // 공시 감시의 마지막 점검 시각. 옮기기 전 저장소에 상태 파일이 남아 있으면 그것을 읽는다.
  async watchedAt() {
    const old = await this.json("reports/etf_watch.json", "at", x => ({ checked_at: x?.checked_at }));
    return old ? old.checked_at || null : this.blocked ? null : readWatchedAt(this.token);
  }
}

// 공개 back-testing 저장소의 QLD 챔피언 전략 상태 (토큰 없이 읽음)
export async function fetchStrategyStatus() {
  try {
    const r = await fetch("https://raw.githubusercontent.com/achl0902-web/back-testing/main/qld/data/status.json", { cache: "no-store" });
    return statusForDisplay(r.ok ? await r.json() : null);
  } catch { return statusForDisplay(null); }
}
