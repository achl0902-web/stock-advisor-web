// 시안 공통 합성 데이터·계산·인터랙션 원시 기능. 실제 운영 로직과 분리된 프로토타입 전용.
// 모든 시안은 같은 데이터·같은 계산을 쓴다(시안 간 비교 공정성).

// ---------- 결정적 난수 ----------
let seed = 20261207;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

// ---------- 날짜: 평일 450일, 마지막 2026-12-04(금) ----------
export const dates = [];
{ const d = new Date(Date.UTC(2026, 11, 4)); while (dates.length < 450) { const w = d.getUTCDay(); if (w && w < 6) dates.unshift(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() - 1); } }
export const N = dates.length, LAST = N - 1;
export const fx = []; { let f = 1365; for (let i = 0; i < N; i++) { f += gauss() * 4 + (i > 300 ? .12 : .05); fx.push(Math.round(f * 100) / 100); } }

// ---------- 계좌 ----------
const walk = (start, drift, vol) => { const a = [start]; for (let i = 1; i < N; i++) a.push(a[i - 1] * (1 + drift + gauss() * vol)); return a; };
function makeAccount(id, name, start, drift, vol, monthly, color, usd = false) {
  const ret = walk(1, drift, vol), value = [], flow = new Array(N).fill(0);
  let units = start;
  for (let i = 0; i < N; i++) {
    if (monthly && i > 0 && dates[i].slice(5, 7) !== dates[i - 1].slice(5, 7)) { flow[i] = monthly; units += monthly / ret[i]; }
    value.push(units * ret[i]);
  }
  return { id, name, color, value: value.map(Math.round), flow, usd };
}
export const accounts = [
  makeAccount("main", "주 계좌", 82_000_000, .0011, .009, 1_500_000, "#E8553D"),
  makeAccount("bio", "바이오", 31_000_000, .0009, .016, 0, "#3D7BE8"),
  makeAccount("dc", "퇴직연금 DC", 48_000_000, .0005, .005, 600_000, "#2FA37A"),
  makeAccount("btc", "비트코인", 9_000_000, .0016, .024, 300_000, "#E0A33A"),
];
// 증여 이벤트: 주 계좌에서 i=310 일에 SPY 30주 증여(순출금). 가상 시나리오는 이를 계속 보유했다고 가정.
const GIFT_I = 310, spy = walk(1, .0004, .009).map((r, i) => 640 * r);
export const gift = { i: GIFT_I, date: dates[GIFT_I], ticker: "SPY", shares: 30 };
{ const m = accounts[0], amt = gift.shares * spy[GIFT_I] * fx[GIFT_I]; m.flow[GIFT_I] -= amt; for (let i = GIFT_I; i < N; i++) m.value[i] = Math.round(m.value[i] - amt * (m.value[i] / m.value[GIFT_I])); }
const giftValue = i => i < GIFT_I ? 0 : gift.shares * spy[i] * fx[i];

export const defaultSel = ["main", "bio"];

// ---------- 보유 종목 (마지막 날 기준) ----------
const H = [
  ["main", "QLD", "QLD", .22, 31.2], ["main", "SGOV", "SGOV", .14, 2.1], ["main", "엔비디아", "NVDA", .12, 64.5], ["main", "마이크로소프트", "MSFT", .1, 18.3],
  ["main", "TSMC", "TSM", .09, 41.0], ["main", "삼성전자", "005930", .11, -6.2], ["main", "SK하이닉스", "000660", .08, 52.7], ["main", "현금", "KRW", .14, 0],
  ["bio", "알테오젠", "196170", .34, 88.1], ["bio", "삼성바이오로직스", "207940", .28, 12.4], ["bio", "리가켐바이오", "141080", .22, -14.9], ["bio", "현금", "KRW", .16, 0],
  ["dc", "TIGER 미국S&P500", "360750", .55, 27.4], ["dc", "KODEX 미국채10년", "308620", .3, -2.3], ["dc", "현금성", "MMF", .15, 1.1],
  ["btc", "비트코인", "KRW-BTC", 1, 43.8],
];
export function holdings(sel) {
  const map = new Map();
  for (const [acc, name, ticker, w, pnl] of H) {
    if (!sel.includes(acc)) continue;
    const a = accounts.find(x => x.id === acc), v = a.value[LAST] * w;
    const k = ticker === "KRW" ? "현금" : ticker;
    const o = map.get(k) || { name, ticker, value: 0, cost: 0 };
    o.value += v; o.cost += v / (1 + pnl / 100); map.set(k, o);
  }
  const list = [...map.values()].map(o => ({ ...o, pnl: o.value - o.cost, rate: o.cost ? (o.value / o.cost - 1) : 0 }));
  list.sort((a, b) => b.value - a.value);
  const total = list.reduce((s, x) => s + x.value, 0);
  list.forEach(x => x.weight = x.value / total);
  return list;
}

