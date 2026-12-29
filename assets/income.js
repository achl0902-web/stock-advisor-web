// 배당·이자의 달별 합계와 해외주식 세금 추정. 화면을 모르는 순수 계산이다.
import { shiftDay, shiftMonth } from "./calendar-day.js";

const monthOf = d => d.slice(0, 7);

// 고른 계좌가 최근 12달에 받은 배당·이자(원화, 세금 뺀 입금액).
// 거래내역이 끝난 날(through) 뒤의 달은 0이 아니라 아직 모르는 것(null)이다.
export function monthlyIncome(worth, keys, today) {
  const covered = keys.filter(k => worth?.trades?.[k]?.through && Array.isArray(worth.income?.[k]));
  const missing = keys.filter(k => !covered.includes(k));
  const through = covered.map(k => worth.trades[k].through).sort()[0] || null;
  const rows = covered.flatMap(k => worth.income[k]);
  const sum = list => list.every(r => Number.isFinite(r[2])) ? list.reduce((s, r) => s + r[2], 0) : null;
  const months = Array.from({ length: 12 }, (_, i) => monthOf(shiftMonth(today, i - 11))).map(m => ({
    m, paid: !through || m > monthOf(through) ? null : sum(rows.filter(r => monthOf(r[0]) === m)),
    partial: !!through && m === monthOf(through) && shiftMonth(through, 1).slice(0, 8) + "01" !== shiftDay(through, 1),
  }));
  const year = y => sum(rows.filter(r => r[0].startsWith(y)));
  const thisYear = today.slice(0, 4), lastYear = String(+thisYear - 1);
  return { months, through, missing, thisYear: through >= thisYear ? year(thisYear) : null, lastYear: covered.length ? year(lastYear) : null };
}

// 앞으로 여섯 달 추정: 지난 1년 배당락일마다 준 주당 배당을 지금 수량으로 같은 날짜에 한 번 더 받는다고 본다.
// 세금은 미국 15%, 국내 15.4%를 빼고, 받을 때 세금을 떼지 않는 퇴직연금은 그대로 둔다.
export function expectedIncome(worth, accounts, keys, fx, today) {
  if (!worth?.div) return null;
  const by = new Map(), unknown = new Set(), last = monthOf(shiftMonth(today, 5));
  for (const k of keys) for (const h of accounts[k]?.holdings || []) {
    if (!(h.qty > 0) || h.market === "CRYPTO" || k === "crypto") continue;
    const rows = worth.div[h.symbol], usd = h.currency === "USD";
    if (!Array.isArray(rows) || usd && !(fx > 0)) { unknown.add(h.symbol); continue; }
    const keep = k === "pension" ? 1 : usd ? .85 : .846;
    for (const [d, perShare] of rows) {
      const next = `${+d.slice(0, 4) + 1}${d.slice(4)}`;
      if (next <= today || d > today || monthOf(next) > last || !Number.isFinite(perShare)) continue;
      by.set(monthOf(next), (by.get(monthOf(next)) || 0) + h.qty * perShare * (usd ? fx : 1) * keep);
    }
  }
  return { months: Array.from({ length: 6 }, (_, i) => monthOf(shiftMonth(today, i))).map(m => ({ m, amount: by.get(m) || 0 })), unknown: [...unknown] };
}

// 한 해의 해외주식 양도세 추정(stock-advisor reports/overseas_tax.json의 years 한 줄).
// 증권사 화면의 누계와 그 뒤 매도의 추정을 나눠 두고, 계산하지 못한 매도가 하나라도 있으면 합계를 말하지 않는다.
export function taxOf(year) {
  const brokers = year?.brokers || [], sells = year?.estimated || [];
  const confirmed = brokers.reduce((s, b) => s + b.realized_gain_krw, 0);
  const unknown = sells.filter(s => !Number.isFinite(s.gain_krw)).length;
  const estimated = sells.reduce((s, x) => s + (Number.isFinite(x.gain_krw) ? x.gain_krw : 0), 0);
  const deduction = year?.annual_deduction_krw, rate = year?.combined_tax_rate;
  if (![confirmed, deduction, rate].every(Number.isFinite)) return null;
  const net = unknown ? null : confirmed + estimated;
  return { confirmed, estimated, unknown, net, deduction, rate,
    room: net === null ? null : Math.max(0, deduction - net),
    tax: net === null ? null : Math.round(Math.max(0, net - deduction) * rate) };
}
