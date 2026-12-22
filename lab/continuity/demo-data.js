// 가상 데이터만 만든다. 회사·가격·계좌·판단은 모두 지어낸 값이며 실제 저장소를 읽지 않는다.
// 운영 화면이 읽는 파일 형식(config/·runs/·reports/·board-data)과 같은 모양이라 화면 코드를 고치지 않고 띄운다.
const DAY = 86400000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

export function demoFiles(now = Date.now()) {
  const kst = ms => iso(ms + 9 * 3600000);
  const today = kst(now);
  let last = Date.parse(today);
  while ([0, 6].includes(new Date(last).getUTCDay())) last -= DAY;
  const days = [];
  for (let d = last; days.length < 520; d -= DAY) if (![0, 6].includes(new Date(d).getUTCDay())) days.unshift(iso(d));
  const n = days.length, end = days.at(-1), ago = k => days[n - 1 - k];

  // [코드, 이름, 시장, 시작가, 끝가, 흔들림, 씨앗]
  const STOCKS = [
    ["HBSEMI", "한빛반도체", "KR", 61200, 98400, .019, 11], ["GRSHIP", "가람조선해양", "KR", 88000, 143500, .021, 23],
    ["NOVA", "노바 컴퓨팅", "US", 94.2, 171.36, .022, 37], ["ORBT", "오빗 로보틱스", "US", 58.1, 49.72, .026, 41],
    ["SAEBOM", "새봄금융지주", "KR", 44100, 57300, .011, 53], ["NURI", "누리바이오", "KR", 31200, 46850, .028, 67],
    ["LUMEN", "루멘 테라퓨틱스", "US", 21.4, 33.18, .03, 71], ["HANGYEOL", "한결제약", "KR", 72500, 64900, .017, 83],
    ["KRBOND", "온누리 국채10년", "KR", 101200, 108700, .003, 97], ["GLOBAL", "온누리 글로벌500", "KR", 15320, 21480, .009, 101],
    ["ONGYEOL", "온결에너지", "KR", 28700, 36150, .02, 113], ["PIVOT", "피벗 클라우드", "US", 133, 118.4, .02, 127],
  ];
  const px = {}, bars = {}, meta = {};
  for (const [code, name, market, a, b, vol, seed] of STOCKS) {
    const r = rng(seed), noise = [0];
    for (let i = 1; i < n; i++) noise.push(noise[i - 1] * .985 + (r() + r() + r() - 1.5) * vol * 1.5);
    const tail = noise[n - 1], digits = market === "US" ? 2 : 0, unit = market === "US" ? .01 : b > 50000 ? 100 : 10;
    const c = noise.map((x, i) => +(Math.round(Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * i / (n - 1) + x - tail * i / (n - 1)) / unit) * unit).toFixed(digits));
    const o = c.map((v, i) => i ? c[i - 1] : v);
    const wig = () => 1 + r() * vol * .6;
    px[code] = c; meta[code] = { name, market, cur: market === "US" ? "USD" : "KRW" };
    bars[code] = { sym: code, d: { t: days, o, c, h: c.map((v, i) => +(Math.max(v, o[i]) * wig()).toFixed(digits)), l: c.map((v, i) => +(Math.min(v, o[i]) / wig()).toFixed(digits)), v: c.map(() => Math.round(2e5 + r() * 9e5)) } };
  }
  const fr = rng(7); let fxv = 1352; const fx = days.map((_, i) => +(fxv += (fr() - .5) * 9 + (1394 - fxv) * .004).toFixed(1));

  // 보유: [종목, 수량, 평단]. steps는 수량이 바뀐 날
  const ACCOUNTS = {
    main: { label: "주 계좌", cash: 8420000, usd: 3120.5, steps: [[0, { HBSEMI: 120, NOVA: 150, SAEBOM: 260 }], [210, { HBSEMI: 120, NOVA: 150, SAEBOM: 260, GRSHIP: 90 }], [390, { HBSEMI: 180, NOVA: 150, SAEBOM: 260, GRSHIP: 90, ORBT: 120 }]], avg: { HBSEMI: 68300, NOVA: 101.7, SAEBOM: 45200, GRSHIP: 96400, ORBT: 57.9 }, flows: { 120: 5000000, 210: 7000000, 390: 12000000 } },
    bio: { label: "바이오 계좌", cash: 2150000, usd: 840, steps: [[0, { NURI: 310, LUMEN: 280 }], [260, { NURI: 420, LUMEN: 280, HANGYEOL: 85 }]], avg: { NURI: 34100, LUMEN: 22.8, HANGYEOL: 70900 }, flows: { 260: 9000000 } },
    pension: { label: "퇴직연금 DC", cash: 1830000, usd: 0, steps: [[0, { KRBOND: 140, GLOBAL: 1450 }]], avg: { KRBOND: 101900, GLOBAL: 15980 }, flows: { 60: 1200000, 190: 1200000, 320: 1200000, 450: 1200000 } },
  };
  const won = (s, i) => px[s][i] * (meta[s].cur === "USD" ? fx[i] : 1);
  const worth = { t: days, v: {}, f: {}, pos: {}, px: Object.fromEntries(Object.keys(px).map(s => [s, [0, px[s]]])), cur: Object.fromEntries(Object.keys(meta).map(s => [s, meta[s].cur])), fx, realized: {}, income: {}, realized_usd: {}, income_usd: {}, trades: { main: true, bio: true }, events: {} };
  for (const [k, a] of Object.entries(ACCOUNTS)) {
    const at = i => a.steps.filter(([s]) => s <= i).at(-1)[1];
    const cash = [];
    for (let i = n - 1, c = a.cash; i >= 0; i--) { // 끝 잔고에서 거꾸로: 입금과 매수를 되돌린다
      cash[i] = c;
      const step = a.steps.find(([s]) => s === i);
      if (i && step) { const prev = at(i - 1); for (const [s, q] of Object.entries(step[1])) c += (q - (prev[s] || 0)) * won(s, i); }
      c -= a.flows[i] || 0;
      if (c < 4e5) { a.flows[i] = (a.flows[i] || 0) + Math.round((c - 4e5) / 1e4) * 1e4; c = 4e5; }
    }
    worth.f[k] = days.map((_, i) => i ? Math.round(a.flows[i] || 0) : 0);
    worth.v[k] = days.map((_, i) => Math.round(Object.entries(at(i)).reduce((s, [c, q]) => s + q * won(c, i), 0) + cash[i] + a.usd * fx[i]));
    worth.pos[k] = [];
    days.forEach((_, i) => { const key = JSON.stringify([at(i), Math.round(cash[i])]); if (key !== worth.pos[k].key) { worth.pos[k].push([i, at(i), Math.round(cash[i]), a.usd, a.avg]); worth.pos[k].key = key; } });
    delete worth.pos[k].key;
    worth.realized[k] = k === "main" ? [[ago(148), "SAEBOM", 412000], [ago(61), "NOVA", 1283000]] : [];
    worth.income[k] = k === "main" ? [[ago(180), "SAEBOM", 221000], [ago(88), "SAEBOM", 221000]] : [];
    worth.realized_usd[k] = worth.realized[k].map(([d, s, v]) => [d, s, v / 1390]);
    worth.income_usd[k] = worth.income[k].map(([d, s, v]) => [d, s, v / 1390]);
  }
  const accounts = Object.fromEntries(Object.entries(ACCOUNTS).map(([k, a]) => [k, { label: a.label, cash_krw: a.cash, cash_usd: a.usd, ...(k === "pension" ? { risk_asset_max_pct: 70, safe_assets: { KRBOND: true } } : {}),
    holdings: Object.entries(a.steps.at(-1)[1]).map(([symbol, qty]) => ({ symbol, qty, market: meta[symbol].market, currency: meta[symbol].cur, avg_price: a.avg[symbol] })) }]));

  const lv = (code, k) => { const v = px[code].at(-1) * k; return meta[code].market === "US" ? +v.toFixed(2) : Math.round(v / 100) * 100; };
  const alert = (code, account, rows, dates = []) => ({ code, name: meta[code].name, account, market: meta[code].market, alerts: [...rows.map(([k, op, msg], i) => ({ id: `${code}-${i}`, price: lv(code, k), op, msg })), ...dates.map(([d, msg], i) => ({ id: `${code}-d${i}`, date: iso(Date.parse(today) + d * DAY), msg }))] });
  const alerts = { items: [
    alert("HBSEMI", "주 계좌", [[.987, ">=", "1차 차익 구간 도달: 수주 잔고가 늘었는지 확인하고 보유분의 3분의 1을 줄일지 다시 판단한다."], [1.12, ">=", "2차 차익 구간: 전 고점 부근이라 거래량을 함께 본다."], [.86, "<=", "추가 매수 검토: 실적 추정이 유지될 때만 본다."]], [[9, "실적 발표: 가이던스가 낮아지면 1차 차익 구간을 앞당긴다."]]),
    alert("NOVA", "주 계좌", [[.94, "<=", "2차 매수 관심: 서버 수요 전망이 그대로면 예정 수량의 절반을 본다."], [1.18, ">=", "비중 점검: 한 종목 비중이 30%를 넘는지 본다."]]),
    alert("ORBT", "주 계좌", [[1.015, "<=", "손실 점검 구간: 출하 일정이 늦어졌는지 공시로 확인한다."], [.88, "<=", "투자 논지 재검토: 이 가격 아래면 판단을 새로 쓴다."]]),
    alert("GRSHIP", "주 계좌", [[.91, "<=", "추가 매수 관심: 선가 지수가 유지되는지 본다."]]),
    alert("NURI", "바이오 계좌", [[1.09, ">=", "임상 발표 전 비중 축소: 발표 일정이 확정되면 다시 계산한다."], [.82, "<=", "추가 매수 관심: 임상 일정이 그대로일 때만."]], [[16, "임상 2상 중간 결과: 발표 전날까지 비중을 정한다."]]),
    alert("ONGYEOL", "주 계좌", [[.95, "<=", "첫 매수 관심: 보유하지 않은 종목. 정제 마진을 먼저 본다."]]),
    alert("PIVOT", "주 계좌", [[.9, "<=", "첫 매수 관심: 재계약률을 확인한다."]]),
  ] };
  const openOrders = { orders: [
    { code: "NOVA", name: "노바 컴퓨팅", account: "주 계좌", market: "US", side: "buy", limit: lv("NOVA", .955), qty: 20, expires: iso(Date.parse(today) + 4 * DAY) },
    { code: "HBSEMI", name: "한빛반도체", account: "주 계좌", market: "KR", side: "sell", limit: lv("HBSEMI", 1.035), qty: 40, expires: iso(Date.parse(today) + DAY) },
  ] };

  const raw = { "config/accounts.json": accounts, "config/price_alerts.json": alerts, "config/open_orders.json": openOrders, "reports/alerts_state.json": { checked_at: new Date(now - 9 * 60000).toISOString(), quotes: {}, fired: {} }, "config/scorecard_notes.json": {} };
  const kinds = ["split_buy", "hold", "trim", "buy", "hold", "split_buy", "sell"], score = [];
  const RUNS = ["HBSEMI", "NOVA", "ORBT", "NURI", "SAEBOM", "HBSEMI", "GRSHIP", "LUMEN", "NOVA", "KRBOND", "ONGYEOL", "HBSEMI", "HANGYEOL", "NOVA", "ORBT", "GRSHIP", "NURI", "SAEBOM", "PIVOT", "HBSEMI", "GLOBAL", "LUMEN", "NOVA", "NURI", "GRSHIP", "ORBT"];
  RUNS.forEach((s, i) => {
    const back = 1 + i * 5 + (i % 3), d = ago(back), hh = ["0912", "1534", "2241"][i % 3], id = `${d.replaceAll("-", "")}-${hh}-${s}`, dir = `runs/${id}/`;
    const at = `${d}T${hh.slice(0, 2)}:${hh.slice(2)}:00+09:00`, m = meta[s], price = px[s][n - 1 - back], decision = kinds[i % 7], cur = m.cur, f = k => cur === "US" || cur === "USD" ? +(price * k).toFixed(2) : Math.round(price * k / 100) * 100;
    const acc = Object.keys(ACCOUNTS).find(k => s in ACCOUNTS[k].steps.at(-1)[1]) || "main", qty = Math.max(4, Math.round(2400000 / (price * (cur === "USD" ? 1390 : 1))));
    const side = ["trim", "sell"].includes(decision) ? "sell" : "buy";
    const order = (leg, k, q) => ({ leg, side, limit_price: f(k), qty: q, amount_local: f(k) * q, amount_krw: f(k) * q * (cur === "USD" ? 1390 : 1) });
    raw[dir + "brief.json"] = { meta: { symbol: s, name: m.name, market: m.market, currency: cur, exchange: m.market === "US" ? "NASDAQ" : "KOSPI", collected_at: at }, quote: { price, asof: at } };
    raw[dir + "final_decision.json"] = { decision, confidence: 3 + (i % 3), rationale: "가상 판단입니다. 화면 확인용으로 지어냈습니다." };
    raw[dir + "plan.json"] = { session: m.market === "US" ? "미국 정규장" : "정규장", price_now: price, currency: cur, qty_unit: "주", planned_krw: 2400000, weight_after_pct: 12.4 + i % 5, qty_after: (ACCOUNTS[acc].steps.at(-1)[1][s] || 0) + (side === "buy" ? qty : -qty / 2 | 0),
      orders: decision === "hold" ? [] : decision === "split_buy" ? [order("1차 매수", .985, qty / 2 | 0), order("2차 매수", .94, qty / 2 | 0)] : [order(side === "sell" ? "비중 축소" : "매수", side === "sell" ? 1.02 : .99, qty / 2 | 0)],
      watch: [{ leg: "추가 매수 관심", center: f(.88), odds: { days: 21, touch_pct: 34 } }], notes: i === 0 ? ["실적 발표 전이라 예정 수량의 절반만 계획했습니다."] : [] };
    raw[dir + "account.json"] = { id: acc, holdings: [] };
    raw[dir + "premortem.json"] = { verdict: "pass" };
    raw[dir + "report.md"] = `**결론**\n\n${m.name}은 지금 가격에서 ${decision === "hold" ? "새로 사지 않고 지켜본다" : side === "sell" ? "일부를 줄인다" : "나누어 산다"}. 이 글은 화면 확인용 가상 리포트다.\n\n**핵심 근거**\n\n- 최근 분기 매출은 1년 전보다 18% 늘었고 영업이익률은 14.2%로 유지됐다.\n- 주가는 200일 평균보다 9% 높다. 추격 매수의 이점이 크지 않다.\n- 수주 잔고가 다음 네 분기 매출의 1.3배다.\n\n**틀릴 수 있는 이유**\n\n- 고객사 한 곳이 매출의 31%를 차지한다. 발주가 한 분기 밀리면 실적 추정이 바로 낮아진다.\n- 환율이 5% 내리면 영업이익이 약 4% 줄어든다.\n\n**다시 볼 조건**\n\n- 다음 실적 발표에서 매출 전망이 낮아질 때\n- 관심가에 닿았을 때\n\n가상 데이터 · 투자 판단에 쓰지 않습니다.`;
    raw[dir + "checks.json"] = [{ item: "지정가가 호가 단위에 맞음", ok: true }, { item: "주문 금액이 현금 안에 있음", ok: true }, { item: "한 종목 비중 한도", ok: i % 6 !== 2, detail: i % 6 === 2 ? "한도까지 1.2%p 남음" : "" }];
    if (i > 0) { const now_ = px[s].at(-1) / price - 1, b = .012 * back / 20, ex = now_ - b, dir2 = side === "sell" ? -1 : 1; const row = (days_, r_, b_) => ({ date: end, days: days_, ret: r_, bench: b_, excess: r_ - b_, hit: decision === "hold" ? r_ - b_ < 0 : (r_ - b_) * dir2 > 0, mae: .04, ...(decision.includes("buy") ? { planned: 1, fill_rate: .5, filled: ["1차 매수"], plan_ret: r_ * .6, lump_ret: r_ } : {}) });
      score.push({ run: id, symbol: s, name: m.name, at, decision, h: { ...(back > 5 ? { 5: row(5, px[s][n - 1 - back + 5] / price - 1, .003) } : {}), ...(back > 21 ? { 21: row(21, px[s][n - 1 - back + 21] / price - 1, .012) } : {}), now: row(back, now_, b) } }); void ex; }
  });
  raw["reports/scorecard.json"] = score;
  const ev = (d, time, title, kind, sub, code) => ({ date: iso(Date.parse(today) + d * DAY), time, title, kind, sub, code });
  raw["reports/events.json"] = { items: [ev(1, "22:30", "미국 소비자물가(CPI)", "cpi"), ev(2, "04:00", "미국 기준금리 결정(FOMC)", "fomc"), ev(3, "21:30", "유럽중앙은행 금리 결정", "ecb"), ev(5, null, "선물·옵션 동시 만기", "options_expiry"), ev(8, "22:30", "미국 고용보고서", "jobs"), ev(9, "16:00", "한빛반도체 실적 발표", "earnings", "", "HBSEMI"), ev(12, "22:30", "미국 소매판매", "retail"), ev(17, null, "새해 첫날 휴장", "holiday")] };
  raw["etfwatch/reports/426020.md"] = `# ETF 구성 변경 이력\n- 데이터: ${end}\n## 리밸런싱 일지\n### ${ago(4)} 회전율 5.0% 종목 수 41→42 지수 노출 88→86%\n- **신규 편입** (1): 노바 컴퓨팅 (NOVA US) 0.0% → 2.4%\n- **비중 축소** (1): 피벗 클라우드 (PIVOT US) 3.1% → 1.9%\n### ${ago(25)} 회전율 3.2% 종목 수 42→41 지수 노출 87→88%\n- **전량 편출** (1): 오빗 로보틱스 (ORBT US) 1.2% → 0.0%\n`;
  raw["etfwatch/reports/426020_eval.md"] = "## 기간별 결과\n- 화면 확인용 가상 평가\n\n최근 리밸런싱 뒤 성과를 지어낸 값으로 채웠습니다.";

  const code2acc = c => Object.entries(ACCOUNTS).filter(([, a]) => c in a.steps.at(-1)[1]).map(([account, a]) => ({ account, qty: a.steps.at(-1)[1][c], avg: a.avg[c] }));
  const watch = STOCKS.map(([c, name, market]) => { const p = px[c]; return { code: c, yf: c, doc: c, name, market, last: p[n - 1], prev: p[n - 2], chg_pct: (p[n - 1] / p[n - 2] - 1) * 100, date: market === "US" ? ago(1) : end, spark: p.slice(-60), accounts: code2acc(c), orders: [], levels: [],
    fills: c === "HBSEMI" ? [] : [], lines: (alerts.items.find(x => x.code === c)?.alerts || []).filter(a => a.price).map(a => ({ price: a.price, label: a.msg.split(":")[0].replace(" 도달", "") })) }; });
  const ser = (seed, a, b, vol) => { const r = rng(seed), o = [0]; for (let i = 1; i < n; i++) o.push(o[i - 1] * .98 + (r() - .5) * vol); return o.map((x, i) => +(Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * i / (n - 1) + x)).toFixed(2)); };
  const MACRO = [["^NDX", "나스닥100", 5, 19800, 26410, .03], ["^GSPC", "S&P 500", 9, 5500, 7020, .02], ["^KS11", "코스피", 13, 2610, 3980, .026], ["KRW=X", "원/달러", 0], ["^TNX", "미 10년 금리", 17, 4.2, 4.05, .03], ["GC=F", "금", 19, 2500, 4120, .018]];
  const board = {};
  const macro = MACRO.map(([sym, name, seed, a, b, vol]) => { const s = sym === "KRW=X" ? fx : ser(seed, a, b, vol), doc = sym.replace(/[^\w]/g, "_"); if (sym !== "^NDX") board[`bars--${doc}.json`] = { sym, d: { t: days, o: s.map((v, i) => i ? s[i - 1] : v), h: s.map(v => v * 1.004), l: s.map(v => v * .996), c: s, v: s.map(() => 0) } }; return { sym, name, doc, group: "지수", last: s[n - 1], prev: s[n - 2], chg_pct: (s[n - 1] / s[n - 2] - 1) * 100, date: end, spark: s.slice(-60) }; });
  // 나스닥100 긴 일봉: 과거 큰 하락 모양만 흉내 낸 가상 경로
  const long = []; for (let d = Date.parse("1999-06-01"); d <= last; d += DAY) if (![0, 6].includes(new Date(d).getUTCDay())) long.push(iso(d));
  const falls = [["2000-03-27", .52, 260, 900], ["2007-10-31", .5, 270, 520], ["2020-02-19", .29, 23, 80], ["2021-11-19", .35, 230, 300], ["2025-02-19", .23, 34, 70], [ago(27), .084, 22, 999]].map(([d, depth, down, up]) => ({ i: long.findIndex(x => x >= d), depth, down, up })), lr = rng(3); let w = 0;
  const nd = long.map((_, i) => { w = w * .9 + (lr() - .5) * .014; let k = 1; for (const x of falls) { const j = i - x.i; if (x.i >= 0 && j > 0) k *= 1 - x.depth * (j <= x.down ? Math.sin(j / x.down * Math.PI / 2) : Math.max(0, 1 - (j - x.down) / x.up)); } const near = falls.some(x => i === x.i); return +(2000 * Math.exp(i / long.length * 2.65) * k * (near ? 1.03 : 1 + Math.min(.004, w))).toFixed(2); });
  Object.assign(macro[0], { last: nd.at(-1), prev: nd.at(-2), chg_pct: (nd.at(-1) / nd.at(-2) - 1) * 100, spark: nd.slice(-60) });
  board["bars--_NDX.json"] = { sym: "^NDX", d: { t: long, o: nd, h: nd, l: nd, c: nd, v: nd.map(() => 0) } };
  const heat = (arr, sfx) => arr.map(([name, sector, cap, chg], i) => ({ sym: `H${sfx}${i}`, name, sector, cap, chg, last: 100 + i, date: end, doc: null }));
  const snap = { asof: new Date(now - 6 * 60000).toISOString(), watch, macro, errors: [], stale_quotes: [], plan_lines: {},
    heat_us: heat([["노바", "반도체", 42e11, 1.8], ["아틀라스", "플랫폼", 36e11, -.6], ["메리디언", "소프트웨어", 33e11, .9], ["코발트", "전자상거래", 22e11, -1.4], ["오리온", "반도체", 13e11, 2.7], ["베가", "미디어", 9e11, .3], ["피벗", "소프트웨어", 5e11, -2.2], ["루멘", "바이오", 2.4e11, 1.1], ["오빗", "로봇", 1.8e11, -3.1]], "U"),
    heat_kr: heat([["한빛반도체", "반도체", 520e12, 1.6], ["가람조선", "조선", 96e12, 2.1], ["새봄금융", "금융", 61e12, -.4], ["온결에너지", "에너지", 44e12, -1.2], ["누리바이오", "바이오", 28e12, 3.4], ["한결제약", "바이오", 19e12, -.9]], "K") };
  snap.history_asof = snap.history_source_asof = snap.asof; snap.quality = "ok";
  worth.asof = new Date(Math.floor(Date.parse(snap.asof) / 60000) * 60000).toISOString(); worth.missing = [];
  snap.required_quotes = Object.fromEntries([...watch.map(x => [x.yf, x.date]), ...macro.map(x => [x.sym, x.date])]);
  snap.quote_valid_until = Object.fromEntries(Object.keys(snap.required_quotes).map(s => [s, "2099-01-01T00:00:00Z"]));
  for (const c of Object.keys(bars)) { board[`bars--${c}.json`] = bars[c]; board[`barsrecent--${c}.json`] = bars[c]; }
  Object.assign(board, { "market--snapshot.json": snap, "networth--history.json": worth });
  const strategy = { date: end, regime: "out", next: "out", axes: [true, false, true, true], votes: 3, fresh: { valid_until: "2099-01-01", data_last: end }, forecast: { v: 2, date: end, H: 60, ck: [5, 10, 20, 40, 60], items: [{ k: "regime", now: 0, date: iso(Date.parse(today) + 11 * DAY), q1: today, q3: iso(Date.parse(today) + 30 * DAY), p: 5, cdf: [.3, .5, .8, .9, .95] }] } };
  return { raw, board, strategy };
}