// ---------- 기간 성과 (증권사 투자성과식) ----------
// 투자손익 = 기말 − 기초(시작 전날 마감) − 순입출금, 수익률 = 손익 ÷ (기초 + 순입출금)
export function perf({ sel, s, e, cur = "KRW", scenario = "real" }) {
  const accs = accounts.filter(a => sel.includes(a.id));
  const conv = (v, i) => cur === "USD" ? v / fx[i] : v;
  const valAt = i => { let v = 0; for (const a of accs) v += a.value[i]; if (scenario === "nogift" && sel.includes("main")) v += giftValue(i); return conv(v, i); };
  const flowAt = i => { let f = 0; for (const a of accs) f += a.flow[i]; if (scenario === "nogift" && sel.includes("main") && i === GIFT_I) f += gift.shares * spy[i] * fx[i]; return conv(f, i); };
  const b = Math.max(0, s - 1);
  const begin = s === 0 ? valAt(0) : valAt(b);
  let flows = 0; const series = [], principal = [];
  for (let i = s; i <= e; i++) { if (i > b || s === 0 && i > 0) flows += flowAt(i); series.push(valAt(i)); principal.push(begin + flows); }
  const end = valAt(e), pnl = end - begin - flows, base = begin + flows;
  return { begin, end, flows, pnl, rate: base ? pnl / base : 0, series, principal, beginDate: dates[b], s, e, cur, scenario, giftInRange: sel.includes("main") && GIFT_I >= s && GIFT_I <= e };
}
export const prevDay = sel => perf({ sel, s: LAST, e: LAST });

// ---------- 기간 프리셋 ----------
const back = days => { const t = new Date(dates[LAST] + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() - days); const iso = t.toISOString().slice(0, 10); return Math.max(0, dates.findIndex(d => d >= iso)); };
export const presets = [
  { key: "1w", label: "1주", s: () => back(7) }, { key: "1m", label: "1개월", s: () => back(30) }, { key: "3m", label: "3개월", s: () => back(91) },
  { key: "ytd", label: "올해", s: () => dates.findIndex(d => d >= dates[LAST].slice(0, 4) + "-01-01") }, { key: "1y", label: "1년", s: () => back(365) }, { key: "all", label: "전체", s: () => 0 },
];
export const presetOf = (s, e) => e === LAST ? (presets.find(p => p.s() === s)?.key || null) : null;

// ---------- 오늘 ----------
export const today = {
  asof: "2026-12-04", collected: "12월 7일 15:38",
  orders: [{ name: "엔비디아", ticker: "NVDA", side: "매수", price: 178.5, qty: 6, cur: "USD", placed: "12/03", kind: "추가매수" }],
  alerts: [
    { name: "TSMC", ticker: "TSM", target: 268, last: 272.9, cur: "USD", note: "추가매수 관심가" },
    { name: "삼성전자", ticker: "005930", target: 52000, last: 53400, cur: "KRW", note: "추가매수 관심가" },
    { name: "알테오젠", ticker: "196170", target: 412000, last: 455500, cur: "KRW", note: "부분 매도 관심가" },
  ],
  regular: [{ name: "QLD 정기 적립", date: "12/10", amount: 1_500_000, account: "주 계좌" }, { name: "DC 정기 납입", date: "12/25", amount: 600_000, account: "퇴직연금 DC" }],
  events: [{ date: "12/10", label: "미국 CPI" }, { date: "12/17", label: "FOMC 금리 결정" }, { date: "12/19", label: "미국 쿼드러플 위칭" }],
};
export const isCalm = () => { try { return new URLSearchParams(location.search).has("calm") || localStorage.getItem("proto-calm") === "1"; } catch { return false; } };
export const actions = () => ({ orders: today.orders, hits: isCalm() ? [] : today.alerts.map(a => ({ ...a, d: a.last / a.target - 1 })).filter(a => Math.abs(a.d) < .025) });

