// 자산 화면 맨 아래 두 칸: 배당·이자(고른 계좌), 해외주식 세금(모든 증권사). 가족 보기에는 없다.
import { state, accountShort, todayKST } from "./store.js";
import { esc, money, krwShort, nf, tone } from "./ui.js";
import { md } from "./today-pnl.js";
import { monthlyIncome, expectedIncome, taxOf } from "./income.js";

const open = new Set(); // 다시 그려도 펼쳐 둔 칸이 남는다
const won = v => v == null ? "미확인" : money(v, "KRW");
const signedWon = v => v == null ? "미확인" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${money(Math.abs(v), "KRW")}`;
const monthName = m => `${+m.slice(0, 4)}년 ${+m.slice(5)}월`;

export const incomeSection = () => window.saFamily ? "" : ["income:배당·이자", "tax:해외주식 세금"].map(x => x.split(":")).map(([id, name]) =>
  `<details class="panel breakdown-details asset-extra" data-extra="${id}" ${open.has(id) ? "open" : ""}><summary>${name}</summary><div data-extra-body></div></details>`).join("");

function incomeBody(keys) {
  const { worth, accounts, fx } = state.model, today = todayKST();
  const got = monthlyIncome(worth, keys, today), next = expectedIncome(worth, accounts, keys, fx, today);
  if (!got.through) return `<p class="hint">고른 계좌에는 배당·이자가 적힌 거래내역이 없습니다.</p>`;
  const ahead = new Map((next?.months || []).map(x => [x.m, x.amount]));
  const cols = [...got.months.map(x => ({ ...x, est: ahead.get(x.m) || 0 })),
    ...(next?.months || []).filter(x => x.m > got.months.at(-1).m).map(x => ({ m: x.m, future: true, est: x.amount }))];
  const top = Math.max(1, ...cols.map(c => Math.max(0, c.paid || 0) + c.est));
  const h = v => `${(Math.max(0, v) / top * 100).toFixed(2)}%`;
  const text = c => [c.future ? "" : c.paid == null ? "기록 없음" : won(c.paid) + (c.partial ? ` (${md(got.through)}까지)` : ""), c.est ? `추정 ${won(c.est)}` : c.future ? "추정 없음" : ""].filter(Boolean).join(" · ");
  return `<dl class="facts perf-facts"><div><dt>올해 받은 금액 <small>${esc(md(got.through))}까지</small></dt><dd class="fig">${won(got.thisYear)}</dd></div>
      <div><dt>작년 받은 금액</dt><dd class="fig">${won(got.lastYear)}</dd></div></dl>
    <figure class="inc" aria-hidden="true"><span class="inc-top fig">${krwShort(top)}</span>
      <div class="inc-plot">${cols.map(c => `<span class="${!c.future && c.paid == null ? "is-unknown" : ""}"><i class="inc-est" style="height:${h(c.est)}"></i><i class="inc-paid" style="height:${h(c.paid || 0)}"></i></span>`).join("")}</div>
      <div class="inc-axis fig">${cols.map((c, i) => `<span>${i % 3 ? "" : `${+c.m.slice(5)}월`}</span>`).join("")}</div></figure>
    <p class="inc-key hint"><span><i class="inc-paid"></i>받은 금액</span>${next ? `<span><i class="inc-est"></i>추정</span>` : ""}</p>
    <details class="sells"><summary>달별 금액</summary><ul>${[...cols].reverse().map(c => `<li><span>${monthName(c.m)}</span><b class="fig">${text(c)}</b></li>`).join("")}</ul></details>
    <p class="hint">원화 기준, 세금을 뺀 입금액입니다. ${esc(got.through)} 뒤의 입금은 거래내역을 새로 받아야 채워집니다.${got.missing.length ? ` 거래내역이 없어 뺀 계좌: ${esc(got.missing.map(accountShort).join(" · "))}.` : ""}</p>
    ${next ? `<p class="hint">추정은 지난 1년의 주당 배당을 지금 수량으로 같은 날(배당락일)에 한 번 더 받는다고 본 값입니다. 세금은 미국 15%, 국내 15.4%로 뺐고 퇴직연금은 빼지 않았습니다. 실제 배당과 지급일은 달라질 수 있습니다.${next.unknown.length ? ` 배당 자료가 없어 뺀 종목: ${esc(next.unknown.map(s => state.model.names[s] || s).join(" · "))}.` : ""}</p>` : `<p class="hint">앞으로 받을 금액은 배당 자료가 아직 게시되지 않아 추정하지 않습니다.</p>`}`;
}

let taxYear = null;
function taxBody(doc) {
  const years = (Array.isArray(doc?.years) ? doc.years : []).filter(y => taxOf(y)).sort((a, b) => b.year - a.year);
  if (!years.length) return `<p class="hint">해외주식 세금 자료가 아직 없습니다.</p>`;
  const now = +todayKST().slice(0, 4), y = years.find(x => x.year === taxYear) || years.find(x => x.year === now) || years[0], t = taxOf(y);
  const names = state.model.names;
  return `${years.length > 1 ? `<div class="seg" role="group" aria-label="세금 연도">${years.map(x => `<button type="button" data-tax-year="${x.year}" aria-pressed="${x === y}">${x.year}년</button>`).join("")}</div>` : ""}
    ${years.some(x => x.year === now) ? "" : `<p class="hint tone-warn">${now}년 자료는 아직 없습니다. 아래는 ${y.year}년 값입니다.</p>`}
    <dl class="facts perf-facts">
      <div><dt>${y.year}년 실현손익</dt><dd class="fig tone-${tone(t.net)}">${signedWon(t.net)}</dd></div>
      <div><dt>예상 세금 <small>${nf(0).format(t.rate * 100)}%</small></dt><dd class="fig">${won(t.tax)}</dd></div>
      <div><dt>세금 없이 더 실현할 이익</dt><dd class="fig">${won(t.room)}</dd></div>
      <div><dt>기본공제</dt><dd class="fig">${won(t.deduction)}</dd></div>
    </dl>
    ${t.unknown ? `<p class="hint tone-warn">손익을 계산하지 못한 매도가 ${t.unknown}건 있어 합계와 세금을 말하지 않습니다.</p>` : ""}
    <h3 class="tax-h">증권사 화면</h3>
    <ul class="bd">${y.brokers.map(b => `<li><span>${esc(b.name)} <small>${esc(b.as_of || "날짜 없음")} 기준</small></span><b class="fig tone-${tone(b.realized_gain_krw)}">${signedWon(b.realized_gain_krw)}</b></li>`).join("") || `<li><span>아직 받지 않음</span></li>`}</ul>
    ${y.estimated?.length ? `<h3 class="tax-h">그 뒤 매도 <small>장부로 계산한 추정</small></h3>
    <ul class="bd">${y.estimated.map(s => `<li><span>${esc(md(s.date))} ${esc(names[s.symbol] || s.symbol)} ${nf(0).format(s.qty)}주</span><b class="fig tone-${tone(s.gain_krw)}">${signedWon(s.gain_krw)}</b></li>`).join("")}</ul>` : ""}
    <p class="hint">모든 증권사의 해외주식을 결제일이 속한 해로 합쳤습니다. 신고할 때의 확정 금액이 아니며, 추정은 수수료와 증권사의 원가 계산 방식을 반영하지 않습니다. 증권사 화면을 받으면 그 값으로 바뀝니다.${doc.asof ? ` 자료 작성 ${esc(doc.asof.slice(0, 10))}, 그 뒤 매도는 들어 있지 않습니다.` : ""}</p>`;
}

// keys: 지금 고른 계좌를 돌려주는 함수. 펼친 칸만 그리고 세금 자료도 그때 읽는다.
export function bindIncome(root, keys) {
  const boxes = [...root.querySelectorAll("[data-extra]")], body = box => box.querySelector("[data-extra-body]");
  let shown = "", doc;
  const drawIncome = box => { const k = keys(); if (shown === k.join()) return; shown = k.join(); body(box).innerHTML = incomeBody(k); };
  const drawTax = async box => {
    if (doc === undefined) {
      body(box).innerHTML = `<p class="hint" role="status">세금 자료를 읽는 중…</p>`;
      try { doc = await state.repo.raw("reports/overseas_tax.json"); }
      catch { body(box).innerHTML = `<p class="hint tone-warn" role="status">세금 자료를 읽지 못했습니다. 접었다 펼치면 다시 읽습니다.</p>`; return; }
    }
    if (box.isConnected) body(box).innerHTML = taxBody(doc);
  };
  const draw = box => box.dataset.extra === "tax" ? drawTax(box) : drawIncome(box);
  for (const box of boxes) {
    box.addEventListener("toggle", e => {
      if (e.target !== box) return;
      if (box.open) { open.add(box.dataset.extra); draw(box); } else open.delete(box.dataset.extra);
    });
    box.addEventListener("click", e => {
      const b = e.target.closest("[data-tax-year]");
      if (!b) return;
      taxYear = +b.dataset.taxYear; body(box).innerHTML = taxBody(doc);
      body(box).querySelector(`[data-tax-year="${taxYear}"]`)?.focus({ preventScroll: true });
    });
    if (box.open) draw(box);
  }
  return () => boxes.filter(b => b.open && b.dataset.extra === "income").forEach(drawIncome); // 계좌를 바꾸면 다시 그린다
}
