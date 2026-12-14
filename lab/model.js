// Fixed Korean closing observations, all fictional. One currency, no fees or distributions.
import { worthSeries } from "../assets/store.js";

export const days = [];
for (let d = Date.parse("2026-12-02"); days.length < 45; d -= 86400000) {
  const day = new Date(d).toISOString().slice(0, 10);
  if (new Date(d).getUTCDay() % 6 && !["2026-10-05", "2026-10-09"].includes(day)) days.unshift(day);
}
export const end = days.length - 1;
export const labels = { main: "주 계좌", bio: "바이오", pension: "퇴직연금 DC" };
export const stocks = [
  {
    name: "한빛반도체",
    code: "SYN-A",
    key: "main",
    qty: 320,
    avg: 67200,
    alert: 84000,
    op: "이상",
    note: "비중 재검토",
    order: { qty: 12, price: 76400 },
    prices: [
      724, 731, 726, 739, 752, 748, 755, 761, 753, 732, 741, 728, 709, 712, 697, 706, 722, 729, 724, 733, 752,
      747, 756, 771, 767, 781, 774, 789, 809, 818, 802, 811, 806, 784, 779, 792, 788, 803, 816, 812, 821, 839,
      847, 833, 852,
    ],
  },
  {
    name: "새봄바이오",
    code: "SYN-B",
    key: "bio",
    qty: 240,
    avg: 52300,
    alert: 46000,
    op: "이하",
    note: "임상 일정 확인",
    order: { qty: 20, price: 45500 },
    prices: [
      526, 537, 541, 533, 549, 551, 560, 569, 557, 568, 563, 571, 582, 566, 561, 542, 536, 540, 535, 519, 531,
      535, 528, 516, 520, 525, 517, 508, 514, 510, 492, 487, 496, 491, 483, 478, 486, 494, 490, 477, 471, 480,
      485, 479, 468,
    ],
  },
  {
    name: "온결 인덱스",
    code: "SYN-C",
    key: "pension",
    qty: 550,
    avg: 27100,
    alert: 31500,
    op: "이상",
    note: "리밸런싱 검토",
    prices: [
      282, 285, 284, 289, 287, 284, 283, 282, 279, 276, 278, 275, 270, 274, 273, 276, 279, 280, 277, 279, 283,
      287, 290, 289, 286, 289, 288, 291, 294, 298, 296, 295, 297, 296, 295, 292, 294, 297, 298, 301, 299, 303,
      305, 308, 307,
    ],
  },
  {
    name: "누리모빌리티",
    code: "SYN-D",
    key: "main",
    alert: 32100,
    op: "이하",
    note: "수주 공시 확인",
    prices: [],
  },
].map((s) => ({ ...s, prices: s.prices.map((n) => n * 100) }));
export const held = stocks.filter((s) => s.qty);
export const index = stocks[2].prices;
export const decisions = [
  {
    id: "D1",
    symbol: 0,
    i: 16,
    side: "매수",
    reason: "수주 잔고가 늘고 재고 일수가 줄었다. 회복을 확인한 뒤 첫 물량만 담는다.",
    risk: "다음 분기 재고가 다시 늘면 추가 매수를 보류한다.",
  },
  {
    id: "D2",
    symbol: 0,
    i: 31,
    side: "관망",
    reason: "신규 수주가 매출에 반영되기 전에 가격이 먼저 올랐다. 다음 실적을 기다린다.",
    risk: "영업이익률이 두 분기 연속 오르면 비중을 다시 검토한다.",
  },
  {
    id: "D3",
    symbol: 1,
    i: 19,
    side: "매수",
    reason: "임상 일정이 유지됐고 현금으로 두 해의 연구비를 충당할 수 있다.",
    risk: "환자 모집이 지연되면 계획을 중단한다.",
    blocked: "필수 공시 원문 미확인",
  },
  {
    id: "D4",
    symbol: 1,
    i: 34,
    side: "매도",
    reason: "환자 모집이 늦어졌다. 자금 조달 전에 보유 수량 일부를 줄인다.",
    risk: "공동 개발 계약을 체결하면 남은 물량을 다시 평가한다.",
  },
  {
    id: "D5",
    symbol: 2,
    i: 23,
    side: "관망",
    reason: "위험 자산 목표 비중을 유지하고 있다. 분기 말에 다시 점검한다.",
    risk: "지수 구성 변경으로 집중도가 높아지면 조정한다.",
  },
];
// A decision identifier is a proposed producer field. Coincident symbol/date is never a link.
export const fills = [
  { symbol: 0, i: 18, qty: 40, price: 72600, ref: "D1" },
  { symbol: 1, i: 35, qty: -30, price: 48000, ref: null },
];
export function linked(d, rows = fills) {
  return rows.filter(
    (f) =>
      f.ref === d.id &&
      f.symbol === d.symbol &&
      f.i >= d.i &&
      !d.blocked &&
      ((d.side === "매수" && f.qty > 0) || (d.side === "매도" && f.qty < 0)),
  );
}
export const deposits = [
  { key: "main", i: 27, amount: 5000000 },
  { key: "bio", i: 39, amount: -1000000 },
];
export const worth = { t: days, v: {}, f: {}, pos: {}, px: {}, cur: {}, fx: days.map(() => 1300) };
export const series = held.map((s, symbol) => {
  let qty = s.qty,
    cash = [9200000, 6800000, 11000000][symbol],
    avg = s.avg;
  const { key, code } = s;
  worth.pos[key] = [];
  worth.px[code] = [0, s.prices];
  worth.cur[code] = "KRW";
  const rows = s.prices.map((price, i) => {
    const flow = deposits.find((a) => a.key === key && a.i === i)?.amount ?? 0;
    cash += flow;
    const fill = fills.find((f) => f.symbol === symbol && f.i === i);
    if (fill) {
      if (fill.qty > 0) avg = (qty * avg + fill.qty * fill.price) / (qty + fill.qty);
      qty += fill.qty;
      cash -= fill.qty * fill.price;
    }
    if (!i || flow || fill) worth.pos[key].push([i, { [code]: qty }, cash, 0, { [code]: avg }]);
    return { qty, avg, cash, price, flow, value: cash + price * qty };
  });
  worth.v[key] = rows.map((r) => r.value);
  worth.f[key] = rows.map((r) => r.flow);
  return rows;
});
export function measure(keys, a, b, w = worth) {
  // Both handles identify closing balances. The product includes the start day's P&L,
  // so request the day AFTER the baseline. Reject any gaps, even at the endpoints.
  if (
    !keys.length ||
    a < 0 ||
    b > end ||
    a >= b ||
    keys.some((k) =>
      days
        .slice(a, b + 1)
        .some((_, j) => !Number.isFinite(w.v[k]?.[a + j]) || !Number.isFinite(w.f[k]?.[a + j])),
    )
  )
    return null;
  const result = worthSeries(w, keys, { from: days[a + 1], to: days[b] }).sum;
  return result?.from === days[a] && result.to === days[b] ? result : null;
}
export function score(d, b) {
  const values = stocks[d.symbol].prices;
  if (b <= d.i || !values[b] || !values[d.i]) return null;
  const ret = (values[b] / values[d.i] - 1) * 100;
  const bench = d.symbol === 2 || !index[b] || !index[d.i] ? null : (index[b] / index[d.i] - 1) * 100;
  return { ret, bench, excess: bench === null ? null : ret - bench };
}