// ---------- 시장 ----------
const spark = (n, d, v) => walk(100, d, v).slice(-n);
export const market = {
  asof: "2026-12-04 미국 종가",
  indices: [
    { name: "나스닥100", v: 21842.6, chg: -.0084, s: spark(60, .0006, .012) }, { name: "S&P 500", v: 6714.2, chg: -.0041, s: spark(60, .0005, .008) },
    { name: "코스피", v: 2988.4, chg: .0062, s: spark(60, .0002, .01) }, { name: "원/달러", v: fx[LAST], chg: .0018, s: fx.slice(-60) }, { name: "비트코인", v: 142_300_000, chg: .021, s: spark(60, .001, .03) },
  ],
  risk: { // 위험축: 켜짐 = 위험 신호 감지
    axes: [{ k: "변동성", on: true, d: "VIX 22.4 · 기준 20 초과" }, { k: "급락", on: false, d: "고점 대비 −6.1% · 기준 −10%" }, { k: "주봉 추세", on: true, d: "20주선 아래 2주째" }, { k: "인플레이션 과열", on: true, d: "기대인플레 2.71% · 기준 2.6%" }],
  },
  qld: { state: "이탈", hold: "SGOV 대기", since: "2026-11-21", rule: "4축 중 켜진 축이 1개 이하로 내려오면 QLD로 복귀", onCount: 3, signal: "복귀 신호 없음", forecastNote: "복귀 예상은 백테스터 참고치이며 매매 신호가 아닙니다" },
};
export const watch = [
  { name: "QLD", ticker: "QLD", px: 104.3, chg: -.0171, cur: "USD" }, { name: "엔비디아", ticker: "NVDA", px: 181.2, chg: -.0123, cur: "USD" }, { name: "TSMC", ticker: "TSM", px: 272.9, chg: .0051, cur: "USD" },
  { name: "삼성전자", ticker: "005930", px: 53400, chg: .0113, cur: "KRW" }, { name: "SK하이닉스", ticker: "000660", px: 498000, chg: .0204, cur: "KRW" }, { name: "알테오젠", ticker: "196170", px: 455500, chg: -.0087, cur: "KRW" },
].map(w => ({ ...w, s: walk(w.px, 0, .015).slice(-120).reverse().map((x, i, a) => x * w.px / a[a.length - 1]) }));

// ---------- 기록: 판단 200건 ----------
const names = H.filter(h => h[2] !== "KRW" && h[2] !== "MMF");
export const decisions = Array.from({ length: 200 }, (_, k) => {
  const i = LAST - Math.floor(k * 2.2 + rnd() * 2), h = names[Math.floor(rnd() * names.length)], r = rnd();
  const verdict = r < .45 ? "매수" : r < .8 ? "관망" : "매도", graded = i < LAST - 10;
  const excess = graded ? (gauss() * 4 + (verdict === "관망" ? 0 : .6)).toFixed(1) : null;
  return { id: "d" + k, date: dates[Math.max(0, i)], name: h[1], ticker: h[2], account: h[0], verdict, executed: verdict !== "관망" && rnd() < .8, price: 0, excess, hit: graded ? excess > 0 : null,
    reason: verdict === "매수" ? "관심가 도달, 추세 유지" : verdict === "관망" ? "조건 미충족, 대기" : "목표 비중 초과" };
}).sort((a, b) => a.date < b.date ? 1 : -1);
{ const base = { QLD: 104, SGOV: 100.5, NVDA: 180, MSFT: 470, TSM: 270, "005930": 53000, "000660": 490000, "196170": 450000, "207940": 1020000, "141080": 88000, "360750": 21500, "308620": 11800, "KRW-BTC": 140000000 };
  const usdT = new Set(["QLD", "SGOV", "NVDA", "MSFT", "TSM"]);
  for (const d of decisions) { const b = base[d.ticker] || 100, age = (LAST - dates.indexOf(d.date)) / LAST; d.cur = usdT.has(d.ticker) ? "USD" : "KRW"; d.price = +(b * (1 - age * .25 + (rnd() - .5) * .06)).toFixed(d.cur === "USD" ? 2 : 0);
    if (d.verdict !== "관망") { d.limit = +(d.price * (d.verdict === "매수" ? .985 : 1.015)).toFixed(d.cur === "USD" ? 2 : 0); d.fill = d.executed ? d.limit : null; } } }
export const score = (() => { const g = decisions.filter(d => d.hit !== null); return { n: g.length, hit: g.filter(d => d.hit).length / g.length, avgExcess: g.reduce((s, d) => s + +d.excess, 0) / g.length }; })();

