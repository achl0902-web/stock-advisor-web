import { applyQuoteExpiry } from "../assets/freshness.js";
import { INDEX_VIEW_BYTES, indexBlobSha, indexRegions, stagingCohort, stagingRegion, stagingRepository } from "./index-board-wire.js";
// 가족 보기는 주 계좌·시장만 담은 공유 저장소(고정 이름)만 읽는다. 원본 저장소 설정은 쓰지 않는다.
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
    let t = JSON.parse(localStorage.getItem("sa:settings") || "null");
    return t?.token && t?.owner && t?.repo ? t : null;
  } catch {
    return null;
  }
}
export class GithubBoardError extends Error {
  status;
  constructor(t, e) {
    super(e);
    this.status = t;
  }
}
export class GithubBoard {
  cfg;
  head = null;
  files = new Map();
  blobs = new Map();
  indexBlobs = new Map();
  indexRepoCheck = null;
  indexScope = null;
  constructor(config, { now = () => Date.now(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
    this.cfg = config;
    this.now = now;
    this.sleep = sleep;
  }
  async req(t, e = "application/vnd.github+json", n = {}) {
    // 가족 보기: 공유 저장소 읽기만 허용. 수집 실행(POST 등)과 원본 저장소 요청은 막는다.
    if (globalThis.window?.saFamily && (!isShare(this.cfg) || (n.method && n.method !== "GET")))
      throw new GithubBoardError(403, "공유용 원본 접근 차단");
    let i;
    try {
      i = await fetch("https://api.github.com" + t, {
        ...n,
        headers: {
          Authorization: `Bearer ${this.cfg.token}`,
          Accept: e,
          ...(n.body ? { "Content-Type": "application/json" } : {}),
        },
        cache: "no-store",
      });
    } catch {
      throw new GithubBoardError(
        0,
        "GitHub에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.",
      );
    }
    if (i.status === 401)
      throw new GithubBoardError(
        401,
        "토큰이 맞지 않거나 만료됐어요. 판단 일지 설정에서 새 토큰을 넣어 주세요.",
      );
    if (i.status === 403 && i.headers.get("x-ratelimit-remaining") === "0")
      throw new GithubBoardError(
        403,
        "GitHub 요청 한도에 걸렸어요. 잠시 뒤 다시 열어 주세요.",
      );
    if ((i.status === 403 || i.status === 404) && t.includes("/actions/workflows/board.yml/"))
      throw new GithubBoardError(i.status, "시세 수집 작업에 접근하지 못했어요. GitHub 토큰의 Actions: Read and write 권한을 확인해 주세요.");
    if (i.status === 404 || i.status === 403)
      throw new GithubBoardError(
        i.status,
        "시세 데이터(board-data 브랜치)를 읽지 못했어요. 토큰에 stock-advisor 읽기 권한이 있는지 확인해 주세요.",
      );
    if (!i.ok)
      throw new GithubBoardError(i.status, `GitHub 응답 오류 (${i.status})`);
    if (i.status === 204) return null;
    return e.includes("raw") ? i.text() : i.json();
  }
  indexStagingRepository() { return stagingRepository(this.cfg); }
  indexStagingCohort() { return stagingCohort(this.cfg); }
  indexStagingRegion() { return stagingRegion(this.cfg); }
  indexFile(region) {
    return this.indexStagingRegion() === "KR" && region !== "KR" ? null : indexBlobSha(this.files, region);
  }
  async readIndexHeatmap(region, sha) {
    const repo = this.indexStagingRepository(), credential = this.cfg.token;
    const active = () => repo && this.indexStagingRepository() === repo && this.cfg.token === credential
      && this.indexFile(region) === sha && !globalThis.window?.saShell?.hidden
      && (!globalThis.document || document.visibilityState === "visible");
    if (!sha || !active()) return null;
    if (this.indexScope?.repo !== repo || this.indexScope?.credential !== credential) {
      this.indexScope = { repo, credential };
      this.indexRepoCheck = null;
      this.indexBlobs.clear();
    }
    const current = new Set(indexRegions.map(m => this.indexFile(m)));
    for (const cached of this.indexBlobs.keys()) if (!current.has(cached)) this.indexBlobs.delete(cached);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    const options = { redirect: "error", signal: controller.signal };
    const path = "/repos/" + repo;

    try {
      // Same existing auth and GitHub origin; never follow redirects or use a
      // provider's URL as an ingestion endpoint. Private is necessary, not a licence.
      if (this.indexRepoCheck?.head !== this.head || !this.indexRepoCheck) {
        const check = { head: this.head };
        this.indexRepoCheck = check;
        check.result = this.req(path, "application/vnd.github+json", options)
          .then(meta => meta?.private === true && meta.visibility === "private"
            && typeof meta.full_name === "string" && meta.full_name.toLowerCase() === repo)
          .catch(error => {
            if (this.indexRepoCheck === check) this.indexRepoCheck = null;
            throw error;
          });
      }
      if (!await this.indexRepoCheck.result || !active()) return null;
      let pending = this.indexBlobs.get(sha);
      if (!pending) {
        pending = this.req(path + "/git/blobs/" + sha, "application/vnd.github.raw+json", options)
          .then(text => typeof text === "string" && text.length <= INDEX_VIEW_BYTES
            && new TextEncoder().encode(text).byteLength <= INDEX_VIEW_BYTES ? JSON.parse(text) : null)
          .catch(error => {
            if (this.indexBlobs.get(sha) === pending) this.indexBlobs.delete(sha);
            throw error;
          });
        this.indexBlobs.set(sha, pending);
      }
      const wire = await pending;
      return active() ? wire : null;
    } catch {
      return null; // Optional view. Never delay or replace the existing board on errors.
    } finally {
      clearTimeout(timeout);
    }
  }
  async planConfig() {
    if (globalThis.window?.saFamily) return null;
    const t = `/repos/${this.cfg.owner}/${this.cfg.repo}/contents/config/price_alerts.json?ref=main`;
    try { return JSON.parse(await this.req(t, "application/vnd.github.raw+json")); }
    catch { return null; } // no old plan line is trusted without the current source
  }
  // 같은 문서에서 이미 읽은 수집분을 물려받는다. 이후 refresh()가 새 수집이 있는지 다시 확인한다.
  seed({ head, files, snapshot }) {
    this.head = head;
    this.files = new Map(files.filter(i => i.type === "blob").map(i => [i.path, i.sha]));
    this.blobs.set(this.files.get("market--snapshot.json"), Promise.resolve(snapshot));
  }
  async boardHead() {
    const base = `/repos/${this.cfg.owner}/${this.cfg.repo}`;
    return (await this.req(`${base}/branches/board-data`)).commit.sha;
  }
  async refresh(head) {
    head ??= await this.boardHead();
    if (head === this.head) return false;
    const base = `/repos/${this.cfg.owner}/${this.cfg.repo}`;
    const tree = await this.req(`${base}/git/trees/${head}`);
    const files = new Map(tree.tree.filter(i => i.type === "blob").map(i => [i.path, i.sha]));
    // 읽는 중인 차트를 새 트리로 바꾸기 전에 그 커밋의 시세부터 확인한다.
    const snapshot = await this.json("market", "snapshot", files);
    const previous = await this.json("market", "snapshot");
    if (snapshot || previous) {
      const at = Date.parse(snapshot?.asof);
      if (!Number.isFinite(at) || at < Date.parse(previous?.asof)) return false;
    }
    this.files = files;
    this.head = head;
    return true;
  }
  async collecting() {
    if (globalThis.window?.saFamily || this.cfg.share) throw new GithubBoardError(403, "공유용 수집 차단");
    const path = `/repos/${this.cfg.owner}/${this.cfg.repo}/actions/workflows/board.yml/runs`;
    const states = await Promise.all(["queued", "in_progress"].map(status =>
      this.req(`${path}?status=${status}&per_page=1`)));
    if (states.some(s => !Number.isSafeInteger(s?.total_count) || s.total_count < 0 ||
        (s.total_count === 0 && s.workflow_runs?.length)))
      throw new GithubBoardError(0, "시세 수집 작업 상태를 확인하지 못했어요.");
    const active = states.filter(s => s.total_count);
    if (!active.length) return false;
    // 실행 하나만 특정할 수 있을 때만 조기 종료를 확인한다. 불명확하면 기존 게시 확인만 유지한다.
    const id = active.length === 1 && active[0].total_count === 1 && active[0].workflow_runs?.[0]?.id;
    return { runId: Number.isSafeInteger(id) && id > 0 ? id : null };
  }
  collect(progress, timeout = 300000) {
    this.pending ??= this.collectOnce(progress, timeout).finally(() => { this.pending = null; });
    return this.pending;
  }
  async collectOnce(progress, timeout) {
    let seen = this.head;
    const previous = await this.json("market", "snapshot");
    // 최초 시각이 비었거나 손상된 경우에도 다음 유효한 수집분으로 복구할 수 있다.
    const previousAt = Date.parse(previous?.asof);
    const startAt = Number.isFinite(previousAt) ? previousAt : -Infinity;
    // 조회 실패·권한 오류를 '실행 없음'으로 간주해 POST하지 않는다.
    const active = await this.collecting();
    if (!active) {
      await this.req(
        `/repos/${this.cfg.owner}/${this.cfg.repo}/actions/workflows/board.yml/dispatches`,
        "application/vnd.github+json",
        { method: "POST", body: JSON.stringify({ ref: "main" }) },
      );
    }
    const start = this.now();
    let finished = false, probes = 0, nextProbe = 1;
    while (this.now() - start < timeout) {
      await this.sleep(3000);
      progress(Math.round((this.now() - start) / 1000));
      const head = await this.boardHead();
      if (head !== seen) {
        seen = head;
        // branch를 다시 조회하지 않고, 관측한 커밋 하나에서만 읽는다.
        if (await this.refresh(head)) {
          const next = await this.json("market", "snapshot");
          if (Date.parse(next?.asof) > startAt) return true; // 이력만 바뀐 커밋은 완료가 아니다.
        }
      }
      // 이미 게시를 끝낸 작업의 정리 단계에 합류했을 수 있다. 작업 종료 후에도 게시를 한 번
      // 더 확인한다. 종료 자체를 새 시세로 간주하거나 다시 실행하지 않는다.
      if (finished) throw new GithubBoardError(0, "기존 수집은 끝났지만 표시된 시각 이후 새 시세는 확인되지 않았어요. 다시 수집하려면 새로 불러오기를 눌러 주세요.");
      if (active?.runId && ++probes === nextProbe) {
        nextProbe = nextProbe * 2 + 1; // 1, 3, 7, …번째 게시 확인 뒤에만 보조 조회한다.
        try {
          const path = `/repos/${this.cfg.owner}/${this.cfg.repo}/actions/runs/${active.runId}`;
          const run = await this.req(path, undefined, { signal: AbortSignal.timeout(3000) });
          finished = run.id === active.runId && run.status === "completed";
        } catch { nextProbe = Infinity; } // 보조 조회가 안 되면 기존 게시 확인만 유지한다.
      }
    }
    throw new GithubBoardError(
      0,
      "수집이 5분 안에 끝나지 않았어요. 잠시 뒤 다시 불러와 주세요.",
    );
  }
  json(t, e, files = this.files) {
    let n = files.get(`${t}--${e}.json`);
    if (!n) return Promise.resolve(null);
    let i = this.blobs.get(n);
    if (!i)
      ((i = this.req(
        `/repos/${this.cfg.owner}/${this.cfg.repo}/git/blobs/${n}`,
        "application/vnd.github.raw+json",
      ).then((a) => JSON.parse(a))),
        i.catch(() => this.blobs.delete(n)),
        this.blobs.set(n, i));
    return t === "market" && e === "snapshot" ? i.then(x => applyQuoteExpiry(x, this.now())) : i;
  }
}
