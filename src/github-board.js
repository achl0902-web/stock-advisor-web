import { DATA, HEAT_BRANCH, HEAT_FILES, readBoardPair, viewKind } from "../assets/publication.js";
import { applyQuoteExpiry } from "../assets/freshness.js";
// 시장 화면의 데이터 읽기. 시세판·차트·히트맵은 stock-advisor-data, 가격선 원본은 stock-advisor에서 읽는다.
// 새 수집 요청은 publication.js(createPublicationRefresh) 한 곳에서만 한다.
const SHARE = { owner: "achl0902-web", repo: "stock-advisor" };
const isShare = c => !!c?.share && c.owner === SHARE.owner && c.repo === SHARE.repo;
export function readGithubConfig() {
  if (globalThis.window?.saFamily) {
    try {
      const v = JSON.parse(localStorage.getItem("sa:share") || "null");
      return v?.token ? { ...SHARE, token: v.token, share: true } : null;
    } catch { return null; }
  }
  try {
    const t = JSON.parse(localStorage.getItem("sa:settings") || "null");
    return t?.token && t?.owner && t?.repo ? t : null;
  } catch {
    return null;
  }
}
export class GithubBoardError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export class GithubBoard {
  head = null;
  files = new Map();
  blobs = new Map();
  constructor(config, { now = () => Date.now() } = {}) {
    this.cfg = config;
    this.now = now;
  }
  // 읽기만 한다. 가족 보기는 공유 연결로만 읽는다.
  async req(path, accept = "application/vnd.github+json", options = {}) {
    if (globalThis.window?.saFamily && !isShare(this.cfg)) throw new GithubBoardError(403, "공유용 원본 접근 차단");
    let r;
    try {
      r = await fetch("https://api.github.com" + path, {
        signal: options.signal, cache: "no-store",
        headers: { Authorization: `Bearer ${this.cfg.token}`, Accept: accept },
      });
    } catch {
      throw new GithubBoardError(0, "GitHub에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
    }
    if (r.status === 401) throw new GithubBoardError(401, "토큰이 맞지 않거나 만료됐어요. 연결 설정에서 새 토큰을 넣어 주세요.");
    if (r.status === 429 || (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0"))
      throw new GithubBoardError(r.status, "GitHub 요청 한도에 걸렸어요. 잠시 뒤 다시 열어 주세요.");
    if (r.status === 404 || r.status === 403)
      throw new GithubBoardError(r.status, "시세 데이터를 읽지 못했어요. 토큰에 stock-advisor-data 읽기 권한이 있는지 확인해 주세요.");
    if (!r.ok) throw new GithubBoardError(r.status, `GitHub 응답 오류 (${r.status})`);
    return accept.includes("raw") ? r.text() : r.json();
  }
  readMarketHeatmap(market) {
    const file = Object.hasOwn(HEAT_FILES, market) && HEAT_FILES[market];
    if (!file) return Promise.resolve(null);
    return this.req(`/repos/${DATA}/contents/${file}?ref=${HEAT_BRANCH}`, "application/vnd.github.raw+json",
      { signal: AbortSignal.timeout(10_000) });
  }
  async planConfig() {
    if (globalThis.window?.saFamily) return null;
    const path = `/repos/${this.cfg.owner}/${this.cfg.repo}/contents/config/price_alerts.json?ref=main`;
    try { return JSON.parse(await this.req(path, "application/vnd.github.raw+json")); }
    catch { return null; } // 현재 원본 없이 예전 가격선을 믿지 않는다
  }
  // 같은 문서에서 이미 읽은(또는 갱신 확인에서 받은) 수집분을 쓴다. 더 오래된 수집분으로 되돌리지 않는다.
  seed({ head, files, snapshot }) {
    if (Date.parse(this.snapshotAt) > Date.parse(snapshot?.asof)) return false;
    this.head = head;
    this.snapshotAt = snapshot?.asof;
    this.files = new Map(files.filter(i => i.type === "blob").map(i => [i.path, i.sha]));
    this.blobs.set(this.files.get("market--snapshot.json"), Promise.resolve(snapshot));
    return true;
  }
  async refresh() {
    // 판단 일지 안에서는 같은 읽기를 함께 써서, 이미 받은(또는 받는 중인) 수집분을 다시 받지 않는다.
    const read = globalThis.window?.saShell?.readBoardPair ?? readBoardPair;
    const pair = await read(this.cfg.token, undefined, viewKind());
    return pair.head !== this.head && this.seed(pair);
  }
  json(kind, name, files = this.files) {
    const sha = files.get(`${kind}--${name}.json`);
    if (!sha) return Promise.resolve(null);
    let doc = this.blobs.get(sha);
    if (!doc) {
      doc = this.req(`/repos/${DATA}/git/blobs/${sha}`, "application/vnd.github.raw+json").then(text => JSON.parse(text));
      doc.catch(() => this.blobs.delete(sha));
      this.blobs.set(sha, doc);
    }
    return kind === "market" && name === "snapshot" ? doc.then(x => applyQuoteExpiry(x, this.now())) : doc;
  }
}