// 시장 히트맵(schema 3). 회사 이름·시총·등락은 모두 지어낸 값이다.
function demoHeat(now) {
  const KR = [["정보기술", "반도체", "한빛반도체 520 1.6,미르전자 310 -0.8,도담소재 48 2.4,새론칩스 31 3.1,가온회로 18 -1.7,이든디스플 14 0.4"], ["산업재", "조선·기계", "가람조선 96 2.1,태산중공업 72 1.2,누리항공 41 -0.9,보람기계 22 0.3,해솔건설 15 -2.6"], ["금융", "은행·증권", "새봄금융 61 -0.4,한울은행 52 0.6,다온증권 24 1.9,미래보험 19 -1.1"], ["헬스케어", "바이오", "누리바이오 58 3.4,한결제약 29 -0.9,온새미로 21 1.4,라온메디 12 -3.2"], ["커뮤니케이션", "플랫폼", "모아플랫폼 44 -1.5,하람게임즈 17 0.9,소리엔터 11 2.2"], ["소재·에너지", "화학·전력", "온결에너지 38 -1.2,청람화학 26 0.8,늘봄전력 20 0"]];
  const US = [["정보기술", "Semiconductors", "Nova 4200 1.8,Orion 1300 2.7,Helix 610 -1.9,Quanta 420 0.7"], ["정보기술", "Software", "Meridian 3300 0.9,Pivot 500 -2.2,Lattice 380 1.3"], ["커뮤니케이션", "Platforms", "Atlas 3600 -0.6,Vega 900 0.3,Echo 260 -1.4"], ["임의소비재", "Retail", "Cobalt 2200 -1.4,Harbor 470 0.5,Maple 240 1.1"], ["헬스케어", "Biotech", "Lumen 540 1.1,Sable 410 -0.7,Fern 220 2.6"], ["금융", "Banks", "Summit 760 0.4,Keystone 520 -0.3,Union 330 1.0"]];
  const time = new Date(now - 9 * 60000).toISOString().replace(/\.\d+Z/, "Z"), day = iso(now + 9 * 3600000);
  const make = (market, groups, ids, unit) => {
    const securities = {}, all = [];
    groups.forEach(([sector, industry, list], g) => list.split(",").forEach((row, i) => {
      const [, name, cap, chg] = /^(.*) (\S+) (\S+)$/.exec(row), sym = market === "KR" ? "9" + String(g * 100 + i).padStart(5, "0") : name.slice(0, 4).toUpperCase(), sid = market + ":" + sym;
      securities[sid] = { sym, name, listing: market === "KR" ? "XKRX" : "XNAS", sector, industry, ...(market === "US" ? { en: name } : {}), price: 100, prev: 100, chg: +chg, cap: cap * unit }; all.push(sid);
    }));
    const index = (id, label, members) => { const counts = { up: 0, flat: 0, down: 0 }; for (const m of members) counts[securities[m].chg > 0 ? "up" : securities[m].chg < 0 ? "down" : "flat"]++; return [id, { label, members, total: members.length, quoted: members.length, counts, source: "가상 구성", effective_date: day }]; };
    return { schema: 3, market, collected_from: time, collected_at: time, duration_s: 4, calls: 12, trade_date: day, session: "open", provider: "가상 공급자", price_basis: "가상 현재가 · 전일 종가 대비", cap_basis: "가상 시가총액", classification: { provider: "가상", taxonomy: "가상 분류", source_url: "https://example.com/" },
      indexes: Object.fromEntries(ids.map(([id, label, pick]) => index(id, label, all.filter(pick)))), securities };
  };
  return { KR: make("KR", KR, [["kospi200", "코스피 200", () => true], ["kosdaq150", "코스닥 150", (_, i) => i % 2]], 1e12), US: make("US", US, [["sp500", "S&P 500", () => true], ["nasdaq100", "나스닥 100", (_, i) => i % 3 !== 2]], 1e9) };
}

