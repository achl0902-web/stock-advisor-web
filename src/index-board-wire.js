import { indexNames, indexPoint } from "./index-heat.js";
import { cohortPoint } from "./index-cohort.js";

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
function stagingPreference(cfg, storage) {
  if (globalThis.window?.saFamily || cfg?.share || typeof cfg?.token !== "string" || !cfg.token.trim()) return null;
  const configured = repository(cfg);
  if (!configured) return null;
  try {
    const preference = JSON.parse((storage ?? globalThis.localStorage)?.getItem(INDEX_FEED_SETTING) || "null");
    return preference?.enabled === true && repository(preference) === configured
      && (!Object.hasOwn(preference, "region") || preference.region === "KR")
      ? { repo: configured, cohort: preference.cohort === true, region: preference.region ?? null } : null;
  } catch {
    return null;
  }
}

export function stagingRepository(cfg, storage) {
  return stagingPreference(cfg, storage)?.repo ?? null;
}

export function stagingCohort(cfg, storage) {
  return stagingPreference(cfg, storage)?.cohort === true;
}

export function stagingRegion(cfg, storage) {
  return stagingPreference(cfg, storage)?.region ?? null;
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

const clockKey = (id, version) => version + ":" + id;

export function rememberIndexObservation(history, row) {
  const { raw: _, point: __, ...stamp } = row, clock = clockKey(row.id, row.version);
  history.set(row.id, stamp);
  const last = history.get(clock);
  // Preserve same-date milestones across unavailable or source-unknown cohorts.
  if (row.at === null && last?.at != null && row.date === last.date) return;
  const sameDate = last?.date === row.date;
  history.set(clock, { ...stamp, sourceAt: row.sourceAt ?? (sameDate ? last.sourceAt : null) });
}

// One signed-in board response carries exactly one region. Source and roster
// links are attribution, never destinations for credentials or ingestion.
export function verifiedIndexRows(wire, region, now = Date.now(), previous = new Map(), allowCohort = false) {
  const version = wire?.schema;
  if (version !== 1 && !(version === 2 && allowCohort)
      || !indexRegions.includes(region) || !wire.indexes
      || typeof wire.indexes !== "object" || Array.isArray(wire.indexes)) return [];
  const ids = Object.keys(wire.indexes);
  if (ids.some(id => !Object.hasOwn(indexNames, id) || indexNames[id][1] !== region)) return [];
  const rows = [];
  for (const id of ids) {
    const raw = wire.indexes[id];
    const point = version === 2 ? cohortPoint(wire, id, now) : indexPoint({ index_heatmap: wire }, id, now);
    const until = version === 2 ? point?.until : expiry(raw?.valid_until);
    if (!point || !Number.isFinite(until) || until <= now || point.at !== null && point.at >= until) continue;
    const latest = previous.get(id);
    const last = previous.get(clockKey(id, version)) ?? ((latest?.version ?? 1) === version ? latest : null);
    if (latest && (point.date < latest.date || point.effective < latest.effective)
      || last && point.at !== null && last.at !== null && (point.at < last.at || point.at === last.at
        && (until > last.until || (last.session === "close" && point.session !== "close")))
      || last && point.sourceAt != null && last.sourceAt != null && point.sourceAt < last.sourceAt) continue;
    rows.push({ id, raw, point, version, at: point.at, date: point.date, effective: point.effective,
      session: point.session, until, sourceAt: point.sourceAt ?? null });
  }
  return rows;
}
