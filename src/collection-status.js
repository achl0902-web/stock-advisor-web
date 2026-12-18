// The 2026 dispatch endpoint returns an immutable run ID. Never guess the
// caller's run from the latest timestamp, title or another user's failure.
export function dispatchId(receipt) {
  const id = receipt?.workflow_run_id;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

const failed = (collectionKind, message) => ({ done: true, collectionKind, message });
const NO_DETAIL = failed("failed", "GitHub Actions 수집 작업이 실패했어요.");
const terminal = { done: true };

// A runnerless job can have started_at and completed_at. Neither duration
// nor billing alone identifies *this* request. Do not parse or display logs.
function classify(run, report, market) {
  const job = report?.jobs?.[0];
  if (report?.total_count !== 1 || report.jobs?.length !== 1 ||
      !job || job.name !== (market ? "run" : "snapshot") || job.run_id !== run.id ||
      !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1 ||
      job.run_attempt !== run.run_attempt || job.head_branch !== "main" ||
      !/^[0-9a-f]{40}$/.test(run.head_sha) || job.head_sha !== run.head_sha ||
      job.status !== "completed" || job.conclusion !== "failure" ||
      !Array.isArray(job.steps)) return NO_DETAIL;
  if (job.runner_id === 0 && job.runner_name === "" && !job.steps.length) {
    return failed("runner", "GitHub Actions 실행기가 배정되지 않았어요.");
  }
  if (job.steps.length) {
    if (!market && job.steps.some(step => step?.name === "시세 데이터 품질 게이트(게시 후)" &&
        step.conclusion === "failure")) return failed("quality", "게시된 시세가 품질 검사를 통과하지 못했어요.");
    return failed("execution", "수집 작업이 시작된 뒤 실패했어요.");
  }
  return NO_DETAIL;
}

// Only subordinate status requests are optional. A missing/old-format API
// response must never trigger a second dispatch, or interrupt data polling.
export async function inspectRun(board, id, { market = null, joined = false } = {}) {
  const root = `/repos/${board.routes?.executor ?? (board.cfg.owner + "/" + board.cfg.repo)}/actions/runs/${id}`;
  const get = path => board.req(path, undefined, { signal: AbortSignal.timeout(3000) });
  let run;
  try { run = await get(root); } catch { return null; }
  if (run?.id !== id) return { done: false };
  if (run.status !== "completed") return { done: false, status: run.status };
  const expected = market ? "market-heatmap.yml" : "board.yml";
  if (run.path !== ".github/workflows/" + expected || run.head_branch !== "main" ||
      (!joined && run.event !== "workflow_dispatch") ||
      (market && run.display_title !== "market heatmap " + market.toLowerCase())) {
    // Prior board versions also supported joining a single known run without metadata.
    return joined && !run.path && !run.head_branch ? terminal : null;
  }
  if (run.conclusion !== "failure") return terminal;
  try { return classify(run, await get(root + "/jobs"), market); }
  catch { return NO_DETAIL; }
}