// 운영 화면의 GitHub 요청에 가상 파일로 답하는 fetch. 브라우저 미리보기와 자동 확인이 같이 쓴다.
export function demoResponder(now = Date.now()) {
  const { raw, board, strategy } = demoFiles(now), sha = new Map(), heatWires = demoHeat(now);
  const tree = (files, p) => Object.keys(files).map((path, i) => { const id = p.length === 2 ? (p + i.toString(16).padStart(4, "0")).padEnd(40, "0") : `${p}${i}`; sha.set(id, files[path]); return { path, sha: id, type: "blob" }; });
  const mainTree = tree(raw, "demo-m"), boardTree = tree(board, "b0"), heatTree = tree({ "heatmap-kr.json": heatWires.KR, "heatmap-us.json": heatWires.US }, "e0");
  const HEADS = { "branches/board-data": ["b", boardTree], "branches/market-heatmap": ["e", heatTree] };
  const head = c => c.repeat(40);
  return url => {
    const u = new URL(url);
    if (u.host === "raw.githubusercontent.com") return { json: strategy };
    if (u.host !== "api.github.com") return null;
    const p = u.pathname.replace(/^\/repos\/[^/]+\/[^/]+\//, "");
    if (p === "commits") return { json: [{ sha: "demo-head", commit: { committer: { date: new Date(now - 6 * 60000).toISOString() }, message: "가상 데이터" } }] };
    if (HEADS[p]) return { json: { commit: { sha: head(HEADS[p][0]) } } };
    for (const [c, files] of Object.values(HEADS)) if (p === "git/trees/" + head(c)) return { json: { tree: files } };
    if (p === "git/trees/demo-head") return { json: { tree: mainTree } };
    if (p === "contents/heatmap-kr.json" || p === "contents/heatmap-us.json") return { json: heatWires[p.includes("-kr") ? "KR" : "US"] };
    if (p.startsWith("contents/") && raw[p.slice(9)]) return { json: raw[p.slice(9)] };
    if (p.startsWith("git/blobs/") && sha.has(p.slice(10))) { const v = sha.get(p.slice(10)); return typeof v === "string" ? { text: v } : { json: v }; }
    if (p.startsWith("actions/")) return { json: { total_count: 0 } };
    return { status: 404, json: { message: "가상 데이터에 없음" } };
  };
}