// ---------- 포맷 ----------
export const cv = (v, cur, i = LAST) => cur === "USD" ? v / fx[i] : v;
const nf = new Intl.NumberFormat("ko-KR");
export const won = v => nf.format(Math.round(v)) + "원";
export const usd = v => "$" + new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
export const money = (v, cur) => cur === "USD" ? usd(v) : won(v);
export const signed = (v, cur) => (v > 0 ? "+" : v < 0 ? "−" : "") + money(Math.abs(v), cur);
export const pct = (r, d = 2) => (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r * 100).toFixed(d) + "%";
export const short = (v, cur) => cur === "USD" ? "$" + new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(v / fx[LAST]) : manwon(v);
export const manwon = v => { const a = Math.abs(Math.round(v)), eok = Math.floor(a / 1e8), man = Math.floor(a % 1e8 / 1e4); return (v < 0 ? "−" : "") + (eok ? eok + "억 " : "") + (man ? nf.format(man) + "만" : "") + "원"; };
export const tone = v => v > 0 ? "up" : v < 0 ? "down" : "flat";
export const kdate = iso => { const [y, m, d] = iso.split("-"); return `${+m}월 ${+d}일`; };
export const ydate = iso => { const [y, m, d] = iso.split("-"); return `${y.slice(2)}.${m}.${d}`; };
export const px = (v, cur) => cur === "USD" ? usd(v) : won(v);

// ---------- 전역 상태 (화면 이동 간 유지) ----------
const saved = (() => { try { return JSON.parse(sessionStorage.getItem("proto-state") || "null"); } catch { return null; } })();
export const state = saved || { sel: [...defaultSel], s: presets[1].s(), e: LAST, cur: "KRW", scenario: "real" };
const subs = new Set();
export function set(patch) { Object.assign(state, patch); if (!state.sel.length) state.sel = [...defaultSel]; try { sessionStorage.setItem("proto-state", JSON.stringify(state)); } catch {} subs.forEach(f => f(state)); }
export const onChange = f => subs.add(f);

// ---------- 라우터 ----------
export function router(render) {
  const go = () => { const t = (location.hash.match(/^#\/(\w+)/) || [, "assets"])[1]; render(t, location.hash.split("/")[2]); };
  addEventListener("hashchange", go); go();
}

// ---------- SVG 선 차트 (문지르기 + 키보드) ----------
const NS = "http://www.w3.org/2000/svg";
const el = (t, a = {}) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };
export function lineChart(host, { values, principal, labels, height = 180, pad = 6, area = true, onScrub, fmt = v => v, baseline = null }) {
  host.innerHTML = ""; host.classList.add("lc");
  const W = host.clientWidth || 360, Hh = height;
  const all = principal ? values.concat(principal) : values.concat(baseline != null ? [baseline] : []);
  const min = Math.min(...all), max = Math.max(...all), span = max - min || 1;
  const X = i => pad + (W - 2 * pad) * (values.length === 1 ? 1 : i / (values.length - 1)), Y = v => pad + (Hh - 2 * pad) * (1 - (v - min) / span);
  const path = arr => arr.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("");
  const svg = el("svg", { viewBox: `0 0 ${W} ${Hh}`, width: W, height: Hh, class: "lc-svg", role: "img", "aria-hidden": "true" });
  if (area) svg.append(el("path", { d: path(values) + `L${X(values.length - 1)} ${Hh}L${X(0)} ${Hh}Z`, class: "lc-area" }));
  if (principal) svg.append(el("path", { d: path(principal), class: "lc-principal" }));
  if (baseline != null) svg.append(el("line", { x1: 0, x2: W, y1: Y(baseline), y2: Y(baseline), class: "lc-base" }));
  svg.append(el("path", { d: path(values), class: "lc-line" }));
  const cursor = el("line", { y1: 0, y2: Hh, class: "lc-cursor" }), dot = el("circle", { r: 4, class: "lc-dot" });
  svg.append(cursor, dot); host.append(svg);
  // 접근 가능한 조작: 네이티브 range를 시각적으로 숨기고 키보드·스크린리더에 노출
  const rng = document.createElement("input"); Object.assign(rng, { type: "range", min: 0, max: values.length - 1, value: values.length - 1, className: "lc-range" });
  rng.setAttribute("aria-label", "차트 시점 선택"); host.append(rng);
  let cur = values.length - 1, active = false;
  const show = (i, live) => { cur = i; cursor.setAttribute("x1", X(i)); cursor.setAttribute("x2", X(i)); dot.setAttribute("cx", X(i)); dot.setAttribute("cy", Y(values[i])); host.classList.toggle("scrubbing", live); rng.value = i; rng.setAttribute("aria-valuetext", (labels?.[i] || "") + " " + fmt(values[i])); onScrub?.(live ? i : null); };
  show(cur, false);
  const at = ev => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(values.length - 1, Math.round((ev.clientX - r.left - pad) / (r.width - 2 * pad) * (values.length - 1)))); };
  svg.addEventListener("pointerdown", ev => { active = true; svg.setPointerCapture(ev.pointerId); show(at(ev), true); });
  svg.addEventListener("pointermove", ev => { if (active || ev.pointerType === "mouse") show(at(ev), true); });
  const end = () => { active = false; show(values.length - 1, false); };
  svg.addEventListener("pointerup", end); svg.addEventListener("pointerleave", () => !active && end()); svg.addEventListener("pointercancel", end);
  rng.addEventListener("input", () => show(+rng.value, true)); rng.addEventListener("blur", end);
  return { X, Y };
}

