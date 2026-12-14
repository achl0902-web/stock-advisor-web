import {
  days,
  end,
  stocks,
  held,
  labels,
  decisions,
  fills,
  deposits,
  linked,
  score,
  measure,
  series,
  worth,
  index,
} from "./model.js";
import { line, spark } from "./chart.js";

const $ = (s) => document.querySelector(s);
const num = (n) => Math.round(n).toLocaleString("ko-KR");
const won = (n) => num(n) + "원";
const sign = (n) => (n > 0 ? "+" : n < 0 ? "−" : "");
const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
const side = (d) => (d.side === "매수" ? "up" : d.side === "매도" ? "down" : "");
const value = (n, unit = "원") =>
  n == null
    ? "산출 보류"
    : `<b class="fig ${tone(n)}">${sign(n)}${unit === "원" ? num(Math.abs(n)) : Math.abs(n).toFixed(2)}${unit}</b>`;
const md = (i) => days[i].slice(5).replace("-", ".");
const metric = (label, v) => `<div><small>${label}</small><strong class="fig">${v}</strong></div>`;
const row = (label, v) => `<div class="row"><span>${label}</span><strong>${v}</strong></div>`;
const btn = (action, text, on, extra = "") =>
  `<button data-do="${action}" ${on == null ? "" : 'aria-pressed="' + on + '"'} ${extra}>${text}</button>`;
const go = (action, text) => btn(action, text + ' <span aria-hidden="true">→</span>', null, 'class="action"');
const choose = (items, sel, cmd) => items.map((t, i) => btn(cmd + " " + i, t, i === sel)).join("");
const axis = (n) =>
  `<div class="axis">${[0, Math.round(n / 2), n].map((i) => `<span>${md(i)}</span>`).join("")}</div>`;
const st = {
  mode: 0,
  pin: null,
  symbol: 0,
  day: end,
  keys: ["main", "bio"],
  a: 0,
  b: end,
  handle: 0,
  case: 0,
  answer: null,
  horizon: 5,
};
const records = (s) => decisions.filter((d) => d.symbol === s);
function alerts(s) {
  const p = s.prices[end];
  return !p ? "시세 미확인" : (s.op === "이상" ? p >= s.alert : p <= s.alert) ? "조건 도달" : "미도달";
}
const banner =
  () => `<div class="meta"><span><b>합성 데이터</b> · 원화 · ${st.mode === 2 && !st.answer ? "당시 정보로 복기" : "2026.12.02 16:00 수집 (KST)"}</span>
  ${btn("help", '사용법 <span aria-hidden="true">?</span>')}</div>`;

