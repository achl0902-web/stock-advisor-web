"use strict";
const { dates, stocks, accounts, records, cash } = sample;
const last = dates.length - 1;
const pages = ["assets", "today", "market", "log"],
  names = ["자산", "오늘", "시장", "기록"];
const app = document.querySelector("#app"),
  modal = document.querySelector("dialog");
const dirs = ["A", "B", "C"];
let dir = new URLSearchParams(location.search).get("v");
if (!dirs.includes(dir)) dir = "A";
let selected = [true, true, false],
  start = 0,
  point = last,
  span = 0,
  stock = 0,
  zoom = 30,
  cursor = last;
let candles = true,
  attribution = false;
let query = "",
  filter = -1,
  loaded = 20,
  focusTask = 0,
  detail = 0,
  score = false;
const path = [
  "M3 12a9 9 0 0 0 18 0H12V3a9 9 0 0 0-9 9 M16 3v5h5a8 8 0 0 0-5-5",
  "M4 5h16v16H4z M8 3v4m8-4v4M4 10h16M8 15l3 3 5-5",
  "M5 3v4m0 9v5M3 7h4v9H3zM12 3v9m0 6v3m-2-9h4v6h-4zM19 3v3m0 7v8M17 6h4v7h-4z",
  "M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3",
  "M9 6l6 6-6 6",
  "M15 6l-6 6 6 6",
  "M6 9l6 6 6-6",
  "M5 5l14 14M5 19L19 5",
  "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
  "M3 18L11 10l4 4 6-8M15 6h6v6",
  "M12 4l10 17H2zM12 10v4m0 3v.1",
  "M12 3a9 9 0 1 0 .01 0M12 7v5l3 2",
  "M4 7h5m4 0h7M4 17h8m4 0h4M9 4h4v6H9zM12 14h4v6h-4z",
];
const icon = (i) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${path[i]}"/></svg>`;
const money = (n) => n.toLocaleString("ko-KR") + "원";
const signed = (n) => (n > 0 ? "+" : "") + money(n);
const rate = (n) => (n > 0 ? "+" : "") + (100 * n).toFixed(2) + "%";
const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
const delta = (d, base) =>
  `<b class="${tone(d)}">${signed(d)}　${rate(d / base)}</b>`;
const pick = (key, i, label, on) =>
  `<button data-act="${key}-${i}" aria-pressed="${on}">${label}</button>`;
const accountName = () => accounts.filter((_, i) => selected[i]).join(" + ");
const row = (l, r, action = "", c = "") => {
  const tag = action ? "button" : "div";
  return `<${tag} class="row ${c}" ${action ? 'data-act="' + action + '"' : ""}><span>${l}</span><span>${r}</span>${action ? icon(4) : ""}</${tag}>`;
};
const total = (i, sel = selected) =>
  stocks.reduce(
    (sum, s) => sum + (sel[s.a] ? s.c[i] * s.qty : 0),
    cash.reduce((sum, x, a) => sum + (sel[a] ? x : 0), 0),
  );
const since = (n) =>
  n
    ? dates.findIndex(
        (d) => Date.parse(d) >= Date.parse(dates[last]) - n * 86400000,
      )
    : 0;
const periods = (key, value) =>
  `<div class="choices">${[7, 30, 90, 0].map((n, i) => pick(key, n, ["1주", "1개월", "3개월", "전체"][i], value === n)).join("")}</div>`;
