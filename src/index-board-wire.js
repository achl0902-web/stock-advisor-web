import { indexNames, indexPoint } from "./index-heat.js";

export const INDEX_VIEW_BYTES = 512_000;
export const INDEX_FEED_SETTING = "sa:index-heatmap:v1";
export const indexRegions = ["US", "KR"];
const paths = { KR: "index-heatmap-kr.json", US: "index-heatmap-us.json" };
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/;

function handle(value, pattern) {
  return typeof value === "string" && pattern.test(value) ? value.toLowerCase() : null;
}
function repository(cfg) {
  const owner = handle(cfg?.owner, /^[a-z0-9][a-z0-9-]{0,38}$/i);
  const repo = handle(cfg?.repo, /^[a-z0-9_.-]{1,100}$/i);
  return owner && repo && repo !== "." && repo !== ".." ? owner + "/" + repo : null;
}

// One explicit owner/repository-bound staging choice. Do not silently follow
// the browser token when its configured repository changes.
export function stagingRepository(cfg, storage) {
  if (globalThis.window?.saFamily || cfg?.share || typeof cfg?.token !== "string" || !cfg.token.trim()) return null;
  const configured = repository(cfg);
  if (!configured) return null;
  try {
    const preference = JSON.parse((storage ?? globalThis.localStorage)?.getItem(INDEX_FEED_SETTING) || "null");
    return preference?.enabled === true && repository(preference) === configured ? configured : null;
  } catch {
    return null;
  }
}

export function indexBlobSha(files, region) {
  if (typeof region !== "string" || !Object.hasOwn(paths, region)) return null;
  const sha = files.get(paths[region]);
  return typeof sha === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(sha) ? sha : null;
}

function expiry(value) {
  const t = typeof value === "string" && utc.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(t) && value.slice(0, 10) === new Date(t).toISOString().slice(0, 10) ? t : NaN;
}

// One signed-in board response carries exactly one region. Source and roster
// links are attribution, never destinations for credentials or ingestion.
export function verifiedIndexRows(wire, region, now = Date.now(), previous = new Map()) {
  if (wire?.schema !== 1 || !indexRegions.includes(region) || !wire.indexes
      || typeof wire.indexes !== "object" || Array.isArray(wire.indexes)) return [];
  const ids = Object.keys(wire.indexes);
  if (ids.some(id => !Object.hasOwn(indexNames, id) || indexNames[id][1] !== region)) return [];
  const rows = [];
  for (const id of ids) {
    const raw = wire.indexes[id];
    const until = expiry(raw?.valid_until);
    if (!Number.isFinite(until) || until <= now) continue;
    const point = indexPoint({ index_heatmap: wire }, id, now);
    if (!point || point.at >= until) continue;
    const last = previous.get(id);
    if (last && (point.at < last.at || point.date < last.date || point.effective < last.effective
      || point.at === last.at && (until > last.until || (last.session === "close" && point.session !== "close")))) continue;
    rows.push({ id, raw, at: point.at, date: point.date, effective: point.effective, session: point.session, until });
  }
  return rows;
}
