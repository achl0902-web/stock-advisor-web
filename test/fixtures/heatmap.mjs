// Entirely synthetic names, market caps and returns. No network or account required.
export const heatTime = "2026-12-02T08:00:00Z";
const scenarios = {
  us: [
    ["반도체", 9500, [4.2, 2.8, 3.7, -1.1, 2.9, 1.6, 1.3, 3.2, -.3, 1.1, 4.8]],
    ["IT", 8100, [-3.8, -2.1, 1.2, -2.5, 0, -3.7, -4.2, -.54, -.8, -2.2]],
    ["커뮤니케이션", 4900, [.2, 1.8, 0, 2.4]], ["소비재", 4000, [-.8, -1.1, .7, -.3, -.9]],
    ["필수소비재", 1300, [2.3, 4.2]], ["헬스케어", 1100, [1.2, .2, .6, -1.98032]],
    ["산업재", 900, [-3.9, -4.7]], ["소재", 470, [0]], ["유틸리티", 120, [-.004]],
  ],
  kr: [
    ["반도체", 1010, [-3.1, -1.5]], ["금융", 290, [3.1, 4.9, 2.9, 3.4, 0, 1.2]],
    ["자동차", 187, [-1.4, 1.2, -.6]], ["산업재", 146, [2.2, 1.4, -1.1, .5]],
    ["바이오", 137, [-2.2, -5.2]], ["2차전지", 126, [3.5, 4.6, 3.1]],
    ["방산·조선", 99, [.7, .9, 1.2, -.6, .1]], ["인터넷", 86, [2, 1]],
    ["소재", 49, [-2.4, -2.8]], ["통신", 47, [0]], ["IT", 22, [1.1]], ["유틸리티", 13, [-2]],
  ],
};

function fakeDays(end, count) {
  const dates = [];
  for (let day = Date.parse(end); dates.length < count; day -= 86400000) {
    const d = new Date(day);
    if (d.getUTCDay() % 6) dates.unshift(d.toISOString().slice(0, 10));
  }
  return dates;
}

export function addHeatmap(board, state = "ok") {
  const snap = board["market--snapshot.json"];
  snap.heat_meta = {};
  for (const market of ["us", "kr"]) {
    const kr = market === "kr", rows = [], excluded = [], stocks = [];
    const days = fakeDays(kr ? "2026-12-02" : "2026-12-01", 180);
    const index = days.length - (state === "stale" ? 2 : 1);
    const date = days[index], prev_date = days[index - 1], expected_date = days.at(-1);
    for (const [sector, size, changes] of scenarios[market]) {
      changes.forEach((change, i) => {
        const n = stocks.length + 1;
        const sym = (kr ? "9SYN" : "SIM") + String(n).padStart(2, "0") + (kr ? ".KS" : "");
        const name = (kr ? ["새봄", "한들", "우주", "봄빛", "달빛", "푸른"] : ["노바", "아르코", "헬릭스", "솔라", "폴라", "레몬"])[i % 6]
          + sector + (i >= 6 ? "랩" : "");
        const cap = Math.round(size * (kr ? 1e12 : 1e9) * 2 * (changes.length - i) / (changes.length * (changes.length + 1)));
        const doc = market + "-" + Math.floor(n / 10);
        const c = days.map((_, t) => {
          const start = kr ? 9000 : 80;
          return +(start * (1 + n / 50 + t / 480 + .07 * Math.sin(t / 7 + n) + .032 * Math.sin(t / 1.7))).toFixed(4);
        });
        c[index] = c[index - 1] * (1 + change / 100);
        const o = c.map((v, t) => c[t - 1] ?? v);
        const bars = board["heatbars--" + doc + ".json"] ??= { items: {} };
        bars.items[sym] = { t: days, o, h: c.map((x, t) => Math.max(x, o[t]) * 1.01),
          l: c.map((x, t) => Math.min(x, o[t]) * .99), c, v: days.map((_, j) => 14000 + j * n) };
        const stock = { sym, name, sector, cap, last: c.at(-1), doc, date: days.at(-1),
          chg: +((c.at(-1) / c.at(-2) - 1) * 100).toFixed(2) };
        stocks.push(stock);
        if (state === "unavailable" || (state === "partial" && (n % 9 === 0 || n === 1))) {
          excluded.push({ sym, name, sector, reason: n % 2 ? "missing" : "no_volume" });
        } else {
          rows.push({ ...stock, date, prev_date, chg_raw: change, chg: +change.toFixed(2), last: c[index] });
        }
      });
    }
    snap["heat_" + market] = stocks;
    snap.heat_meta[market] = {
      scope: "sample", method: "equal", source: "yahoo_adjusted", status: state,
      total: stocks.length, valid: rows.length, expected_valid: state === "stale" ? 0 : rows.length,
      date, prev_date, expected_date, rows, excluded,
      valid_until: kr ? "2026-12-03T16:30:00+09:00" : "2026-12-02T17:00:00-05:00",
    };
  }
  if (state === "legacy") {
    delete snap.heat_meta;
    for (const row of [...snap.heat_kr, ...snap.heat_us]) delete row.date;
  }
  return snap;
}