function queue() {
  return `<h2>확인할 종목 <small>4</small></h2><div class="stocklist">${stocks
    .map((s, i) => {
      const p = s.prices[end],
        change = p / s.prices[end - 1] - 1;
      return btn(
        "stock " + i,
        `<span class="stock"><strong>${s.name}</strong><small>${labels[s.key]}</small></span>
      ${p ? `<span class="${tone(change)}">${spark(s.prices.slice(-18))}</span><span class="price fig">${num(p)}${value(change * 100, "%")}</span>` : "<span></span><span>관심</span>"}
      <span class="flags"><span class="${alerts(s) !== "미도달" ? "warn" : ""}">${alerts(s)}</span>${s.order ? " · 체결 대기 1" : ""}</span>`,
        st.symbol === i,
      );
    })
    .join("")}</div>
  <p>12.02 종가 기준 · 보유 3종목과 관심 1종목<br>도달 1건 · 체결 대기 2건 · 미확인 1건</p>`;
}
function events() {
  return [...records(st.symbol), ...fills.filter((f) => f.symbol === st.symbol)].sort((a, b) => a.i - b.i);
}
function controls(id, i, min, max, name) {
  return `<div class="scrub">
    ${btn("move -1", "‹", null, `aria-label="이전 ${name}" ${i <= min ? "disabled" : ""}`)}
    <label><span>${name} <b class="fig">${days[i]}</b></span>
      <input type="range" id="${id}" aria-label="${name}" min="${min}" max="${max}" value="${i}" aria-valuetext="${days[i]}"></label>
    ${btn("move 1", "›", null, `aria-label="다음 ${name}" ${i >= max ? "disabled" : ""}`)}
  </div>`;
}
function inspect() {
  const { symbol: n, day: i } = st,
    s = stocks[n],
    r = series[n][i],
    ev = events().find((e) => e.i === i);
  return `<h2>선택일의 계좌</h2><p>${labels[s.key]} · 한국 평가일 ${days[i]}</p>
    <div class="big fig">${won(r.value)}</div>
    ${row(s.name + " · " + r.qty + "주", won(r.price * r.qty))}${row("평균 매입가", won(r.avg))}${row("원화 현금", won(r.cash))}
    ${row("당일 순입출금", value(r.flow))}
    ${i ? row("당일 투자손익", value(measure([s.key], i - 1, i).pnl)) : row("당일 투자손익", "최초 평가일")}
    ${i || (st.pin !== null && st.pin !== i) ? go("attribution", st.pin !== null && st.pin !== i ? "고정한 구간 분석" : "이 계좌의 변동 분석") : "<p>이전 평가일이 없습니다.</p>"}
    <div class="section"><h2>선택일의 기록</h2>
    ${
      ev?.side
        ? `<h3 class="${side(ev)}">${ev.side} 판단 · ${ev.id}</h3><p>${ev.reason}</p>
       ${ev.blocked ? `<p class="warn">실행 차단 · ${ev.blocked}</p>` : ""}
       <p>${linked(ev).length ? "이후 체결 연결 · " + ev.id : "연결된 체결 없음"}</p>${go("review " + ev.id, "당시 정보로 복기")}`
        : ev
          ? `<h3>${ev.qty > 0 ? "매수" : "매도"} 체결</h3><p>${won(ev.price)} × ${Math.abs(ev.qty)}주 · ${ev.ref ? "판단 " + ev.ref + " 연결" : "판단 ID 없음 · 귀속 보류"}</p>`
          : `<p>이날 판단·체결 기록이 없습니다.</p>${go("day " + records(n).at(-1).i, "최근 판단일로 이동")}`
    }
    </div>`;
}
function present(s) {
  return `<div class="section"><h2>최근 확인 사항 <small>2026.12.02 기준</small></h2>
    ${row(s.note, `<span class="${alerts(s) === "미도달" ? "" : "warn"}">${alerts(s)}</span>`)}
    <p>${s.name} · ${won(s.alert)} ${s.op}${!s.prices.length ? " · 종가가 없어 도달 여부를 알 수 없습니다." : ""}</p>
    ${s.order ? `${row("체결 대기 · " + labels[s.key], '<span class="up">매수</span> ' + s.order.qty + "주 × " + won(s.order.price))}<p>지정가 주문 · 판단 ID 미제공</p>` : row("체결 대기", "없음")}
  </div>`;
}
function pinned() {
  const { day: i, pin, symbol: n } = st,
    s = stocks[n];
  if (pin === null) return "<small>날짜를 고정하고 다른 날과 비교하세요.</small>";
  if (pin === i) return "<small>차트를 움직여 다른 날짜를 고르세요.</small>";
  const a = Math.min(i, pin),
    b = Math.max(i, pin),
    sum = measure([s.key], a, b);
  return `<div class="pinresult"><small>${md(a)} → ${md(b)} · 종목 등락률 / 계좌 투자손익</small>
    ${value(100 * (s.prices[b] / s.prices[a] - 1), "%")} · ${value(sum.pnl)}${sum.flows ? " <small>순입출금 " + value(sum.flows) + " 제외</small>" : ""}</div>`;
}
function stockView() {
  const { symbol: n, day: i } = st,
    s = stocks[n],
    p = s.prices[i],
    prev = s.prices[i - 1];
  const head = `<div class="headline"><div><h1>${s.name}</h1><small>${s.code} · ${labels[s.key]}</small></div>
    ${btn("list", "종목 변경 ⌄", null, 'class="mobile"')}</div>`;
  const list = `<aside class="queue">${queue()}</aside>`;
  if (!p)
    return `${list}<section>${head}<h2 class="warn section">시세 미확인</h2><p>가격과 평가액을 표시할 수 없습니다. 보유 목록에 없는 관심 종목입니다.</p>${present(s)}</section>`;
  const marks = events().map((e) => ({
    i: e.i,
    cls: e.side ? side(e) : tone(e.qty),
    label: e.side ? "판" : "체",
  }));
  return `${list}
  <section class="center">${head}
    <div class="quote"><strong class="hero fig">${won(p)}</strong>${prev ? value((p / prev - 1) * 100, "%") : "최초 관측"}<small>${prev ? "전일 대비 · " : ""}${days[i]} 종가</small></div>
    <div class="compact"><span>${series[n][i].qty}주 · 계좌 ${won(series[n][i].value)}</span><span class="${alerts(s) !== "미도달" ? "warn" : ""}">최근 ${alerts(s)}${s.order ? " · 대기 1" : ""}</span></div>
    <div class="chart" data-plot>${line(s.prices, marks, i, st.pin, [], s.alert)}${axis(end)}</div>
    <div class="legend"><span>종가</span><span class="dashed">관심가 ${won(s.alert)}</span><span>판 · 판단</span><span>체 · 체결</span></div>
    ${controls("day", i, 0, end, "관측일")}
    <div class="events">${events()
      .map((e) =>
        btn(
          "day " + e.i,
          `<small>${md(e.i)}</small><strong class="${e.side ? side(e) : tone(e.qty)}">${e.side ? e.side + " 판단" : (e.qty > 0 ? "매수" : "매도") + " 체결"}</strong>`,
          e.i === i,
        ),
      )
      .join("")}${btn("day " + end, "최근 종가", i === end)}</div>
    <div class="pin">${btn("pin", st.pin === null ? "기준일 고정" : md(st.pin) + " 고정 해제", st.pin !== null)}${pinned()}</div>
    <div class="mobile box">${inspect()}</div>${present(s)}
  </section><aside class="panel desktop">${inspect()}</aside>`;
}
const accountOptions = () =>
  held
    .map((s) =>
      btn("key " + s.key, (st.keys.includes(s.key) ? "✓ " : "") + labels[s.key], st.keys.includes(s.key)),
    )
    .join("");
