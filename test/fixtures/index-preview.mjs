import { addHeatmap } from "./heatmap.mjs";

export const indexDemoTime = "2026-12-16T03:00:00Z";
const dates = {
  kr: { day: "2026-12-15", valid_until: "2026-12-16T16:30:00+09:00" },
  us: { day: "2026-12-15", valid_until: "2026-12-16T17:00:00-05:00" },
};

export function addIndexPreview(board, wire, state = "ok") {
  const snap = addHeatmap(board, state, dates);
  if (!wire) return snap;
  snap.index_heatmap = structuredClone(wire);
  // The existing synthetic stock fixture deliberately has no Kosdaq chart.
  // Only this preview adds one new local, fictional symbol with its own doc.
  const base = snap.heat_kr[0];
  if (base) {
    const charts = board["heatbars--" + base.doc + ".json"].items;
    const sym = "9KQ001.KQ", doc = "kr-9";
    board["heatbars--" + doc + ".json"] = { items: { [sym]: structuredClone(charts[base.sym]) } };
    snap.heat_kr.push({ ...base, sym, doc, name: "가상코스닥", sector: "바이오" });
  }
  return snap;
}

// Store the synthetic board artefacts exactly where the gated reader looks.
export function indexBoardFiles(board, expiry = {}) {
  const snap = board["market--snapshot.json"];
  const wire = snap.index_heatmap;
  delete snap.index_heatmap;
  if (!wire) return;
  for (const region of ["US", "KR"]) {
    const until = expiry[region] ?? (region === "KR" ? "2026-12-16T06:30:00Z" : "2026-12-16T14:30:00Z");
    const indexes = Object.fromEntries(Object.entries(wire.indexes)
      .filter(([, row]) => row.market === region)
      .map(([id, row]) => [id, { ...row, valid_until: expiry[id] ?? until }]));
    board[`index-heatmap-${region.toLowerCase()}.json`] = { schema: 1, indexes };
  }
}