function plot(series, from, index, asset = false) {
  const data = series.slice(from);
  const bars = !asset && dir === "B" && candles;
  const high = bars
    ? data.map((v, i) => Math.max(v, series[from + i - 1] ?? v) + 500)
    : data;
  const low = bars
    ? data.map((v, i) => Math.min(v, series[from + i - 1] ?? v) - 500)
    : data;
  const max = Math.max(...high),
    min = Math.min(...low);
  const x = (i) => (1000 * (i - from)) / (last - from),
    y = (v) => 158 - (146 * (v - min)) / (max - min || 1);
  const line = data.map((v, i) => x(i + from) + "," + y(v)).join(" ");
  const id = asset ? "point" : "cursor";
  return `<div class="plot">
 <svg viewBox="0 0 1000 170" preserveAspectRatio="none" aria-hidden="true">
 <defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".21"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
 ${[12, 85, 158].map((h) => `<path class="grid" d="M0 ${h}H1000"/>`).join("")}
 ${
   bars
     ? data
         .map((v, i) => {
           const o = series[from + i - 1] ?? v,
             w = Math.min(28, 600 / data.length);
           return `<g class="${tone(v - o)}" stroke="currentColor" fill="currentColor"><path d="M${x(from + i)} ${y(high[i])}V${y(low[i])}" vector-effect="non-scaling-stroke"/><rect x="${x(from + i) - w / 2}" y="${y(Math.max(o, v))}" width="${w}" height="${Math.max(1, Math.abs(y(o) - y(v)))}"/></g>`;
         })
         .join("")
     : `<polygon fill="url(#wash)" points="0,170 ${line} 1000,170"/>
 <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="2.4" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`
 }
 ${asset && series[Math.max(0, from - 1)] >= min && series[Math.max(0, from - 1)] <= max ? `<path class="baseline" d="M0 ${y(series[Math.max(0, from - 1)])}H1000"/>` : ""}
 </svg>
 ${[max, (max + min) / 2, min].map((value) => `<span aria-hidden="true" class="tick" style="top:${y(value) / 1.7}%">${asset ? (value / 10000).toLocaleString("ko-KR", { maximumFractionDigits: 0 }) + "만" : value.toLocaleString("ko-KR")}</span>`).join("")}
 <div class="marker" style="left:${x(index) / 10}%;--y:${y(series[index]) / 1.7}%"></div>
 <input type="range" aria-label="${asset ? "평가액" : "종가"} 기록 탐색" aria-valuetext="${dates[index]} ${money(series[index])}" min="${from}" max="${last}" value="${index}" id="${id}">
 </div><div class="ends"><span>${dates[from]}</span><span>${dates[last]}</span></div>
 <div class="read"><button data-act="${id}-0" aria-label="이전 기록" ${index === from ? "disabled" : ""}>${icon(5)}</button>
 <output>${dates[index]}　<strong>${money(series[index])}</strong></output>
 <button data-act="${id}-1" aria-label="다음 기록" ${index === last ? "disabled" : ""}>${icon(4)}</button></div>
 <small class="limits">${asset ? "<span>평가액</span>" : bars ? "일봉" : "종가"}　최저 ${money(min)}　최고 ${money(max)}${asset && series[Math.max(0, from - 1)] >= min && series[Math.max(0, from - 1)] <= max ? '<span class="key">투자원금</span>' : ""}</small>`;
}
const block = (html, c = "") => `<section class="${c}">${html}</section>`;
function assets() {
  const series = dates.map((_, i) => total(i)),
    amount = series[last],
    base = series[Math.max(0, start - 1)];
  const scope = `<button class="scope" aria-haspopup="dialog" data-act="scope">${accountName()}${icon(6)}</button>`;
  const head = `<div class="between"><span>실제 평가액 · 12.02 종가</span>${scope}</div>
 <h1>${money(amount)}</h1><div class="change">투자손익　${delta(amount - base, base)}</div>
 <small>성과 ${dates[start]} – ${dates[last]} · KRW</small>`;
  const contributions = stocks
    .filter((s) => selected[s.a])
    .map((s) => {
      const d = (s.last - s.c[Math.max(start - 1, 0)]) * s.qty;
      return row(s.name, `<b class="${tone(d)}">${signed(d)}</b>`);
    })
    .join("");
  const chart =
    periods("span", span) +
    plot(series, start, point, true) +
    `
 <details><summary>투자원금 ${money(base)}</summary><p>기초 ${dates[Math.max(0, start - 1)]} 평가액 ${money(base)}<br>순입출금 0원 · 투자손익 ÷ 투자원금</p></details>`;
  const parts = stocks
    .map((s, i) => [s.name, s.last * s.qty, "stock-" + i, accounts[s.a]])
    .filter((p) => accounts.some((a, i) => a === p[3] && selected[i]))
    .sort((a, b) => b[1] - a[1]);
  parts.push([
    "현금",
    cash.reduce((sum, x, a) => sum + (selected[a] ? x : 0), 0),
    "",
    "원화",
  ]);
  const mix =
    `<h2>보유 구성</h2><small>${accountName()} · 12.02 종가</small>
 <div class="stack">${parts.map(([, v], i) => `<i style="flex:${v};background:var(--s${i})"></i>`).join("")}</div>` +
    parts
      .map(([name, v, act, a], i) =>
        row(
          `<i class="chip" style="background:var(--s${i})"></i>${name}<small>${a}</small>`,
          `<strong>${money(v)}</strong><small>${rate(v / amount).slice(1)}</small>`,
          act,
        ),
      )
      .join("");
  const compare =
    `<h2>계좌별 성과</h2><small>실제 · 동일 기간 · 선택 합계와 별도</small>` +
    accounts
      .map((a, i) => {
        const sel = accounts.map((_, j) => i === j),
          v = total(last, sel),
          b = total(Math.max(0, start - 1), sel);
        return row(
          a,
          `<strong>${money(v)}</strong><small class="${tone(v - b)}">${signed(v - b)}　${rate((v - b) / b)}</small>`,
        );
      })
      .join("");
  if (dir === "B")
    return (
      block(head + periods("span", span), "hero") +
      block(compare, "compare") +
      block(
        "<h2>평가액 이력</h2>" +
          plot(series, start, point, true) +
          chart.slice(chart.indexOf("<details>")),
        "history",
      ) +
      block(mix)
    );
  if (dir === "C")
    return (
      block(
        head +
          periods("span", span) +
          '<div class="mode">' +
          pick("attr", 0, "평가액 추이", !attribution) +
          pick("attr", 1, "종목별 손익", attribution) +
          "</div>" +
          (attribution ? contributions : plot(series, start, point, true)),
        "hero",
      ) +
      block(row("성과 분석", "원금 및 계좌 비교", "analysis") + mix) +
      `<template id="analysis">${chart.slice(chart.indexOf("<details>")) + compare}</template>`
    );
  return (
    block(head + chart, "hero") +
    `<aside>${block(mix) + block(compare)}</aside>`
  );
}
const tasks = [
  [
    "삼성전자",
    "관심가 도달",
    "84,500원",
    "84,000원 이상 · 주 계좌",
    "stock-0",
    9,
  ],
  [
    "SK하이닉스",
    "체결 대기",
    "210,000원 × 5주",
    "매수 지정가 · 주 계좌",
    "order",
    11,
  ],
  [
    "삼성바이오로직스",
    "시세 미확인",
    "가격 없음",
    "900,000원 이하 · 바이오",
    "missing",
    10,
  ],
];
function today() {
  const task = (i) => {
    const [name, status, value, line, act, svg] = tasks[i];
    return row(
      `<small class="${i === 1 ? "" : "warn"}">${icon(svg)}${status}</small><strong>${name}</strong>`,
      `${value}<small>${line}</small>`,
      act,
      "task",
    );
  };
  const title = "<small>12월 2일 수요일</small><h1>오늘 확인할 3건</h1>";
  const t = tasks[focusTask];
  const matrix = block(
    '<div class="between"><h2>확인 대상 3건</h2><small>12.02 종가 · 원</small></div><div class="matrix"><div>종목 / 상태</div><div>조건 / 주문</div><div>종가</div></div>' +
      tasks
        .map(
          ([name, status, , , act], i) =>
            `<button class="matrix" data-act="${act}"><span>${name}<small class="${i === 1 ? "" : "warn"}">${status}</small></span><span>${["≥ 84,000", "210,000", "≤ 900,000"][i]}<small>${["주 계좌", "주 계좌 · 매수 5주", "바이오"][i]}</small></span><span>${["84,500", "216,000", "미확인"][i]}${icon(4)}</span></button>`,
        )
        .join(""),
  );
  const list =
    dir === "B"
      ? matrix
      : dir === "C"
        ? block(
            title +
              `<div class="choices">${["도달", "대기", "미확인"].map((s, i) => pick("task", i, s, i === focusTask)).join("")}</div><h2>${t[0]}</h2>${t[1]}　${t[2]}<p>${t[3]}</p><button class="cta" data-act="${t[4]}">${["관심가 보기", "관련 판단 찾기", "누락 정보 보기"][focusTask]}${icon(4)}</button>`,
            "hero",
          ) +
          block(
            "<h2>나머지 확인 항목</h2>" +
              [0, 1, 2]
                .filter((i) => i !== focusTask)
                .map(task)
                .join(""),
          )
        : block(title + tasks.map((_, i) => task(i)).join(""), "hero");
  return (
    "<div>" +
    list +
    block(row("미도달 · 셀트리온", "178,000원 이하", "stock-2")) +
    "</div><aside>" +
    block(
      `<h2>운용 계좌</h2><small>주 계좌 + 바이오 · 12.02 평가</small>${row("평가손익", delta(total(last, [true, true, false]) - total(last - 1, [true, true, false]), total(last - 1, [true, true, false])))}<strong>${money(total(last, [true, true, false]))}</strong>`,
    ) +
    block(
      '<h2 class="virtual">QLD 가상 전략</h2><p>이탈 중 · SGOV 대기</p><small>12.10 복귀 예상 · 실제 주문과 별도</small>',
    ) +
    "</aside>"
  );
}
function market() {
  const s = stocks[stock];
  const table = stocks
    .map((x, i) =>
      row(
        x.name + "<small>" + x.code + "</small>",
        money(x.last) +
          `<small class="${tone(x.last - x.prev)}">${rate(x.last / x.prev - 1)}</small>`,
        "select-" + i,
        stock === i ? "current" : "",
      ),
    )
    .join("");
  const list = block(
    "<h2>관심종목</h2>" + table + row("USD/KRW", "1,300.00"),
    "watch",
  );
  const mode =
    dir === "B"
      ? '<div class="mode">' +
        pick("bar", 1, "일봉", candles) +
        pick("bar", 0, "종가선", !candles) +
        "</div>"
      : "";
  const chart = block(
    `<button class="scope" data-act="list" aria-haspopup="dialog">${s.name}　${s.code}${icon(6)}</button>
 <h1>${money(s.last)}</h1>전일 대비　${delta(s.last - s.prev, s.prev)}
 <small>2026-12-02 정규장 종가 · 원</small>` +
      periods("zoom", zoom) +
      mode +
      plot(s.c, since(zoom), cursor),
    "hero",
  );
  const levels = block(
    "<h2>관심가</h2>" +
      [
        "84,000원 이상 · 도달",
        "설정 없음",
        "178,000원 이하 · 미도달",
        "설정 없음",
      ][stock] +
      row("관심가 전체", "3건", "levels"),
  );
  return dir === "B"
    ? list + "<div>" + chart + levels + "</div>"
    : "<div>" + chart + levels + "</div>" + (dir === "C" ? "" : list);
}
function report(i) {
  const { k, date, decision, j, reason } = records[i],
    s = stocks[k];
  return `<small>${date} · ${accounts[s.a]}</small><h2>${s.name}　${decision}</h2><p>${reason}</p>${row("판단 당시 가격", money(s.c[j]))}<p>채점 대기 · 체결 여부는 확인할 수 없습니다.</p>${row("시장 보기", s.code, "stock-" + k)}`;
}
function results() {
  const items = [];
  records.slice(0, loaded).forEach(({ k, j, date, decision, reason }, i) => {
    const s = stocks[k];
    if (
      filter === 3
        ? !selected[s.a] || j < start
        : filter !== -1 && s.a !== filter
    )
      return;
    if (![date, s.name, s.code, decision].join(" ").includes(query.trim()))
      return;
    if (dir === "B") {
      items.push([
        i,
        `<button class="entry ${detail === i ? "current" : ""}" data-act="report-${i}"><span>${date.slice(5)}</span><strong>${s.name}</strong><b class="${decision === "매수" ? "up" : decision === "매도" ? "down" : ""}">${decision}</b><span>${money(s.c[j])}<small>${accounts[s.a]}</small></span></button>`,
      ]);
      return;
    }
    items.push([
      i,
      row(
        `<strong>${s.name}</strong><small>${date} · ${accounts[s.a]}</small>${dir === "C" ? "<p>" + reason + "</p>" : ""}`,
        `<b class="${decision === "매수" ? "up" : decision === "매도" ? "down" : ""}">${decision}</b><small>${money(s.c[j])}</small>`,
        "report-" + i,
        dir === "B" && i === detail ? "current" : "",
      ),
    ]);
  });
  if (items.length && !items.some(([i]) => i === detail)) {
    detail = items[0][0];
    return results();
  }
  if (!items.length) detail = -1;
  return (
    `<small role="status">전체 25건 중 ${loaded}건 불러옴 · 결과 ${items.length}건${dir === "B" ? " · 2026년" : ""}</small>` +
    (items.map((x) => x[1]).join("") || "<p>조건에 맞는 판단이 없습니다.</p>") +
    (loaded < 25
      ? '<button class="more" data-act="more">이전 판단 5건 더 불러오기</button>'
      : "")
  );
}
function log() {
  const controls = `<div class="between"><h2>판단 기록</h2><div class="choices">${pick("score", 0, "판단", !score) + pick("score", 1, "성적", score)}</div></div>`;
  if (score) return block(controls + "<p>아직 채점된 판단이 없습니다.</p>");
  return (
    "<div>" +
    block(
      controls +
        `<div class="search">${icon(8)}<input type="search" aria-label="판단 검색" placeholder="종목, 티커, 날짜, 판단 검색"><button data-act="filter">${icon(12)}${["전체", ...accounts, "자산 범위"][filter + 1]}</button></div>${filter === 3 ? "<small>" + accountName() + " · " + dates[start] + " – 2026-12-02</small>" : ""}`,
      "tools",
    ) +
    block(results(), "results") +
    '</div><aside id="side">' +
    side() +
    "</aside>"
  );
}
function side() {
  return dir === "B"
    ? detail < 0
      ? ""
      : block(report(detail))
    : block(
        "<h2>검색 범위</h2><p>불러온 판단에서만 검색합니다. 더 오래된 판단은 목록 아래에서 추가할 수 있습니다.</p>",
      );
}
function page() {
  return Math.max(0, pages.indexOf(location.hash.slice(1)));
}
function render(restore) {
  const n = page();
  document.body.className = dir;
  document.title = names[n] + " | 나의 투자 · " + dir;
  app.innerHTML = `<header><div class="mast"><div class="brand"><svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M2 20 10 12V28H2ZM13 13 21 5V28H13ZM24 8 30 2V28H24Z"/></svg>나의 투자</div>
 <nav>${names.map((label, i) => `<a href="#${pages[i]}" ${i === n ? 'aria-current="page"' : ""}>${icon(i)}${label}</a>`).join("")}</nav>
 <div class="switch" role="group" aria-label="시안 선택"><button class="help" data-act="help">합성 데이터</button>${dirs.map((d, i) => pick("dir", i, d, d === dir)).join("")}</div></div></header>
 <main tabindex="-1"><div class="stamp"><b>${names[n]}</b><span>2026.12.02　16:00 KST 수집</span></div>
 <div class="layout ${pages[n]}">${[assets, today, market, log][n]()}</div></main>`;
  const input = app.querySelector("[type=search]");
  if (input) input.value = query;
  if (restore === ".results") {
    const el =
      [...app.querySelectorAll('.results [data-act^="report-"]')].find(
        (x) => Number(x.dataset.act.split("-")[1]) >= 20,
      ) || app.querySelector("[type=search]");
    el.focus();
  } else if (restore)
    app.querySelector(restore)?.focus({ preventScroll: true });
}
function openSheet(title, body) {
  modal.innerHTML = `<div class="between"><h2 id="title">${title}</h2><button aria-label="닫기" data-act="close">${icon(7)}</button></div>${body}`;
  modal.showModal();
}
function go(n) {
  if (page() !== n) location.hash = pages[n];
  else {
    render();
    scrollTo(0, 0);
  }
}
window.onhashchange = () => {
  modal.close();
  render();
  scrollTo(0, 0);
  app.querySelector("main").focus({ preventScroll: true });
};
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-act]");
  if (!button) return;
  const key = button.dataset.act,
    [act, id] = key.split("-"),
    i = Number(id);
  let restore = '[data-act="' + key + '"]';
  if (modal.open) modal.close();
  switch (act) {
    case "help":
      return openSheet(
        "B1 시안 비교",
        "<p>실제 계좌와 연결되지 않은 합성 예시입니다. A · B · C를 눌러 같은 조건을 비교하세요.</p>" +
          row("A", "잔고와 추이부터", "dir-0") +
          row("B", "계좌와 가격 대조", "dir-1") +
          row("C", "한 건씩 검토", "dir-2") +
          "<p>자산에서 기간을 바꾸고 그래프를 드래그하세요. 오늘의 대기 주문을 누르면 티커로 판단을 찾습니다.</p><small>기준일 2026.12.02 · 고정 수량, 순입출금 0원, 원화만 사용합니다. 실제 거래소 휴장일은 반영하지 않았습니다.</small>",
      );
    case "close":
      return;
    case "bar":
      candles = !!i;
      break;
    case "attr":
      attribution = !!i;
      break;
    case "dir":
      dir = dirs[i];
      history.replaceState(null, "", "?v=" + dir + location.hash);
      break;
    case "scope":
      return openSheet(
        "합산 계좌",
        accounts
          .map(
            (a, j) =>
              `<label><input type="checkbox" value="${j}" ${selected[j] ? "checked" : ""}>${a}</label>`,
          )
          .join("") + '<button class="cta" data-act="apply">선택 적용</button>',
      );
    case "apply":
      selected = Array.from(modal.querySelectorAll("input"), (x) => x.checked);
      restore = "[data-act=scope]";
      break;
    case "analysis":
      return openSheet(
        "성과 분석",
        document.querySelector("template").innerHTML,
      );
    case "span":
      span = i;
      start = since(i);
      point = last;
      break;
    case "zoom":
      zoom = i;
      cursor = last;
      break;
    case "point":
      point += i ? 1 : -1;
      restore = "#point";
      break;
    case "cursor":
      cursor += i ? 1 : -1;
      restore = "#cursor";
      break;
    case "task":
      focusTask = i;
      break;
    case "stock":
    case "select":
      stock = i;
      cursor = last;
      if (page() === 2) {
        render('[data-act="list"]');
        scrollTo(0, 0);
        return;
      }
      return go(2);
    case "list":
      return openSheet(
        "관심종목",
        stocks
          .map((x, j) =>
            row(
              x.name,
              money(x.last),
              "select-" + j,
              stock === j ? "current" : "",
            ),
          )
          .join(""),
      );
    case "levels":
      return openSheet(
        "관심가 전체",
        row("삼성전자", "84,000원 이상 · 도달", "stock-0") +
          row("셀트리온", "178,000원 이하 · 미도달", "stock-2") +
          row("삼성바이오로직스", "시세 미확인", "missing"),
      );
    case "missing":
      return openSheet(
        "시세 미확인",
        "<p>삼성바이오로직스 · 바이오</p><p>900,000원 이하 조건을 확인할 종가가 없습니다. 도달 여부는 보류합니다.</p>",
      );
    case "order":
      query = "000660";
      filter = -1;
      score = false;
      return go(3);
    case "filter":
      return openSheet(
        "기록 범위",
        ["전체", ...accounts, "자산 범위"]
          .map((s, j) => row(s, j === filter + 1 ? "선택됨" : "", "set-" + j))
          .join(""),
      );
    case "set":
      filter = i - 1;
      restore = "[data-act=filter]";
      break;
    case "score":
      score = !!i;
      break;
    case "more":
      loaded = 25;
      restore = ".results";
      break;
    case "report":
      detail = i;
      if (dir !== "B" || innerWidth < 960)
        return openSheet("판단 상세", report(i));
      break;
  }
  render(restore);
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.type === "checkbox") {
    modal.querySelector(".cta").disabled = !modal.querySelector(":checked");
  } else if (el.type === "search") {
    query = el.value;
    document.querySelector(".results").innerHTML = results();
    document.querySelector("#side").innerHTML = document.querySelector(
      '[data-act^="report"]',
    )
      ? side()
      : "";
  } else if (el.type === "range") {
    if (el.id === "point") point = +el.value;
    else cursor = +el.value;
    const plotEl = el.closest(".plot"),
      read = plotEl.nextElementSibling.nextElementSibling;
    const updated = document.createElement("div");
    updated.innerHTML =
      el.id === "point"
        ? plot(
            dates.map((_, j) => total(j)),
            start,
            point,
            true,
          )
        : plot(stocks[stock].c, since(zoom), cursor);
    plotEl.querySelector(".marker").style.cssText =
      updated.querySelector(".marker").style.cssText;
    el.setAttribute(
      "aria-valuetext",
      updated.querySelector("input").getAttribute("aria-valuetext"),
    );
    read.innerHTML = updated.querySelector(".read").innerHTML;
  }
});
render();