function attribution() {
  const { keys, a, b, handle } = st;
  const sum = measure(keys, a, b);
  const amounts = days.map((_, i) => keys.reduce((v, k) => v + worth.v[k][i], 0));
  const flows = deposits.filter((d) => keys.includes(d.key));
  const entries = flows.filter((d) => d.i > a && d.i <= b);
  const parts = held.flatMap((s, n) => (keys.includes(s.key) ? [{ s, n, ...measure([s.key], a, b) }] : []));
  const scale = Math.max(1, ...parts.map((p) => Math.abs(p.pnl)));
  return `<section class="center">
    <h1>평가액은 왜 달라졌을까?</h1>
    <div class="group">${accountOptions()}</div><span class="minimum warn" role="status"></span>
    <div class="quote"><strong class="hero fig">${won(sum.end)}</strong><small>${days[b]} 기말 평가액 · ${keys.length}계좌</small></div>
    <div class="stats">${metric("평가액 증감", value(sum.end - sum.base))}${metric("순입출금", value(sum.flows))}${metric("투자손익", value(sum.pnl))}</div>
    <div class="chart" data-plot>${line(
      amounts,
      flows.map((d) => ({ i: d.i, label: d.amount > 0 ? "입" : "출", cls: "" })),
      b,
      a,
    )}${axis(end)}</div>
    <div class="group dates">${choose(["기초 " + days[a], "기말 " + days[b]], handle, "handle")}</div>
    ${controls("range", handle ? b : a, handle ? a + 1 : 0, handle ? end : b - 1, handle ? "기말 평가일" : "기초 평가일")}
    <div class="group">${btn("span 0", "전체", a === 0 && b === end)}${btn("span 5", "최근 5거래일", a === end - 5 && b === end)}
    ${flows.map((d) => btn("jump " + d.i, md(d.i) + (d.amount > 0 ? " 입금일" : " 출금일"), a === d.i - 1 && b === d.i)).join("")}</div>
    <p>차트에서 두 기준선을 옮겨 보세요. 기초 종가 이후부터 기말 종가까지 계산합니다. 입·출은 외부 자금 이동입니다.</p>
    </section>
    <aside class="panel"><h2>투자손익 기여</h2><p>${days[a]} → ${days[b]} · KRW</p>
    ${parts
      .map((p) =>
        btn(
          "open " + p.n,
          `<span class="row">${labels[p.s.key]} ${value(p.pnl)}</span>
      <span class="meter"><i class="${tone(p.pnl)}" style="width:${(Math.abs(p.pnl) * 50) / scale}%;${p.pnl < 0 ? "right" : "left"}:50%"></i></span>
      <small>${p.s.name} · 기말 보유 내역 →</small>`,
          null,
          'class="contribution"',
        ),
      )
      .join("")}
    ${row("합계", value(sum.pnl))}${row("투자수익률", value(sum.rate, "%"))}
    <div class="section"><h2>계산 근거</h2>
    ${row("기초 평가액", won(sum.base))}
    ${entries.map((d) => row(md(d.i) + " " + labels[d.key] + (d.amount > 0 ? " 입금" : " 출금"), value(d.amount))).join("") || row("순입출금", "0원")}
    ${row("투자원금", won(sum.principal))}${row("기말 평가액", won(sum.end))}
    <p>투자손익 = 기말 평가액 − 투자원금<br>수익률 = 투자손익 ÷ 투자원금<br>각 계좌는 한 종목과 원화 현금만 보유합니다.</p></div></aside>`;
}
function outcome(d) {
  const b = Math.min(end, d.i + st.horizon);
  const s = stocks[d.symbol],
    sc = score(d, b),
    acct = measure([s.key], d.i, b);
  const matches = linked(d).filter((f) => f.i <= b);
  const other = fills.filter((f) => f.symbol === d.symbol && f.i > d.i && f.i <= b && !matches.includes(f));
  return `<h2>결과 대조</h2><p>${days[d.i]} → ${days[b]} · ${b - d.i}거래일</p>
    <div class="group">${[1, 5, 10, end - d.i]
      .filter((h, i, hs) => h <= end - d.i && hs.indexOf(h) === i)
      .map((h) => btn("horizon " + h, h === end - d.i ? "최근까지" : h + "일", h === st.horizon))
      .join("")}</div>
    ${row("종목 등락률", value(sc.ret, "%"))}
    ${sc.bench === null ? "<p>기준 종목 자체는 초과 성과 비교를 생략합니다.</p>" : row("온결 인덱스", value(sc.bench, "%")) + row("지수 대비", value(sc.excess, "%p"))}
    <div class="section"><h2>판단과 체결</h2>
    ${row("다시 고른 판단", st.answer)}${row("기록된 판단 · " + d.id, d.side)}
    ${d.blocked ? '<p class="warn">실행 차단 · ' + d.blocked + "</p>" : ""}
    ${
      matches
        .map(
          (
            f,
          ) => `<p>${md(f.i)} 매수 체결 · ${Math.abs(f.qty)}주 × ${won(f.price)}<br>판단 ID ${d.id} 일치 · 기말 종가 ${won(s.prices[b])}</p>
      ${row("해당 물량 평가손익", value(f.qty * (s.prices[b] - f.price)))}`,
        )
        .join("") || "<p>구간 내 연결된 체결 없음</p>"
    }
    ${other.map((f) => `<p class="warn">${md(f.i)} 매도 ${Math.abs(f.qty)}주 × ${won(f.price)}<br>판단 ID 없음 · 이 판단에 귀속하지 않습니다.</p>`).join("")}
    ${row(labels[s.key] + " 전체 손익", value(acct.pnl))}
    <p>순입출금을 제외한 계좌 손익입니다. 기존 보유분도 포함합니다. 다시 고른 판단은 주문이나 가상 수익으로 계산하지 않습니다.</p>
    ${go("outcome " + b, "같은 기간의 변동 분석")}</div>`;
}
function review() {
  const d = decisions[st.case],
    s = stocks[d.symbol],
    r = series[d.symbol][d.i],
    after = !!st.answer,
    b = after ? d.i + st.horizon : d.i;
  const prices = s.prices.slice(0, b + 1);
  const relative = (vs) => vs.slice(0, b + 1).map((x) => (x / vs[d.i] - 1) * 100);
  return `<section class="center"><h1>그날이라면 어떻게 했을까?</h1>
   <label class="case">판단 기록 <select id="case">${decisions.map((c, i) => `<option value="${i}" ${st.case === i ? "selected" : ""}>${days[c.i]} · ${stocks[c.symbol].name} · ${c.id}</option>`).join("")}</select></label>
   <div class="quote"><strong class="hero fig">${won(r.price)}</strong><small>${days[d.i]} 판단일 종가</small></div>
   <div class="chart">${line(after ? relative(prices) : prices, [], after ? b : d.i, after ? d.i : null, after && d.symbol !== 2 ? relative(index) : [])}${axis(b)}</div>
   <div class="legend"><span>${s.name} ${after ? "· 판단일 대비 등락률" : "· 종가"}</span>${after && d.symbol !== 2 ? '<span class="dashed">온결 인덱스</span>' : ""}</div>
   <div class="stats">${metric("당시 보유", r.qty + "주")}${metric("평균 매입가", won(r.avg))}${metric(labels[s.key] + " 현금", won(r.cash))}</div>
   <div class="section"><h2>당시 근거</h2><p class="prose">${d.reason}</p><h3>판단을 바꿀 조건</h3><p class="prose">${d.risk}</p>
   ${d.blocked ? '<p class="warn">실행 차단 · ' + d.blocked + "</p>" : ""}</div></section>
   <aside class="panel">${
     after
       ? outcome(d)
       : `<h2>내 선택</h2><p>당시 가격과 근거만 보고 판단해 보세요. 선택하면 원래 판단과 이후 성과가 열립니다.</p>
     <div class="answers">${["매수", "관망", "매도"].map((t) => btn("answer " + t, t, null, `class="${side({ side: t })}"`)).join("")}</div>
     <p>주문은 전송되지 않으며 선택은 이 화면에서만 유지됩니다.</p>`
   }
     <div class="section">${after ? btn("again", "다시 해보기") : ""}${go("next", "다음 판단")}</div>
   </aside>`;
}
const tips = [
  "종목을 고른 뒤 차트를 누르거나 좌우로 움직여 보세요. 관측일의 보유 수량과 현금, 손익이 함께 바뀝니다. 차트 아래의 판단·체결을 누르면 해당 날짜로 이동합니다. 기준일을 고정하면 다른 날과의 종목 등락률과 계좌 손익을 비교할 수 있습니다. 최근 주문은 시점이 달라 별도로 표시합니다.",
  "입금일을 누른 뒤 평가액 증감과 투자손익을 비교해 보세요. 차트에서 가까운 경계선을 끌거나 기초·기말을 선택해 하루씩 움직일 수 있습니다. 계좌 기여 행을 누르면 기말 보유 내역을 봅니다.",
  "기존 기록을 보기 전에 판단을 골라 보세요. 결과에서 비교 기간을 바꿔 보세요. D1은 체결 연결을, D4는 같은 종목의 매도 체결이 있어도 판단 연결을 보류하는 경우를 보여줍니다.",
];
const dialog = $("dialog");
function modal(title, html) {
  $("#title").textContent = title;
  $("#contents").innerHTML = html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function capture(screen, alt) {
  const image = (width) => window.labImages?.[screen + width] ?? "../build/lab/" + screen + width + ".png";
  return `<picture><source media="(max-width:600px)" srcset="${image(390)}"><img alt="현행 ${alt} 화면" src="${image(1366)}"></picture>`;
}
function compare(tab = 0) {
  const switching = dialog.open;
  const screen = ["today", "assets", "detail"][tab];
  modal(
    "현행과 비교",
    `<div class="group">${choose(["A 종목 연결", "B 변동 분석", "C 판단 복기"], tab, "compare")}</div>
    <h3>현행</h3><p>${
      [
        "오늘의 대기 주문은 종목 검색으로 이어집니다. 계좌와 가격 추이를 확인하려면 자산과 시장으로 이동합니다.",
        "자산에서 기간을 정하면 평가액과 원금, 성과 상세를 읽을 수 있습니다. 입금 전후를 보려면 날짜를 직접 찾아야 합니다.",
        "기록 상세에 판단, 채점, 주문 계획과 근거가 함께 나옵니다. 복기하기 전에 결론을 먼저 보게 됩니다.",
      ][tab]
    }</p>
    <h3>실험</h3><p>${tips[tab]}</p>
    <p>${["같은 종목의 주문과 판단을 한곳에 모아도 관계를 확정하려면 별도 ID가 필요합니다.", "계좌마다 한 종목뿐인 예시입니다. 다종목 계좌의 종목별 기여도는 따로 검증해야 합니다.", "합성 체결에만 식별자를 추가했습니다. 가격 등락과 계좌 손익은 다른 지표입니다."][tab]}</p>
    ${go("try " + tab, "직접 해보기")}
    <div class="section"><h3>현행 화면 · main f1a479b</h3>
    <p>같은 합성 사례 · 그래파이트 · 2026.12.02 16:00 KST</p>
    ${capture(screen, ["오늘", "자산", "판단 상세"][tab])}
    ${tab === 0 ? capture("market", "시장") : ""}</div>`,
  );
  if (switching) dialog.querySelector("[aria-pressed=true]").focus();
}
function announce() {
  const { symbol: n, day: i, keys, a, b, mode } = st;
  const s = stocks[n],
    d = decisions[st.case];
  $("#status").textContent =
    mode === 0
      ? s.name +
        " " +
        (s.prices.length
          ? days[i] + " 종가 " + won(s.prices[i]) + " 평가액 " + won(series[n][i].value)
          : alerts(s))
      : mode === 1
        ? days[a] + " ~ " + days[b] + " 투자손익 " + won(measure(keys, a, b).pnl)
        : sLabel(d) +
          (st.answer
            ? " 기존 판단 " +
              d.side +
              " 이후 " +
              st.horizon +
              "일 등락률 " +
              score(d, d.i + st.horizon).ret.toFixed(2) +
              "%"
            : " 판단 선택");
}
function sLabel(d) {
  return stocks[d.symbol].name + " " + days[d.i];
}
function paint(sliding = false) {
  const main = $("main"),
    el = document.activeElement,
    action = el?.dataset?.do;
  const focus = main.contains(el)
    ? action
      ? '[data-do="' + action + '"]'
      : el.id
        ? "#" + el.id
        : null
    : null;
  const old = $("input[type=range]");
  const dom = document.createElement("div");
  dom.innerHTML =
    banner() + `<div class="layout view${st.mode}">${[stockView, attribution, review][st.mode]()}</div>`;
  const next = dom.querySelector("input[type=range]");
  // Keep native slider node under a pointer; update only its siblings on input.
  if (sliding && old && next && old.id === next.id) {
    const card = old.closest(".center"),
      fresh = dom.querySelector(".center");
    const children = [...fresh.children];
    for (const child of [...card.children]) {
      if (!child.contains(old)) child.replaceWith(children[[...card.children].indexOf(child)]);
      else {
        child.querySelector("label span").innerHTML = fresh.querySelector("label span").innerHTML;
        child
          .querySelectorAll("button")
          .forEach((b, i) => (b.disabled = fresh.querySelectorAll(".scrub button")[i].disabled));
        old.setAttribute("aria-valuetext", next.getAttribute("aria-valuetext"));
      }
    }
    $(".panel").innerHTML = dom.querySelector(".panel").innerHTML;
  } else main.replaceChildren(...dom.childNodes);
  document.querySelectorAll("nav button").forEach((b, i) => b.setAttribute("aria-pressed", i === st.mode));
  if (focus) {
    const target = main.querySelector(focus);
    if (target && !target.disabled) target.focus({ preventScroll: true });
    else main.querySelector("input[type=range]")?.focus({ preventScroll: true });
  }
  announce();
}
function changeMode(mode) {
  st.mode = mode;

  window.scrollTo(0, 0);
}
function seek(i) {
  if (st.mode === 0) st.day = Math.min(end, Math.max(0, i));
  else if (st.handle) st.b = Math.min(end, Math.max(st.a + 1, i));
  else st.a = Math.min(st.b - 1, Math.max(0, i));
}
function act(cmd) {
  const [k, v] = cmd.split(" "),
    n = Number(v);
  if (k === "list") return modal("종목 선택", queue());
  if (k === "compare") return compare(n);
  if (k === "help")
    return modal(
      "사용법",
      '<p class="prose">' +
        tips[st.mode] +
        "</p><p>키보드로 날짜 슬라이더에서 방향키를 사용할 수 있습니다. 모든 종목과 계좌, 거래는 합성 사례입니다.</p>" +
        (window.labImages ? "" : '<a class="save" href="/lab-offline.html" download>HTML 저장 ↓</a>'),
    );
  if (dialog.open) dialog.close();
  const s = stocks[st.symbol],
    d = decisions[st.case];
  switch (k) {
    case "try":
      if (n === 0) {
        st.symbol = 0;
        st.pin = null;
        st.day = end;
      }
      if (n === 1) {
        st.a = 0;
        st.b = end;
        st.keys = ["main", "bio"];
        st.handle = 0;
      }
      if (n === 2) {
        st.case = 0;
        st.answer = null;
        st.horizon = 5;
      }
      changeMode(n);
      break;
    case "pin":
      st.pin = st.pin === null ? st.day : null;
      break;
    case "stock":
      if (st.symbol !== n) {
        st.symbol = n;
        st.day = end;
        st.pin = null;
      }
      break;
    case "day":
      st.day = n;
      break;
    case "move":
      seek((st.mode === 0 ? st.day : st.handle ? st.b : st.a) + n);
      break;
    case "review":
      st.answer = null;
      st.horizon = 5;
      st.case = decisions.findIndex((r) => r.id === v);
      changeMode(2);
      break;
    case "attribution":
      st.keys = [s.key];
      if (st.pin !== null && st.pin !== st.day) {
        st.a = Math.min(st.pin, st.day);
        st.b = Math.max(st.pin, st.day);
      } else {
        st.b = st.day;
        st.a = Math.max(0, st.b - 5);
      }
      changeMode(1);
      break;
    case "key":
      if (st.keys.includes(v) && st.keys.length === 1) {
        $(".minimum").textContent = "계좌를 하나 이상 선택하세요.";
        return;
      }
      st.keys = st.keys.includes(v) ? st.keys.filter((key) => key !== v) : [...st.keys, v];
      break;
    case "handle":
      st.handle = n;
      break;
    case "span":
      st.a = n ? end - n : 0;
      st.b = end;
      break;
    case "jump":
      st.a = n - 1;
      st.b = n;
      break;
    case "open":
      st.symbol = n;
      st.pin = st.a;
      st.day = st.b;
      changeMode(0);
      break;
    case "answer":
      st.answer = v;
      break;
    case "horizon":
      st.horizon = n;
      break;
    case "outcome":
      st.keys = [stocks[d.symbol].key];
      st.a = d.i;
      st.b = n;
      changeMode(1);
      break;
    case "next":
      st.answer = null;
      st.horizon = 5;
      st.case = (st.case + 1) % decisions.length;
      changeMode(2);
      break;
    case "again":
      st.answer = null;
      st.horizon = 5;
      break;
  }
  paint();
  if (["answer", "again", "review", "outcome", "attribution", "open", "try", "next"].includes(k)) {
    const target = $(k === "answer" || k === "again" ? ".panel" : "h1");
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    if ((k === "answer" || k === "again") && innerWidth <= 900) target.scrollIntoView({ block: "start" });
  }
  if (k === "stock" && $(".mobile").offsetWidth) {
    $("h1").tabIndex = -1;
    $("h1").focus();
  }
}
document.addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.id === "guide") compare(st.mode);
  if (button.dataset.mode) {
    changeMode(Number(button.dataset.mode));
    paint();
  }
  if (button.dataset.do) act(button.dataset.do);
});
document.addEventListener("change", (e) => {
  if (e.target.id === "theme") document.documentElement.dataset.palette = e.target.value;
  if (e.target.id === "case") {
    st.case = Number(e.target.value);
    st.answer = null;
    st.horizon = 5;
    paint();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.type === "range") {
    seek(Number(e.target.value));
    paint(true);
  }
});
let drag;
function point(e) {
  return Math.max(0, Math.min(end, Math.round(((e.clientX - drag.left) * end) / drag.width)));
}
$("main").addEventListener("pointerdown", (e) => {
  const plot = e.target.closest("[data-plot]");
  if (!plot || !e.isPrimary || e.button !== 0) return;
  const { left, width } = plot.querySelector(".plot").getBoundingClientRect();
  drag = { left, width, id: e.pointerId };
  $("main").setPointerCapture(e.pointerId);
  const i = point(e);
  if (st.mode === 1 && Math.abs(i - st.a) !== Math.abs(i - st.b))
    st.handle = Number(Math.abs(i - st.b) < Math.abs(i - st.a));
  seek(i);
  paint();
});
$("main").addEventListener("pointermove", (e) => {
  if (drag?.id !== e.pointerId) return;
  const i = point(e);
  if (i !== (st.mode === 0 ? st.day : st.handle ? st.b : st.a)) {
    seek(i);
    paint();
  }
});
$("main").addEventListener("lostpointercapture", () => (drag = null));
if (window.saFamily) document.body.textContent = "가족 보기에서는 실험실을 사용할 수 없습니다.";
else {
  const selected = new URLSearchParams(location.search).get("lab");
  if (selected === "B") st.mode = 1;
  if (selected === "C") st.mode = 2;
  paint();
}