// ---------- 도넛 ----------
export function donut(host, items, { size = 200, thick = 18, gap = .012, onSelect, colors } = {}) {
  host.innerHTML = ""; const r = size / 2 - thick / 2, c = size / 2;
  const svg = el("svg", { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: "dn", role: "group", "aria-label": "자산 구성" });
  let a0 = -Math.PI / 2;
  items.forEach((it, k) => {
    const sweep = it.weight * Math.PI * 2, g = Math.min(gap * Math.PI * 2, sweep * .3);
    const s = a0 + g / 2, e = a0 + sweep - g / 2; a0 += sweep;
    const large = e - s > Math.PI ? 1 : 0;
    const d = `M${c + r * Math.cos(s)} ${c + r * Math.sin(s)}A${r} ${r} 0 ${large} 1 ${c + r * Math.cos(e)} ${c + r * Math.sin(e)}`;
    const p = el("path", { d, "stroke-width": thick, stroke: colors ? colors[k % colors.length] : "currentColor", fill: "none", class: "dn-seg", tabindex: 0, role: "button", "aria-label": `${it.name} ${(it.weight * 100).toFixed(1)}%` });
    p.addEventListener("click", () => onSelect?.(k)); p.addEventListener("keydown", ev => (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), onSelect?.(k)));
    svg.append(p);
  });
  host.append(svg); return svg;
}

// ---------- 이중 손잡이 기간 슬라이더 (네이티브 range 2개 겹침: 키보드·터치·접근성 보존) ----------
export function rangeSlider(host, { s, e, lo = 0, hi = LAST, onInput, onCommit, label = "" }) {
  host.innerHTML = `<div class="rs"><div class="rs-track"><div class="rs-fill"></div></div>
    <input type="range" class="rs-in rs-s" min="${lo}" max="${hi}" value="${Math.max(lo, s)}" aria-label="${label}시작일">
    <input type="range" class="rs-in rs-e" min="${lo}" max="${hi}" value="${Math.min(hi, e)}" aria-label="${label}종료일"></div>`;
  const [is, ie] = host.querySelectorAll("input"), fill = host.querySelector(".rs-fill"), W = hi - lo || 1;
  const paint = () => { fill.style.left = ((+is.value - lo) / W * 100) + "%"; fill.style.right = (100 - (+ie.value - lo) / W * 100) + "%"; is.setAttribute("aria-valuetext", dates[+is.value]); ie.setAttribute("aria-valuetext", dates[+ie.value]); };
  const fix = which => { if (+is.value > +ie.value - 1) which === "s" ? is.value = +ie.value - 1 : ie.value = +is.value + 1; paint(); onInput?.(+is.value, +ie.value); };
  is.addEventListener("input", () => fix("s")); ie.addEventListener("input", () => fix("e"));
  is.addEventListener("change", () => onCommit?.(+is.value, +ie.value)); ie.addEventListener("change", () => onCommit?.(+is.value, +ie.value));
  host.addEventListener("pointerdown", ev => { const r = host.getBoundingClientRect(), v = lo + (ev.clientX - r.left) / r.width * W; const near = Math.abs(v - is.value) < Math.abs(v - ie.value) ? is : ie; is.style.zIndex = near === is ? 3 : 2; ie.style.zIndex = near === ie ? 3 : 2; }, true);
  paint();
  return { set(s2, e2) { is.value = Math.max(lo, s2); ie.value = Math.min(hi, e2); paint(); } };
}

export const h = (s, ...v) => s.reduce((a, x, i) => a + x + (i < v.length ? (Array.isArray(v[i]) ? v[i].join("") : v[i] ?? "") : ""), "");
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
