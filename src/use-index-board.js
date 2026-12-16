import * as React from "react";
import { indexNames } from "./index-heat.js";
import { INDEX_FEED_SETTING, indexRegions, rememberIndexObservation, verifiedIndexRows } from "./index-board-wire.js";

export const SAMPLE_US = "sample-us";

const active = () => !window.saFamily && !window.saShell?.hidden && document.visibilityState === "visible";

// Keep the optional wire outside the market snapshot, account models, price
// refresh, and chart registry. Only the mounted heatmap consumes this hook.
export function useIndexBoard(board) {
  const [choice, choose] = React.useState(null);
  const [slots, setSlots] = React.useState({});
  const [visit, recheck] = React.useReducer(n => n + 1, 0);
  const [, refreshClock] = React.useReducer(n => n + 1, 0);
  const history = React.useRef({ board: null, repo: null, latest: new Map() });
  const repo = board?.indexStagingRepository?.(), enabled = !!repo;
  const refs = Object.fromEntries(indexRegions.map(m => [m, enabled ? board.indexFile(m) : null]));
  const allowCohort = !!board?.indexStagingCohort?.(), koreaOnly = board?.indexStagingRegion?.() === "KR";
  const now = Date.now(), values = {}, deadlines = [], expired = [];
  for (const region of indexRegions) {
    const slot = slots[region];
    if (!refs[region] || slot?.board !== board || slot.repo !== repo || slot.sha !== refs[region] || slot.allowCohort !== allowCohort) continue;
    for (const row of slot.rows) {
      if ((row.at === null || row.at <= now) && now < row.until) {
        values[row.id] = row.point;
        deadlines.push(row.until);
      } else if (row.version === 2 && now >= row.until) expired.push(row.id);
    }
  }
  const initial = Object.keys(indexNames).find(id => Object.hasOwn(values, id));
  const allowed = choice === SAMPLE_US ? koreaOnly : (!koreaOnly || indexNames[choice]?.[1] === "KR");
  const chosen = (allowed ? choice : null) ?? initial;
  const region = chosen ? indexNames[chosen]?.[1] : indexRegions.find(m => refs[m]
    && (slots[m]?.board !== board || slots[m].repo !== repo || slots[m].sha !== refs[m] || slots[m].allowCohort !== allowCohort || slots[m].visit !== visit));
  const sha = refs[region];
  const stamp = slots[region];
  const needsRead = enabled && !!sha && (stamp?.board !== board || stamp.repo !== repo || stamp.sha !== sha
    || stamp.allowCohort !== allowCohort || (stamp.rows.length === 0 && stamp.visit !== visit));
  const deadline = deadlines.length ? Math.min(...deadlines) : null;

  React.useEffect(() => {
    if (!board) return;
    const onVisit = () => { if (active()) recheck(); };
    const onSetting = e => {
      if (e.key === INDEX_FEED_SETTING || e.key === "sa:settings" || e.key === "sa:view" || e.key === null) recheck();
    };
    document.addEventListener("visibilitychange", onVisit);
    window.addEventListener("sa:market-shown", onVisit);
    window.addEventListener("storage", onSetting);
    return () => {
      document.removeEventListener("visibilitychange", onVisit);
      window.removeEventListener("sa:market-shown", onVisit);
      window.removeEventListener("storage", onSetting);
    };
  }, [board]);

  React.useEffect(() => {
    if (!needsRead || !active()) return;
    let canceled = false;
    board.readIndexHeatmap(region, sha).then(raw => {
      if (canceled || !active() || board.indexStagingRepository() !== repo || board.indexFile(region) !== sha
        || !!board.indexStagingCohort?.() !== allowCohort) return;
      if (history.current.board !== board || history.current.repo !== repo)
        history.current = { board, repo, latest: new Map() };
      const rows = verifiedIndexRows(raw, region, Date.now(), history.current.latest, allowCohort);
      for (const row of rows) rememberIndexObservation(history.current.latest, row);
      setSlots(current => ({ ...current, [region]: { board, repo, sha, visit, rows, allowCohort } }));
    }).catch(() => {});
    return () => { canceled = true; };
  }, [board, repo, region, sha, enabled, needsRead, visit, allowCohort]);

  React.useEffect(() => {
    if (deadline == null) return;
    const timeout = setTimeout(refreshClock, Math.max(1, Math.min(2_147_483_647, deadline - Date.now())));
    return () => clearTimeout(timeout);
  }, [deadline]);

  return { points: initial ? values : null, choice: chosen, choose, expired, koreaOnly };
}
