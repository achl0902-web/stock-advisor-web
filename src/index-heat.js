export const indexNames = {
  nasdaq100: ["나스닥 100", "US"],
  sp500: ["S&P 500", "US"],
  kospi200: ["코스피 200", "KR"],
  kosdaq150: ["코스닥 150", "KR"],
};
export const zero = () => ({ down: 0, flat: 0, up: 0 });
export const sign = (target, change) => target[change < 0 ? "down" : change > 0 ? "up" : "flat"]++;

export function indexChart(row, country, registry, files = null) {
  const key = row?.chart ?? (country === "KR" && files ? row?.localChart : null);
  const item = key && registry.get(key);
  if (!item || item.country !== country || item.sym !== key) return null;
  if (row.chart) return key; // existing explicit link behavior

  // The board tree is already loaded for the ordinary chart. Match existing
  // watch/heat archives only; don't derive a document or query a new source.
  const col = item.kind === "watch" ? "bars" : item.kind === "heat" ? "heatbars" : null;
  if (!col || item.col !== col || typeof item.doc !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(item.doc)
      || item.doc.includes("..")) return null;
  return files.has(`${col}--${item.doc}.json`) || (col === "bars" && files.has(`barsrecent--${item.doc}.json`)) ? key : null;
}

