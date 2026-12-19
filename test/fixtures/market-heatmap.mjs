// 합성 시장 히트맵 자료(실제 종목·시세 아님). 백엔드 heatmap-kr.json·heatmap-us.json 형식(schema 3).
const KR_SECTORS = [["정보기술", "반도체"], ["산업재", "자본재"], ["헬스케어", "제약 및 바이오"], ["금융 및 부동산", "금융"]];
const US_SECTORS = [["정보기술", "Semiconductors"], ["정보기술", "Application Software"], ["금융", "Banks"], ["헬스케어", "Biotechnology"], ["에너지", "Oil & Gas"]];

// Only the dates exercised by these synthetic tapes are covered.
export function calendarFixture(market, from, through, days) {
  const suffix = market === "KR" ? "+09:00" : "-05:00";
  return { from, through, sessions: Object.fromEntries(days.map(entry => {
    const [date, close] = Array.isArray(entry) ? entry : [entry, market === "KR" ? "15:30" : "16:00"];
    return [date, { open: date + (market === "KR" ? "T09:00:00" : "T09:30:00") + suffix,
      close: date + "T" + close + ":00" + suffix }];
  })) };
}

function wire(market, indexes, { collectedAt, tradeDate, session, missing = [],
  regularCalendar = calendarFixture(market, "2026-12-16", "2026-12-17", ["2026-12-16", "2026-12-17"]) }) {
  const securities = {}, out = {};
  for (const [id, label, count, prefix] of indexes) {
    const members = [];
    const counts = { up: 0, flat: 0, down: 0 };
    let quoted = 0;
    for (let i = 0; i < count; i++) {
      // 앞의 두 종목은 기존 차트가 있는 합성 심볼(test/fixtures/heatmap.mjs)과 같게 둔다.
      const linked = i < 2 && (prefix === "9" || prefix === "S");
      const sym = linked ? (market === "KR" ? "9SYN0" + (i + 1) : "SIM0" + (i + 1))
        : market === "KR" ? prefix + String(i).padStart(5, "0") : prefix + String.fromCharCode(65 + (i % 26)) + Math.floor(i / 26);
      const sid = market + ":" + sym;
      const [sector, industry] = (market === "KR" ? KR_SECTORS : US_SECTORS)[i % (market === "KR" ? 4 : 5)];
      const chg = missing.includes(sym) ? null : ((i * 37) % 9 - 4) * 0.75;
      if (chg !== null) { quoted++; counts[chg > 0 ? "up" : chg < 0 ? "down" : "flat"]++; }
      securities[sid] = { sym, name: (market === "KR" ? "합성종목" : "Synthetic ") + sym, listing: market === "KR" ? (prefix === "9" ? "XKRX" : "XKOS") : "XNAS",
        sector, industry, ...(market === "US" ? { en: "Synthetic " + sym } : {}),
        price: chg === null ? null : 100, prev: chg === null ? null : 100, chg, cap: chg === null ? null : (count - i) * 1e10 };
      members.push(sid);
    }
    out[id] = { label, members, total: count, quoted, counts, source: "합성 구성", effective_date: tradeDate };
  }
  return { schema: 3, market, collected_from: collectedAt.replace(/:\d\dZ$/, ":00Z"), collected_at: collectedAt, duration_s: 4.2, calls: 12,
    trade_date: tradeDate, session, regular_calendar: regularCalendar, provider: "합성 공급자", price_basis: "합성 현재가 · 전일 종가 대비",
    cap_basis: "합성 시가총액", classification: { provider: "합성", taxonomy: "합성 분류", source_url: "https://example.com/" },
    indexes: out, securities };
}

export function marketWires({ kr = {}, us = {} } = {}) {
  return {
    KR: wire("KR", [["kospi200", "코스피 200", 40, "9"], ["kosdaq150", "코스닥 150", 30, "8"]],
      { collectedAt: "2026-12-16T06:45:10Z", tradeDate: "2026-12-16", session: "closed", ...kr }),
    US: wire("US", [["sp500", "S&P 500", 50, "S"], ["nasdaq100", "나스닥 100", 20, "N"]],
      { collectedAt: "2026-12-16T21:20:30Z", tradeDate: "2026-12-16", session: "closed", ...us }),
  };
}


export function holidayWires(date) {
  const old = date === "2026-12-25" ? "2026-12-24" : "2026-12-30";
  const lastUsClose = date === "2026-12-25" ? "13:00" : "16:00";
  return marketWires({
    kr: { collectedAt: old + "T06:45:10Z", tradeDate: old,
      regularCalendar: calendarFixture("KR", old, date, [old]) },
    us: { collectedAt: old + (date === "2026-12-25" ? "T18:20:30Z" : "T21:20:30Z"), tradeDate: old,
      regularCalendar: calendarFixture("US", old, date, [[old, lastUsClose]]) },
  });
}
