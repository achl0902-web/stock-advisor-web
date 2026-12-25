import { bindAllocation, bindWeights, weightStrip, animateGiftBasis, giftComparison, donutShares, turnDonut } from "./asset-basis-motion.js";
// 자산: 계좌(보유·비중·손익), 관심가(가격선 사다리·날짜), ETF 구성 감시.
import { ACCOUNT_ORDER, state, accountKeys, accountLabel, accountShort, accountView, viewOn, inUsd, levelItems, levelLabel, levelNote, todayKST, worthSeries, quoteStatus, livePositionsMatch, accountLifecycle, historicalAccountKeys, historicalScopeKeys, HISTORICAL_BROKERS, alignedViews, noBoardText } from "./store.js";
import { SERIES, CASH, donut, line, bindLines, lineData, dayText } from "./chart.js";
import { snapshotAmounts, rollAmounts, finishAmountRolls, stopWatchingAmounts } from "./asset-motion.js";
import { lastSeen, noteSeen, markChanged, noteLate, miniBar, syncMini } from "./asset-glance.js";
import { valuationDepth, bridgeFigure } from "./performance-visuals.js";
import { snapshotLine, moveLine } from "./chart-motion.js";
import { slide } from "./slide.js";
import { validRows as validEtfRows, period as etfReturnPeriod, signed as etfSigned } from "./etf-performance.js";
import { normalizeDateRange, rangePercent, shiftDateIndexByDays, mainHistoryWindow } from "./date-range.js";
import { giftEvents, withoutGifts } from "./gift-scenario.js";
import { mergedView } from "./portfolio-merge.js";
import { inline, markdown } from "./md.js";
import { view, esc, money, nf, pct, tone, dateLabel, dday, distText, krwShort, usdShort, qtyText, head, subtabs, chips, bindChips, icon, MARKET_TABS } from "./ui.js";


/* ---------- 계좌: 위에 기간(버튼·슬라이더), 선택 계좌의 투자성과·평가액 추이·종목 구성 ---------- */
const PERIODS = [["7", "1주"], ["30", "1개월"], ["90", "3개월"], ["365", "1년"], ["all", "전체"]];
// 선택한 기간은 양끝 모두 같은 형식으로 보여 주고, 기초 평가일은 아래 성과에 별도로 표시한다.
const rangeDate = d => d?.slice(2).replaceAll("-", ".") || "–";
const spokenDate = d => { const [year, month, day] = d.split("-"); return `${year}년 ${Number(month)}월 ${Number(day)}일`; };
// 날짜 입력의 iOS 기본 UI는 고유 너비가 커서 카드 밖으로 튀어나온다.
// 표시 너비는 우리 컨트롤이 담당하고, 투명한 날짜 입력은 터치·키보드·접근성에 그대로 쓴다.
function datePicker(end, label, date, min, max) {
  return `<label class="date-field"><span>${label}</span>
    <span class="date-select">
      <span class="date-value fig" data-date-value="${end}" aria-hidden="true">${date.replaceAll("-", ".")}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></svg>
      <input type="date" data-date="${end}" value="${date}" min="${min}" max="${max}" aria-label="성과 ${label}">
    </span>
  </label>`;
}
// 고른 기간: preset을 누르면 끝은 마지막 날, 슬라이더를 움직이면 preset이 풀린다. 날짜는 worth.t의 값
const win = { preset: "main-start", from: null, to: null };
let wantedUnit = "KRW"; // 사용자가 고른 통화. 환율 이력이 잠깐 비어 원화로만 보여도 지우지 않는다
let unit = "KRW"; // 계좌 탭의 성과를 원화로 볼지 달러로 볼지
let unitOn = false; // 지금 화면이 원/달러 고르기를 쓰는지(계좌 탭만)
let trends = []; // 지금 화면에 그린 성과 칸들 [{key, now, label}]: 기간을 바꾸면 이것만 다시 그린다
let activeRangeEnd = "to"; // 손잡이가 겹쳐도 어느 날짜를 조정할지 명시적으로 고를 수 있다
let rangeStepDays = 7;
let applyPeriodPreset = null; // bindRange가 정하는 프리셋 상태 변경 함수. 도크 버튼도 같은 함수를 부른다.
let applyAssetPreset = null; // 자산 화면의 것. 보관해 둔 화면을 다시 붙일 때 되돌린다(그사이 ETF 화면이 위 값을 바꾼다).
let giftMode = "actual"; // 재방문·공유 보기에서 항상 실제 증여 반영으로 시작
let historicalIncluded = false; // 명시적으로 포함할 때만 반영
const archiveKeys = () => historicalScopeKeys(state.model?.worth, historicalIncluded, !!window.saFamily);

function presetWindow(t, selection = win) {
  if (selection.preset === "main-start") {
    const worth = state.model?.worth;
    const life = accountLifecycle(worth, "main");
    return mainHistoryWindow(t, worth?.v?.main, !life?.invalid && life?.first >= 0 ? life.first : 0);
  }
  if (selection.preset === "all") return { from: t[0], to: t.at(-1) };
  if (!selection.preset) return normalizeDateRange(t, selection.from || t[0], selection.to || t.at(-1));
  const from = new Date(Date.parse(t.at(-1)) - +selection.preset * 86400000).toISOString().slice(0, 10);
  return { from: t.find(d => d >= from) || t[0], to: t.at(-1) };
}

// 기간 고르기: 버튼(1주~전체)과 시작·끝 손잡이 두 개짜리 슬라이더. 단일 DOM으로
// 하단 기간 도크에 옮겨 담는다(상단에는 조작 패널을 두지 않는다). 복제하지 않는다.
function sliderBox(t, w) {
  const at = d => rangePercent(t.indexOf(d), t.length);
  return `<div class="slider" data-active-end="${activeRangeEnd}" role="group" aria-label="시작일과 종료일 범위 슬라이더" style="--a:${at(w.from)}%;--b:${at(w.to)}%">
      <span class="slider-track" aria-hidden="true"><i></i></span>
      <input type="range" data-end="from" min="0" max="${t.length - 1}" value="${t.indexOf(w.from)}" aria-label="기간 시작일" aria-valuetext="${esc(spokenDate(w.from))}" ${t.length < 2 ? "disabled" : ""}>
      <input type="range" data-end="to" min="0" max="${t.length - 1}" value="${t.indexOf(w.to)}" aria-label="기간 종료일" aria-valuetext="${esc(spokenDate(w.to))}" ${t.length < 2 ? "disabled" : ""}>
    </div>`;
}

function handlePicker() {
  return `<div class="range-handles" role="group" aria-label="조정할 슬라이더 손잡이 선택">
    ${[["from", "시작일"], ["to", "종료일"]].map(([end, label]) => `<button type="button" data-select-end="${end}" aria-pressed="${activeRangeEnd === end}" aria-label="${label} 손잡이 선택">${label} <span data-handle-date="${end}"></span></button>`).join("")}
  </div>`;
}

let rangeUnitSeg = "";
function rangeBox({ units = false } = {}) {
  unitOn = units && !!inUsd(state.model.worth);
  unit = unitOn ? wantedUnit : "KRW";
  const t = state.model.worth?.t;
  if (!t?.length) return "";
  const unitSeg = unitOn ? `<div class="seg seg-unit" role="group" aria-label="통화 기준">${[["KRW", "원"], ["USD", "$"]].map(([v, l]) => `<button type="button" data-unit="${v}" aria-pressed="${unit === v}" aria-label="${v === "KRW" ? "원화 기준" : "달러 기준"}">${l}</button>`).join("")}</div>` : "";
  rangeUnitSeg = unitSeg;
  return rangeControls(t, win, { extra: giftSettings() });
}
function rangeControls(t, selection, { extra = "", accounts = true } = {}) {
  const span = (Date.parse(t.at(-1)) - Date.parse(t[0])) / 86400000;
  if (selection.preset && selection.preset!=="all" && +selection.preset>span+7) selection.preset="all";
  const w = presetWindow(t, selection);
  // 상단 조작 패널은 두지 않는다. .range-top은 숨긴 채로 도크 프리셋의 단일
  // 상태 원본으로만 두고, 슬라이더는 periodDock()이 하단 기간 도크로 옮긴 뒤
  // 빈 껍데기는 제거한다. 손잡이 선택(시작일·종료일) 버튼은 기본 도크에 두지 않고
  // 정밀 조정 안에 둔다. 날짜는 성과 본문과 정밀 조정에서 확인한다.
  return `<section class="range" aria-label="기간">
    <div class="range-top" hidden><div class="seg seg-fill" role="group" aria-label="기간 빠르게 고르기">${PERIODS.map(([v, l]) => `<button type="button" data-period="${v}" aria-pressed="${selection.preset === v}" ${v !== "all" && +v > span + 7 ? "disabled" : ""}>${l}</button>`).join("")}</div></div>
    <div class="range-portable">
      ${sliderBox(t, w)}
    </div>
    <details class="range-fine">
      <summary>정밀 조정 · 날짜 직접 선택</summary>
      <div class="range-fine-controls">
        ${handlePicker()}
        <div class="range-inputs" role="group" aria-label="기간 날짜 직접 선택">
          ${datePicker("from", "시작일", w.from, t[0], t.at(-1))}
          ${datePicker("to", "종료일", w.to, t[0], t.at(-1))}
        </div>
        <div class="range-step-mode" role="group" aria-label="날짜 미세 조정 단위"><span>날짜 미세 조정</span>
          ${[1, 7].map(days => `<button type="button" data-step-days="${days}" aria-pressed="${rangeStepDays === days}">${days}일씩</button>`).join("")}
        </div>
        <div class="range-steps" role="group" aria-label="시작일과 종료일 미세 조정">
          ${[["from", "시작일"], ["to", "종료일"]].map(([end, label]) => `<div class="range-step-pair" role="group" aria-label="${label} 조정"><span>${label}</span><button type="button" data-step-end="${end}" data-step="-1" aria-label="${label} ${rangeStepDays}일 전">−${rangeStepDays}일</button><button type="button" data-step-end="${end}" data-step="1" aria-label="${label} ${rangeStepDays}일 후">+${rangeStepDays}일</button></div>`).join("")}
        </div>
      </div>
    </details>
    ${extra}
  </section>`;
}

function giftSettings() {
  const hasGift = giftEvents(state.model.worth, compareKeys()).length;
  const available = historicalAccountKeys(state.model.worth);
  const ready = available.length === HISTORICAL_BROKERS.length;
  if (window.saFamily) return "";
  return `<details class="gift-settings" ${giftMode === "without" ? "open" : ""}>
    <summary>상세 설정</summary>
    <div class="gift-settings-body">
      ${hasGift ? `<span>증여 시나리오</span>
      <div class="seg gift-mode" role="group" aria-label="증여에 따른 투자성과 계산 방식">
        <button type="button" data-gift-mode="actual" aria-pressed="${giftMode === "actual"}">증여 반영</button>
        <button type="button" data-gift-mode="without" aria-pressed="${giftMode === "without"}">증여하지 않았다면</button>
      </div>
      <p class="hint">기본은 실제 잔고입니다. 가상 모드는 증여 당시 주식을 매도하지 않고 계속 보유했다고 가정한 성과만 비교합니다. 실제 보유 종목·잔고·거래내역은 바뀌지 않습니다.</p>` : ""}
      <span>과거 증권계좌</span>
      <div class="seg gift-mode history-mode" role="group" aria-label="과거 증권계좌 포함 여부">
        <button type="button" data-history-mode="include" aria-pressed="${ready && historicalIncluded}" ${ready?"":"disabled"}>포함</button>
        <button type="button" data-history-mode="exclude" aria-pressed="${!ready || !historicalIncluded}" ${ready?"":"disabled"}>제외</button>
      </div>
      <p class="hint">나무증권 · 토스증권</p>
      ${ready?"":'<p class="hint tone-warn" role="status">두 계좌의 평가 이력이 모두 준비되면 함께 포함할 수 있습니다.</p>'}
    </div>
  </details>`;
}

function priceStatusBar() {
  const status = quoteStatus(state.model);
  // 수집 시각은 머리글에 있다. 여기서는 지났거나 없는 것만 말하고, 할 말이 없으면 낭독기에만 남긴다.
  const at = !status.asof ? noBoardText(state.model) : status.ageMinutes >= 30 ? `시세 수집 후 ${status.ageMinutes < 60 ? `${status.ageMinutes}분` : `${Math.floor(status.ageMinutes / 60)}시간`} 경과` : `시세 ${dateLabel(status.asof)} 수집`;
  const delayed = new Set(status.stale.map(x => x.sym));
  const failed = status.errors.filter(x => !delayed.has(x));
  const stale = status.stale.length ? (window.saFamily
    ? `<span>일부 시세 날짜 지연</span>`
    : `<details><summary>시세 날짜 지연 ${status.stale.length}건 · 상세 보기</summary><p>${status.stale.map(x => `${esc(x.sym)}: ${esc(x.date || "가격 없음")} (기준 ${esc(x.expected || "확인 불가")})`).join(" · ")}</p></details>`) : "";
  const errors = failed.length ? (window.saFamily
    ? `<span>시세 수집 실패 ${failed.length}건</span>`
    : `<details><summary>시세 수집 실패 ${failed.length}건</summary><p>${esc(failed.join(", "))}</p></details>`) : "";
  const fx = state.model.fxStale ? `<span>환율 종가가 지연되어 달러 자산의 현재 원화 환산을 보류했습니다.</span>` : "";
  const quiet = status.level === "ok" && !fx;
  return `<aside class="price-status ${status.level}${quiet ? " sr" : ""}" role="status"><span>${at} </span>${stale}${errors}${fx}</aside>`;
}

const TOP = 64; // 위 막대 높이(56) + 여유
// iOS 날짜 선택기/키보드가 열린 동안 하단 도크를 감춘다. 닫으면 그대로 복원한다.
// WebKit의 native date picker는 focus() 없이도 열릴 수 있어 실제 pointer/click도 감지한다.
addEventListener("pointerdown", e => {
  document.documentElement.classList.toggle("date-editing", !!e.target.closest?.(".date-select"));
}, { capture: true });
addEventListener("click", e => {
  if (e.target.closest?.(".date-select")) document.documentElement.classList.add("date-editing");
});
addEventListener("focusin", e => {
  if (e.target.matches?.('input[data-date]')) document.documentElement.classList.add("date-editing");
});
addEventListener("focusout", e => {
  if (e.target.matches?.('input[data-date]')) queueMicrotask(() => {
    if (!document.activeElement?.matches?.('input[data-date]')) document.documentElement.classList.remove("date-editing");
  });
});
addEventListener("change", e => {
  if (e.target.matches?.('input[data-date]')) document.documentElement.classList.remove("date-editing");
});
function bindRange({ dates = state.model.worth?.t, selection = win, redraw = drawTrends, accounts = true, onSettle = null } = {}) {
  const t = dates;
  if (!t?.length) return;
  // 기간 조작은 하단 도크에 있는 단일 DOM만 쓴다. periodDock()이 먼저
  // 슬라이더·정밀 날짜·계좌·상세 설정을 도크로 옮겼으므로, 여기서 노드를
  // 찾을 때는 도크 안을 포함해 화면 전체에서 찾는다. 복제하지 않는다.
  const ins = end => view.querySelectorAll(`.slider input[data-end="${end}"]`);
  // 손잡이와 노란색 구간을 같은 전체 날짜 좌표계에 맞춘다.
  // min/max를 상대 손잡이 값으로 바꾸면 native thumb가 전체 축 위의 다른 위치로 이동한다.
  // 서로 교차하지 못하게 하는 제약은 input/pointer 이벤트의 customWindow에서만 처리한다.
  const show = (a, b) => {
    ins("from").forEach(x => { x.value = a; x.setAttribute("aria-valuetext", spokenDate(t[a])); });
    ins("to").forEach(x => { x.value = b; x.setAttribute("aria-valuetext", spokenDate(t[b])); });
    view.querySelectorAll(".slider").forEach(box => {
      box.style.setProperty("--a", `${rangePercent(a, t.length)}%`);
      box.style.setProperty("--b", `${rangePercent(b, t.length)}%`);
    });
    view.querySelectorAll('[data-date="from"]').forEach(x => { x.value = t[a]; });
    view.querySelectorAll('[data-date="to"]').forEach(x => { x.value = t[b]; });
    view.querySelectorAll('[data-date-value="from"]').forEach(x => { x.textContent = t[a].replaceAll("-", "."); });
    view.querySelectorAll('[data-date-value="to"]').forEach(x => { x.textContent = t[b].replaceAll("-", "."); });
    view.querySelectorAll('[data-label="from"]').forEach(x => { x.textContent = rangeDate(t[a]); });
    view.querySelectorAll('[data-label="to"]').forEach(x => { x.textContent = rangeDate(t[b]); });
    view.querySelectorAll('[data-handle-date="from"]').forEach(x => { x.textContent = rangeDate(t[a]); });
    view.querySelectorAll('[data-handle-date="to"]').forEach(x => { x.textContent = rangeDate(t[b]); });
  };
  const current = presetWindow(t, selection);
  show(t.indexOf(current.from), t.indexOf(current.to));
  const selectEnd = end => {
    activeRangeEnd = end;
    view.querySelectorAll(".slider").forEach(box => { box.dataset.activeEnd = end; });
    view.querySelectorAll("[data-select-end]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.selectEnd === end));
    });
  };
  const customWindow = (a, b) => {
    if (selection === win) finishAmountRolls(view);
    Object.assign(selection, { preset: null, from: t[a], to: t[b] });
    show(a, b);
    view.querySelectorAll("[data-period]").forEach(x => x.setAttribute("aria-pressed", "false"));
  };
  let raf = 0, draft, rangePending = false;
  const slider = view.querySelector(".slider");
  // Keep the pre-drag text only for the final animation; never animate draft updates.
  const beginDraft = () => {
    if (onSettle) rangePending = true;
    if (selection !== win || draft) return;
    draft = snapshotAmounts(view);
    stopWatchingAmounts();
  };
  const scheduleDraw = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { if (view.contains(slider)) redraw(); });
  };
  const commitDraft = (animate = true) => {
    cancelAnimationFrame(raf);
    const before = draft;
    draft = null;
    redraw();
    if (animate && before) rollAmounts(view, before);
    rangePending = false; onSettle?.(animate);
  };
  const commit = update => {
    const before = draft ?? (selection === win ? snapshotAmounts(view) : null);
    draft = null;
    cancelAnimationFrame(raf);
    update();
    redraw();
    if (before) rollAmounts(view, before);
    rangePending = false; onSettle?.(true);
  };
  view.querySelectorAll("[data-select-end]").forEach(button => button.addEventListener("click", () => selectEnd(button.dataset.selectEnd)));
  view.querySelectorAll("[data-step-days]").forEach(button => button.addEventListener("click", () => {
    rangeStepDays = Number(button.dataset.stepDays);
    view.querySelectorAll("[data-step-days]").forEach(x => x.setAttribute("aria-pressed", String(x === button)));
    view.querySelectorAll("[data-step-end]").forEach(x => {
      const direction = Number(x.dataset.step);
      x.textContent = `${direction < 0 ? "−" : "+"}${rangeStepDays}일`;
      x.setAttribute("aria-label", `${x.dataset.stepEnd === "from" ? "시작일" : "종료일"} ${rangeStepDays}일 ${direction < 0 ? "전" : "후"}`);
    });
  }));
  view.querySelectorAll(".slider input").forEach(input => input.addEventListener("input", () => {
    const box = input.closest(".slider");
    let a = +box.querySelector('[data-end="from"]').value, b = +box.querySelector('[data-end="to"]').value;
    if (a > b) { if (input.dataset.end === "from") a = b; else b = a; }
    selectEnd(input.dataset.end);
    beginDraft();
    customWindow(a, b);
    scheduleDraw(); // 끄는 동안 한 화면에 한 번만 다시 그린다
  }));
  view.querySelectorAll(".slider input").forEach(input => {
    input.addEventListener("pointerdown", () => selectEnd(input.dataset.end));
    input.addEventListener("change", () => { if (draft || rangePending) commitDraft(); });
    input.addEventListener("pointercancel", () => { if (draft || rangePending) commitDraft(false); });
  });
  // 막대의 빈 곳도 탭·가로 드래그로 조작한다. 손잡이를 누르면 native range가 처리한다.
  // 터치가 세로로 움직일 때는 브라우저의 본문 스크롤을 막지 않는다.
  view.querySelectorAll(".slider").forEach(box => {
    let pointer = null;
    const move = e => {
      if (pointer !== e.pointerId || !t.length) return;
      const track = box.querySelector(".slider-track").getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - track.left) / track.width));
      const value = Math.round(ratio * (t.length - 1));
      const current = presetWindow(t, selection);
      const a = t.indexOf(current.from), b = t.indexOf(current.to);
      const end = activeRangeEnd;
      const nextA = end === "from" ? Math.min(value, b) : a;
      const nextB = end === "to" ? Math.max(value, a) : b;
      if (nextA === a && nextB === b) return;
      beginDraft();
      customWindow(nextA, nextB);
      scheduleDraw();
    };
    box.addEventListener("pointerdown", e => {
      if (e.target.closest("input") || t.length < 2) return;
      pointer = e.pointerId;
      box.setPointerCapture?.(pointer);
      move(e);
    });
    box.addEventListener("pointermove", move);
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) box.addEventListener(event, e => {
      if (pointer !== e.pointerId) return;
      pointer = null;
      if (draft || rangePending) commitDraft(event === "pointerup");
    });
  });
  // 긴 이력의 1픽셀 차이가 며칠씩 벌어지는 모바일에서 7일 단위로 조정한다.
  view.querySelectorAll("[data-step-end]").forEach(btn => btn.addEventListener("click", () => {
    const w = presetWindow(t, selection);
    let a = t.indexOf(w.from), b = t.indexOf(w.to);
    const delta = Number(btn.dataset.step) * rangeStepDays;
    if (btn.dataset.stepEnd === "from") a = Math.min(shiftDateIndexByDays(t, a, delta), b);
    else b = Math.max(shiftDateIndexByDays(t, b, delta), a);
    selectEnd(btn.dataset.stepEnd);
    if (selection === win) moving = "window";
    commit(() => customWindow(a, b));
  }));
  view.querySelectorAll("[data-date]").forEach(input => input.addEventListener("change", () => {
    const current = presetWindow(t, selection);
    const a = view.querySelector('[data-date="from"]').value || current.from;
    const b = view.querySelector('[data-date="to"]').value || current.to;
    const w = normalizeDateRange(t, a, b, input.dataset.date);
    if (selection === win) moving = "window";
    commit(() => customWindow(w.start, w.end));
  }));
  if (accounts) view.querySelectorAll("[data-unit]").forEach(btn => btn.addEventListener("click", () => {
    const before = snapshotAmounts(view);
    unit = wantedUnit = btn.dataset.unit;
    view.querySelectorAll("[data-unit]").forEach(x => x.setAttribute("aria-pressed", String(x === btn)));
    view.querySelectorAll("[data-krw]").forEach(x => { x.textContent = short(+x.dataset.krw, Number(x.dataset.fx)); }); // 합계·계좌·종목 평가액
    holds?.();
    redraw();
    rollAmounts(view, before);
  }));
  // 프리셋 상태 변경은 한 함수에서만 한다. 숨긴 원본 버튼과 도크 버튼이
  // 같은 함수를 부르므로, 도크 버튼이 원본 버튼을 대신 눌러 줄 필요가 없다.
  // 원본 버튼은 syncPeriodDock()이 읽는 눌림 상태 원본으로만 남는다.
  const applyPreset = value => commit(() => {
    if (selection === win) moving = "window";
    selection.preset = value;
    const w = presetWindow(t, selection);
    show(t.indexOf(w.from), t.indexOf(w.to));
    view.querySelectorAll("[data-period]").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.period === value)));
  });
  applyPeriodPreset = applyPreset;
  if (accounts) applyAssetPreset = applyPreset;
  view.querySelectorAll("[data-period]").forEach(btn => btn.addEventListener("click", () => applyPreset(btn.dataset.period)));
}

// 다시 그리면 성과 칸 높이가 기간마다 달라진다(표시, 매도 목록 등). 보던 내용이 화면에서
// 움직이지 않도록, 화면 맨 위에 걸친 칸 하나를 기준으로 잡아 두었다가 그만큼 스크롤을 되돌린다.
// 아이폰 사파리는 이 보정을 브라우저가 해 주지 않는다.
function keepPlace(redraw) {
  // A focused control remains mounted; avoid compensating scroll for changes
  // above it while the user is actively manipulating the range or scope.
  if(document.activeElement?.closest(".period-dock")) { redraw(); return; }
  const marks = [...view.querySelectorAll("[data-trend], [data-trend] + *")];
  const below = marks.map(el => [el, el.getBoundingClientRect().top]).filter(([, y]) => y >= TOP);
  const pick = below.length ? below.reduce((p, q) => q[1] < p[1] ? q : p) : null;
  redraw();
  if (!pick || pick[1] > innerHeight || !pick[0].isConnected) return; // 바꿔 끼운 칸이 기준이었으면 위쪽은 그대로다
  const d = pick[0].getBoundingClientRect().top - pick[1];
  if (Math.abs(d) >= 1) scrollBy(0, d);
}

// 성과 칸 자리: 그리기는 drawTrends가 한다. key: 계좌·계좌 목록, now: {계좌: 지금 평가액}
function trend(key, now, label, controls) {
  trends.push({ key, now, label });
  return `<div class="trend" data-trend="${trends.length - 1}">
    <div data-trend-summary>${state.model.worth?.t?.length ? "" : '<p class="hint">투자성과 이력이 없습니다. 시세 수집을 확인하세요.</p>'}</div>
    <div data-trend-chart></div>
    <div class="asset-controls">${controls}</div>
    ${priceStatusBar()}
    <details class="asset-comparison" data-asset-compare>
      <summary>계좌별 성과 비교 <span>실제 이력</span></summary>
      <div data-compare-body></div>
    </details>
  </div>`;
}

// 투자손익을 나눠 보기: 판 것(실현) + 배당·이자 + 아직 들고 있는 것의 평가손익 변화. 기간 중 판 종목 목록
function realizedBlock(sum) {
  const names = state.model.names;
  const row = (label, v, note = "") => `<li><span>${label}${note ? `<small>${note}</small>` : ""}</span><b class="fig tone-${tone(v)}">${won(v)}</b></li>`;
  const sells = sum.sells.slice(0, 8);
  return `<details class="breakdown-details"><summary>투자손익 나눠 보기</summary><div class="breakdown">
    <ul class="bd">
      ${row("실현손익", sum.realized, "판 종목, 이동평균 원가")}
      ${row("배당·이자", sum.income, "세금 뺀 금액")}
      ${row("평가손익 변화", sum.unrealized, "아직 들고 있는 종목")}
    </ul>
    ${sells.length ? `<details class="sells"><summary>기간 중 매도 ${sum.sells.length}건</summary><ul>${sells.map(x =>
      `<li><span>${esc(dayText(x.d))} ${esc(names[x.sym] || x.sym)}</span><b class="fig tone-${tone(x.v)}">${won(x.v)}</b></li>`).join("")}</ul>${sum.sells.length > 8 ? `<p class="hint">최근 8건만 보여 줍니다.</p>` : ""}</details>` : `<p class="hint">이 기간에 판 종목은 없습니다.</p>`}
    ${sum.partial ? `<p class="hint">거래내역이 없는 계좌는 실현손익을 계산하지 않아 평가손익 변화에 들어 있습니다.</p>` : ""}
  </div></details>`;
}

// 금액: 고른 통화로. signed는 부호를 붙인다
const usd = () => unitOn && unit === "USD";
const full = v => !Number.isFinite(v) ? "–" : usd() ? "$" + nf(0).format(Math.round(v)) : nf(0).format(Math.round(v)) + "원";
const won = v => (v > 0 ? "+" : v < 0 ? "−" : "") + full(Math.abs(v));
// Every displayed value carries its own valuation FX; never use a global
// current rate for a historical fallback or unknown valuation basis.
// Mark already-formatted text only: never recompute a value for animation.
const figure = (name, text) => `<span data-asset-figure="${name}"><span>${esc(text)}</span></span>`;
const short = (v,fx) => !Number.isFinite(v) ? "–" : usd() ? (Number.isFinite(fx) && fx>0 ? usdShort(v/fx) : "–") : krwShort(v);
const amt = (v,fx) => !Number.isFinite(v) ? "–" : `<span data-krw="${v}" data-fx="${Number.isFinite(fx)&&fx>0?fx:""}">${esc(short(v,fx))}</span>`;

// 끝 손잡이가 마지막 날이 아니면 그 날의 위치(구성·종목을 그날 것으로), 마지막 날이면 null(지금 시세)
function asOfIdx() {
  const w = state.model.worth, t = w?.t;
  if (!t?.length) return null;
  const i = t.indexOf(presetWindow(t).to);
  return i < 0 || i === t.length - 1 ? null : i;
}
const viewAt = k => {
  const i = asOfIdx();
  if (i == null) return accountView(k);
  return viewOn(k, i) || {key:k,a:{...state.model.accounts[k],holdings:[]},rows:[],cash:null,total:null,live:false,on:state.model.worth.t[i],historyMissing:true};
};
// 여러 계좌를 함께 볼 때는 같은 평가 기준으로 맞춘다.
const viewsAt = keys => asOfIdx() == null ? alignedViews(keys) : keys.map(viewAt);
// 종목 시트의 보유 칸이 자산 화면과 같은 날짜·통화를 쓰게 한다. on이 있으면 그날, 없으면 지금.
export function holdingsShown() {
  const i = asOfIdx();
  const t = state.model.worth?.t;
  return { on: i == null ? null : t[i], views: viewsAt(compareKeys()), show: short,
    pricePeriod: giftMode === "actual" && t?.length ? presetWindow(t) : null,
    priceKeys: selectedKeys() };
}
let holds = null, holdsAt; // 지금 화면의 구성·종목을 끝날에 맞춰 다시 그리는 함수, 그린 끝날

function drawTrends() {
  if (moving === "window") finishAmountRolls(view);
  const m = state.model, t = m.worth?.t;
  if (!t?.length) return;
  keepPlace(() => {
    const i = asOfIdx();
    if (holds && i !== holdsAt) { holdsAt = i; holds(); }
    // Refresh actual holdings/header first; the scenario projection must be last.
    paintTrends(m, t);
  });
}
// 선을 읽는 동안 맨 위 숫자가 손가락이 가리키는 날의 값이 된다. 떼면 지금 값으로 돌아온다.
// 손익·수익률은 그날을 종료일로 골랐을 때와 같은 식(평가액 − 투자원금, 손익 ÷ 투자원금)이다.
let resting = null; // 읽기 전 글자 [[요소, 원래 노드들]]
function readDay(p) {
  const box = view.querySelector(".asset-workspace");
  if (!box) return;
  if (!p) {
    resting?.forEach(([el, nodes]) => el.replaceChildren(...nodes));
    resting = null; box.classList.remove("is-reading");
    return;
  }
  if (p.v == null) return;
  const virtual = box.classList.contains("is-virtual"), cur = usd() ? "USD" : "KRW";
  const pnl = p.p != null ? p.v - p.p : null, rate = p.p > 0 ? pnl / p.p * 100 : null;
  const put = (sel, text, cls) => {
    const el = box.querySelector(sel);
    if (!el) return;
    if (!resting.some(([x]) => x === el)) resting.push([el, [...el.childNodes]]);
    const s = document.createElement("i"); s.textContent = text; if (cls) s.className = cls;
    el.replaceChildren(s);
  };
  if (!resting) {
    // 차트를 바로 짚었다 떼더라도 읽기 전의 중간 프레임으로 돌아가지 않는다.
    finishAmountRolls(box);
    resting = [];
  }
  box.classList.add("is-reading");
  const day = p.t === "지금" ? "지금" : p.t;
  put(virtual ? "[data-virtual-total]" : "[data-actual-total]", cur === "USD" ? usdShort(p.v) : p.v >= 1e8 ? `${(p.v / 1e8).toFixed(2)}억원` : krwShort(p.v)); // 끄는 동안 자릿수가 들쭉날쭉하지 않게 둘째 자리까지
  put(virtual ? "[data-virtual-basis]" : "[data-actual-basis]", `${day} 평가${virtual ? " · 가상 평가액" : " · 실제 평가액"}`);
  const [a, b] = box.querySelectorAll(".perf b");
  if (a) { a.dataset.read = "pnl"; put('.perf [data-read="pnl"]', pnl == null ? "–" : won(pnl), virtual ? "" : `tone-${tone(pnl)}`); }
  if (b) { b.dataset.read = "rate"; put('.perf [data-read="rate"]', rate == null ? "–" : pct(rate, 2), virtual ? "" : `tone-${tone(pnl)}`); }
  const span = box.querySelector(".asset-period-label .fig");
  if (span) { const from = span.dataset.from ||= span.textContent.split(" – ")[0]; put(".asset-period-label .fig", `${from} – ${day}`); }
}
let moving = null; // 다음 그리기에서 선을 잇는 방법: "window"(기간) | "values"(계좌·통화)

function paintTrends(m, t) {
  readDay(null);
  const w = presetWindow(t);
  view.querySelectorAll("[data-trend]").forEach(el => {
    const { key, now, label } = trends[+el.dataset.trend] || {};
    const summary = el.querySelector("[data-trend-summary]"), chart = el.querySelector("[data-trend-chart]");
    const detail = view.querySelector("[data-trend-detail]");
    if (!key) return;
    const inU = usd(), fxNow = m.fx;
    const nowU = inU ? (fxNow && now ? Object.fromEntries(Object.entries(now).map(([k, x]) => [k, x / fxNow])) : null) : now;
    const keys = Array.isArray(key) ? key : [key];
    const scenario = giftMode === "without" && !window.saFamily ? withoutGifts(m.worth, keys) : null;
    const hypothetical = !!scenario?.worth;
    const basis = hypothetical ? scenario.worth : m.worth;
    // 가상 모드에는 실제 현재 평가액을 끼워 넣지 않는다. 양쪽 모두 같은 이력일에 비교한다.
    const verifiedLive = !hypothetical && !!nowU && livePositionsMatch(m.worth, m.accounts, keys);
    const source = inU ? inUsd(basis) : basis;
    el.closest(".asset-workspace")?.classList.toggle("is-virtual", hypothetical);
    const today = todayKST();
    const { points, marks, sum, missing, invalid, coverage, missingFlow, archiveGaps, liveEnd } = worthSeries(source, key, w, hypothetical ? null : nowU, today, { verifiedLive });
    const realSeries = hypothetical ? worthSeries(inU ? inUsd(m.worth) : m.worth, key, w) : null;
    const real = realSeries?.sum;
    const comparisonValues = hypothetical ? giftComparison(points, realSeries?.points, sum, real) : null;
    const board = el.closest(".asset-workspace");
    if (board) board.dataset.mood = hypothetical || !sum ? "flat" : tone(sum.pnl); // 화면 위쪽 빛. 숫자·부호와 같은 값에서 정한다
    paintScenarioHeader(el.closest(".asset-workspace")?.querySelector(".asset-header"), hypothetical, sum, real);
    if (!sum) {
      const message = missingFlow?.length ? "입출금 기록이 누락된 계좌: "+missingFlow.map(accountShort).join(" · ")+". 전체 투자성과 계산을 보류합니다." : missing?.length ? "선택한 기간의 계좌 이력이 없거나 연속성을 확인할 수 없는 계좌: " + missing.map(accountShort).join(" · ") + ". 전체 투자성과 계산을 보류합니다."
        : invalid ? "비정상 평가 기록이 있어 투자성과 계산을 보류합니다."
        : "이 기간의 전체 평가 기록을 확인할 수 없습니다.";
      summary.innerHTML = `<p class="asset-period-label">성과 기간 ${esc(w.from)} – ${esc(w.to)} · ${inU ? "USD" : "KRW"}</p><p class="hint tone-warn" role="status">${esc(message)}</p>`;
      chart.innerHTML = ""; if (detail) detail.innerHTML = "";
      return;
    }
    const shownMarks = window.saFamily ? [] : hypothetical ? marks.filter(x => !/증여/.test(x.label)) : marks;
    const legend = shownMarks.length ? `<ul class="ln-legend">${shownMarks.map(x => `<li><i></i>${esc(dayText(x.t))} ${esc(x.label)}</li>`).join("")}</ul>` : "";
    const delta = hypothetical && real ? `<p class="gift-delta">실제 증여 반영 대비 손익 <b class="fig tone-${tone(sum.pnl - real.pnl)}">${won(sum.pnl - real.pnl)}</b>${sum.rate != null && real.rate != null ? ` · 수익률 <b class="fig">${(sum.rate - real.rate >= 0 ? "+" : "") + nf(2).format(sum.rate - real.rate)}%p</b>` : ""}</p>` : "";
    summary.innerHTML = `
      <p class="asset-period-label">성과 기간 <span class="fig">${esc(w.from)} – ${esc(w.to)}</span> · ${inU ? "USD" : "KRW"}</p>
      ${hypothetical ? `<div class="gift-scenario-label">가상 시나리오 · 증여하지 않고 계속 보유</div>` : ""}
      ${scenario && !hypothetical ? `<p class="hint tone-warn">증여 미반영 비교를 계산할 수 없습니다. ${esc(scenario.reason)}</p>` : ""}
      <div class="perf">
        <div><span>${hypothetical ? "가상 투자손익" : "투자손익"}</span><b class="fig tone-${tone(sum.pnl)}">${figure("profit", won(sum.pnl))}</b></div>
        <div><span>${hypothetical ? "가상 투자수익률" : "투자수익률"}</span><b class="fig tone-${tone(sum.pnl)}">${figure("return", sum.rate != null ? pct(sum.rate, 2) : "–")}</b></div>
      </div>
      ${delta}
      ${archiveGaps?.length ? `<p class="hint tone-warn">${esc(archiveGaps.map(accountShort).join(" · "))} 일부 시세 없음: 그래프 빈 구간</p>` : ""}
      ${coverage?.length ? `<p class="hint">기록 시작: ${coverage.map(x=>`${esc(accountShort(x.key))} ${esc(rangeDate(x.from))}`).join(" · ")}</p>` : ""}
      ${sum.to === "지금" ? `<p class="asset-basis">기말: 최근 확보 시세 포함</p>` : sum.to < w.to ? `<p class="hint tone-warn">선택 종료일의 일부 평가액이 없어 ${esc(dayText(sum.to))}까지만 계산했습니다.</p>` : ""}
      `;
    const wasDepth = chart.querySelector("[data-depth-toggle]")?.getAttribute("aria-pressed") === "true";
    const wasBridge = detail?.querySelector(".return-bridge")?.open;
    const depth = hypothetical ? null : valuationDepth(points, w, t, sum);
    const depthId = "valuation-depth-" + el.dataset.trend;
    const valueDay = point => esc(point.t === "지금" ? today : point.t);
    const valueText = point => esc(money(point.v, inU ? "USD" : "KRW"));
    const depthLabel = !depth ? "" : depth.state === "missing" ? "선택 기간 평가 기록이 완전하지 않아 고점 대비 하락률 계산을 보류합니다."
      : depth.state === "noPeak" ? "양수인 평가액 고점이 없어 고점 대비 하락률 계산을 보류합니다."
      : depth.high === depth.end ? `${valueDay(points[depth.end])} 고점·기말 ${valueText(points[depth.end])} · 0.00%`
      : `${valueDay(points[depth.high])} 고점 ${valueText(points[depth.high])} → ${valueDay(points[depth.end])} 기말 ${valueText(points[depth.end])} · ${esc(pct(depth.percent, 2))}`;
    const depthCaption = depth?.state !== "ok" ? "" : "평가액 기준 · 입출금 포함 · 투자수익률 낙폭이 아님" +
      (liveEnd ? " · 기말: 최근 확보 시세" : w.to === t.at(-1) ? " · 기말: 마지막 확인 평가 기록" : "") +
      (w.from === w.to && sum.to !== "지금" ? " · 평가 기록 1건" : "");
    const before = moving && snapshotLine(chart.querySelector("[data-line]"), lineData(chart.querySelector("[data-line]")));
    chart.innerHTML = `<h2 class="asset-section-title">평가액과 투자원금</h2>
      ${line(points, { seriesId: el.dataset.trend, assetReadout: true, depth, comparisonValues, valueLabel: hypothetical ? "가상 평가액" : "평가액", fmt: inU ? usdShort : krwShort, readFmt: value => money(value, inU ? "USD" : "KRW"), marks: shownMarks, label: `${label} ${hypothetical ? "증여하지 않은 가상 " : ""}평가액과 투자원금 추이${inU ? "(달러 기준)" : ""}` })}
      <div class="ln-key depth-key"><span><i class="k-v"></i>${hypothetical ? "가상 평가액" : "평가액"}</span>${comparisonValues ? '<span><i class="k-actual"></i>같은 날짜의 실제 평가액</span>' : ""}<span><i class="k-p"></i>투자원금(기초 + 입출금)</span>${depth ? `<button type="button" class="depth-toggle" data-depth-toggle aria-pressed="${wasDepth}" aria-controls="${depthId}">고점 대비</button>` : ""}</div>
      ${hypothetical && !comparisonValues ? '<p class="hint">같은 기간·통화로 대조할 실제 이력이 부족해 비교선을 표시하지 않습니다.</p>' : ""}
      ${depth ? `<p class="depth-caption hint" id="${depthId}" ${wasDepth ? "" : "hidden"}>${depthLabel}${depthCaption ? `<small>${depthCaption}</small>` : ""}</p>` : ""}
      ${legend}
      ${!hypothetical && nowU && !verifiedLive && w.to === t.at(-1) ? `<p class="hint tone-warn">최근 이력 이후 계좌의 보유 수량·현금이 달라져, 입출금을 수익으로 오인하지 않도록 추이는 마지막 확인된 기록까지만 표시합니다. 현재 평가액은 상단에 별도 표시됩니다.</p>` : ""}
      ${inU && el.dataset.trend === "0" ? `<p class="hint">달러 기준: 날마다 그날 환율로 평가액과 입출금을 달러로 바꿔 잽니다. 원화 현금·국내 종목은 환율이 오르면 달러로는 손실이고, 미국 종목의 환차익은 빠집니다.</p>` : ""}
      `;
    chart.classList.toggle("depth-open", !!depth && wasDepth);
    const toggle = chart.querySelector("[data-depth-toggle]");
    toggle?.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-pressed") !== "true";
      toggle.setAttribute("aria-pressed", String(open));
      chart.classList.toggle("depth-open", open);
      chart.querySelector(".depth-caption").hidden = !open;
    });
    if (before) moveLine(chart.querySelector("[data-line]"), lineData(chart.querySelector("[data-line]")), before, moving);
    if (detail) detail.innerHTML = `<p class="perf-baseline hint">${sum.from < w.from
        ? `기초: 전일 종가(${esc(rangeDate(sum.from))})`
        : `기초: 기록 시작일(${esc(rangeDate(sum.from))})`}</p>
      <dl class="facts perf-facts">
        <div><dt>기초 평가금액 <small>${esc(dayText(sum.from))}</small></dt><dd class="fig">${figure("opening", full(sum.base))}</dd></div>
        <div><dt>기말 평가금액 <small>${esc(dayText(sum.to))}</small></dt><dd class="fig">${figure("closing", full(sum.end))}</dd></div>
        <div><dt>순 입출금</dt><dd class="fig">${won(sum.flows)}</dd></div>
        <div><dt>투자원금</dt><dd class="fig">${figure("principal", full(sum.principal))}</dd></div>
      </dl>
      ${bridgeFigure(sum, {full, signed: won, hypothetical, open:wasBridge})}
      ${sum.breakdownIncomplete && !hypothetical ? `<p class="hint">과거 계좌가 섞이면 손익 나눠 보기는 없습니다.</p>` : ""}
      ${sum.breakdownInvalid && !hypothetical ? `<p class="hint tone-warn">실현손익·배당 기록에 비정상 값이 있어 손익 분해를 보류합니다.</p>` : ""}
      ${sum.realized != null && !hypothetical ? realizedBlock(sum) : ""}`;
  });
  moving = null;
  bindLines(view, readDay);
  paintComparison();
  syncPeriodDock();
  syncMini(view);
  view.dispatchEvent(new window.CustomEvent("sa:assets-drawn")); // 옆에 열린 종목 시트도 같은 날짜로 맞춘다
}

function limitBlock(a, v) {
  if (!a.risk_asset_max_pct) return "";
  if (v.cashPct == null || v.rows.some(r => r.weight == null))
    return `<p class="hint tone-warn">위험자산 비중은 일부 시세·환율이 누락돼 계산 대기 중입니다.</p>`;
  const safe = a.safe_assets || {};
  const safePct = v.rows.filter(r => safe[r.h.symbol]).reduce((s, r) => s + (r.weight || 0), 0);
  const risk = Math.max(0, 100 - safePct - v.cashPct);
  const over = risk > a.risk_asset_max_pct;
  return `<div class="gauge ${over ? "over" : ""}">
    <div class="gauge-h"><span>위험자산 비중</span><b class="fig">${nf(1).format(risk)}%<small> / 한도 ${a.risk_asset_max_pct}%</small></b></div>
    <div class="gauge-bar" aria-hidden="true"><i style="width:${Math.min(100, risk)}%"></i><em style="left:${a.risk_asset_max_pct}%"></em></div>
    <p class="${over ? "tone-warn" : "hint"}">${over ? `한도를 ${nf(1).format(risk - a.risk_asset_max_pct)}%p 넘었습니다.` : `한도까지 ${nf(1).format(a.risk_asset_max_pct - risk)}%p 남았습니다.`}</p>
  </div>`;
}

function goalBlock(a) {
  const h = a.goal && a.holdings.find(x => x.symbol === a.goal.symbol);
  if (!h) return "";
  const p = h.qty / a.goal.qty * 100;
  return `<div class="gauge">
    <div class="gauge-h"><span>목표 ${qtyText(a.goal.qty, h.symbol)}</span><b class="fig">${nf(1).format(p)}%<small> 모음</small></b></div>
    <div class="gauge-bar gauge-accent" aria-hidden="true"><i style="width:${Math.min(100, p)}%"></i></div>
    <p class="hint">${qtyText(Math.max(0, a.goal.qty - h.qty), h.symbol)} 남았습니다.</p>
  </div>`;
}

// Sort only the already-displayed holdings. Keep the configured order as the default,
// rank unavailable values last, and leave cash and the chart's color keys alone.
let holdingOrder = "configured";
const holdingOrders = [["configured", "기본 순서"], ["value", "평가액 높은순"], ["return", "보유 수익률 높은순"]];
const holdMotion = new WeakMap();
const holdMetric = n => Number.isFinite(n) ? n : -Infinity;
const holdingRank = (order, a, b) => order === "configured" ? a.i - b.i : (holdMetric(b[order]) - holdMetric(a[order]) || a.i - b.i);
function reorderHoldings(select) {
  const next = select.value;
  if (!holdingOrders.some(([value]) => value === next)) return;
  const list = select.closest(".split").querySelector(".holds");
  const rows = Array.from(list.querySelectorAll("[data-hold-index]"), node => {
    const d = node.dataset;
    return { node, i: +d.holdIndex, value: d.holdValue === "" ? null : +d.holdValue, return: d.holdReturn === "" ? null : +d.holdReturn };
  });
  holdingOrder = next;
  const ranked = rows.slice().sort((a, b) => holdingRank(next, a, b));
  if (ranked.every((row, i) => row === rows[i])) return;
  const animated = document.visibilityState === "visible" && (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === false) && typeof list.animate === "function";
  const before = animated ? new Map(rows.map(({node}) => [node, node.getBoundingClientRect()])) : null;
  for (const {node} of rows) holdMotion.get(node)?.cancel();
  const tail = rows.at(-1)?.node.nextElementSibling || null; // cash, if present, stays last
  for (const {node} of ranked) list.insertBefore(node, tail);
  if (!before) return;
  for (const {node} of ranked) {
    const a = before.get(node), b = node.getBoundingClientRect(), dy = a.top - b.top;
    if (Math.abs(dy) < 1 || !b.height || Math.max(a.bottom, b.bottom) < 0 || Math.min(a.top, b.top) > innerHeight) continue;
    const motion = node.animate([ // 지나가는 줄끼리 글자가 겹쳐 비치지 않게 바탕을 깔고, 올라가는 줄을 위에 둔다
      {transform: `translateY(${dy}px)`, backgroundColor: "var(--bg)", zIndex: dy > 0 ? 1 : 0},
      {transform: "none", backgroundColor: "var(--bg)", zIndex: dy > 0 ? 1 : 0}], {
      duration: 320, easing: "cubic-bezier(.22,.78,.23,1)",
    });
    holdMotion.set(node, motion);
  }
}
const priceDate = (v, q, commonDay) => v.on && q ? `<small class="price-date">${q.barDate ? "실제 종가 " + esc(q.barDate) + (q.barDate !== v.on ? " · 이전 거래일" : "") : "실제 종가일 미확인" + (q.slotDate ? " · 평가 기록 " + esc(q.slotDate) : "")}</small>` : q?.barDate ? `<small class="price-date${q.invalid ? " is-late" : q.barDate === commonDay ? " is-common" : ""}">${q.invalid ? "지연 종가" : q.source === "KIS" ? "KIS 종가" : "종가"} ${esc(dayText(q.barDate))}</small>` : q?.at ? `<small class="price-date">확인 ${esc(dateLabel(q.at))}</small>` : "";
function holdBlock(v) {
  const { a } = v, m = state.model;
  const safe = a.safe_assets || {};
  // 종목 색은 설정 파일 순서를 따른다(비중이 바뀌어도 같은 종목은 같은 색). 현금은 회색.
  const slices = v.rows.map((r, i) => ({ key: r.h.symbol, label: m.names[r.h.symbol] || r.h.symbol, value: r.value || 0, color: SERIES[i % SERIES.length] }));
  if (Number.isFinite(v.cash) && v.cash !== 0) slices.push({ key: "cash", label: "현금", value: v.cash, color: CASH });
  const negativeComposition = Number.isFinite(v.cash) && v.cash < 0 || v.rows.some(r=>Number.isFinite(r.value) && r.value<0);
  const showDonut = !v.compositionUnavailable && !negativeComposition && v.total > 0 && slices.length && v.cash != null && v.rows.every(r => r.value != null);
  // The separate swatch is only an action for a positive, drawable slice.
  const swatch = i => {
    const slice = slices[i], mark = `<i class="sw" style="--tile:${slice.color};background:${slice.color}" data-initial="${esc([...slice.label][0] || "")}" aria-hidden="true"></i>`;
    return showDonut && slice.value > 0 ? `<button type="button" class="allocation-swatch" tabindex="-1" data-arc-pick="${i}" aria-pressed="false" aria-label="${esc(slice.label)} 도넛에서 강조">${mark}</button>` : mark;
  };
  const top = Math.max(...slices.map(s => s.value));
  const weightBar = i => showDonut && slices[i].value > 0 ? `<i class="hold-weight" data-weight-bar="${i}" aria-hidden="true" style="--w:${(slices[i].value / top * 100).toFixed(2)}%;--share:${(slices[i].value / top).toFixed(4)};background:${slices[i].color}"></i>` : "";
  const cashAt = slices.length - 1;
  // 가장 흔한 종가일은 목록 아래에서 한 번만 보이고, 다른 날짜의 종목만 줄에 표시한다(낭독은 모든 줄에 남는다).
  const days = v.on ? [] : v.rows.map(r => r.q?.barDate).filter(Boolean);
  const commonDay = days.length > 1 ? days.reduce((a, b) => days.filter(d => d === b).length > days.filter(d => d === a).length ? b : a) : null;
  const ranked = v.rows.map((r, i) => ({r, i, value: r.value, return: r.q?.price != null ? r.pl : null}))
    .sort((a, b) => holdingRank(holdingOrder, a, b));
  const rows = ranked.map(({r: { h, q, value, pl, weight }, i, return: ret}) => {
    const unit = h.market === "CRYPTO" ? h.symbol : "주";
    // 늦은 시세 때문에 지난 평가 기록으로 대신 보일 때도, 어느 종목이 언제 종가에 멈췄는지는 그 줄에서 알린다
    const latest = v.fallbackWorthDate ? m.quotes[h.symbol] : null;
    const lateDay = latest?.invalid && latest.barDate ? `<small class="price-date is-late">지연 종가 ${esc(dayText(latest.barDate))}</small>` : "";
    const priceDay = lateDay && q?.barDate === latest.barDate ? lateDay : lateDay + priceDate(v, q, commonDay);
    return `<li class="hold" data-hold-index="${i}" data-hold-value="${Number.isFinite(value) ? value : ""}" data-hold-return="${Number.isFinite(ret) ? ret : ""}"${window.saFamily ? "" : ` data-peek="${esc(h.symbol)}"`}>
      <div class="hold-top"><b>${swatch(i)}${window.saFamily ? esc(m.names[h.symbol] || h.symbol) : `<button type="button" class="hold-open" aria-haspopup="dialog">${esc(m.names[h.symbol] || h.symbol)}</button>`}${safe[h.symbol] ? `<span class="tag">안전자산</span>` : ""}${h.leverage > 1 ? `<span class="tag">${h.leverage}배</span>` : ""}</b><span class="fig">${amt(value,v.fx)}<small>${!v.compositionUnavailable && weight != null ? nf(1).format(weight) + "%" : ""}</small></span></div>
      <div class="hold-sub"><span>${qtyText(h.qty, unit)}${h.avg_price ? `, 평단 ${money(h.avg_price, h.currency)}` : ""}</span><span>${q?.price != null ? `<span class="fig">${money(q.price, h.currency)}</span>${pl != null ? ` <b class="fig tone-${tone(pl)}">${figure("holding-return", pct(pl))}</b>` : ""}${priceDay}` : "시세 없음"}</span></div>${weightBar(i)}
    </li>`;
  }).join("");
  const cashText = [a.cash_krw ? money(a.cash_krw, "KRW") : null, a.cash_usd ? money(a.cash_usd, "USD") : null].filter(Boolean).join(", ");
  const cashRow = v.cashMissingFx
    ? `<li class="hold"><div class="hold-top"><b><i class="sw" style="--tile:${CASH};background:${CASH}" data-initial="현" aria-hidden="true"></i>현금</b><span class="tone-warn">환율 확인 필요</span></div><div class="hold-sub"><span>${cashText}</span><span>원화 환산·비중 계산 대기</span></div></li>`
    : Number.isFinite(v.cash) && v.cash !== 0 ? `<li class="hold"><div class="hold-top"><b>${swatch(slices.length-1)}현금</b><span class="fig">${amt(v.cash,v.fx)}<small>${!v.compositionUnavailable && v.cashPct != null ? nf(1).format(v.cashPct) + "%" : ""}</small></span></div><div class="hold-sub"><span>${cashText}</span></div>${weightBar(cashAt)}</li>` : "";
  const basis = v.unknownBasis ? "시세와 평가 이력을 확인하지 못해 금액·보유 구성을 표시하지 않았습니다." : v.mixedBasis ? "계좌별 평가 기준일이 달라 전체 금액·보유 구성을 합산하지 않았습니다. 개별 계좌를 선택해 확인해 주세요." : v.compositionUnavailable ? "평가액과 같은 기준의 보유 구성·비중을 확인할 수 없습니다." : v.historyMissing ? "선택 날짜의 보유 기록이 없어 현재 보유 내역을 대신 표시하지 않습니다."
    : v.on
    ? `${dayText(v.on)} 기준 보유입니다(끝 손잡이 날짜). 실제 종가일은 평가일과 다를 수 있습니다(미국·코인 거래일 및 휴장일 포함). ${v.lifecycleSource ? `보유 출처: ${v.lifecycleSource === "trade_history" ? "증권사 거래내역" : "계좌 설정 기록"}. ` : ""}${v.fx ? v.fxDate ? `실제 환율 관측일 ${esc(v.fxDate)}.` : "실제 환율 관측일 미확인." : ""}`
    : v.live
    ? `${commonDay ? `종가 ${esc(dayText(commonDay))} 기준이며 다른 날짜는 종목 옆에 표시합니다. ` : ""}최근 확보한 시세로 계산했습니다. 실시간 가격과 다를 수 있습니다.`
    : v.fallbackWorthDate ? `시세가 없거나 종가 검증에 실패해 ${esc(dayText(v.fallbackWorthDate))} 자산 이력의 평가총액을 대신 표시합니다. 일부 보유 비중은 확인할 수 없습니다.`
    : v.snap ? `시세가 없는 종목이 있어 ${dateLabel(v.snap.at)} 분석 시점 값입니다. 시세 탭을 한 번 열면 새로 수집합니다.` : "시세가 일부 없어 현재 평가총액을 계산하지 못했습니다. 시세판에서 수집을 확인해 주세요.";
  const expo = v.on || v.compositionUnavailable ? null : v.snap?.brief.portfolio?.effective_exposure_pct;
  return `<div class="split">
      ${showDonut ? donut(slices, { size: 180, center: `${v.rows.length}종목`, sub: v.cash > 0 ? "현금 포함" : "" }) : ""}
      ${v.rows.length > 1 ? `<label class="hold-sort"><span>보유 종목 정렬</span><select data-hold-sort aria-label="보유 종목 정렬">${holdingOrders.map(([value, label]) => `<option value="${value}" ${value === holdingOrder ? "selected" : ""}>${label}</option>`).join("")}</select></label>` : ""}
      ${showDonut && v.rows.length > 1 ? weightStrip(slices) : ""}
      <ul class="holds">${rows || (Number.isFinite(v.cash) && v.cash !== 0 || v.cashMissingFx ? "" : `<li class="hint">${v.mixedBasis || v.compositionUnavailable || v.historyMissing ? "동일 기준의 보유 구성 미확인" : "그날은 이 계좌에 들고 있던 것이 없습니다."}</li>`)}${cashRow}</ul>
    </div>
    ${negativeComposition ? `<p class="hint tone-warn">음수 잔고 또는 보유액이 있어 도넛 비중을 표시하지 않습니다. 목록의 비중은 순자산 기준이며 100%를 넘을 수 있습니다.</p>` : ""}
    <p class="hint">${basis}${v.compositionApproximate ? " 종목별 평가액·비중은 원천 반올림 가격·환율로 재구성한 근삿값입니다." : ""}${expo ? ` 레버리지 반영 실효 노출 ${nf(1).format(expo)}%.` : ""}</p>`;
}

// 계좌 칸: 이름·평가액, 성과 추이, 목표, 보유종목 구성. 구성(data-hold)과 평가액(data-total)은 끝날을 옮기면 그 자리에서 바뀐다
// (live: 성과 추이 끝에 붙일 지금 평가액은 끝날과 상관없이 지금 값)
function assetHeader(v, keys) {
  const title = keys.length===1 ? (v.a.label || accountShort(keys[0])) : "선택 계좌 합계";
  const scope=keys.map(accountShort).join(" · ");
  const days=[...new Set(v.rows.map(r=>r.q?.barDate).filter(Boolean))].sort();
  const dated=v.rows.length && v.rows.every(r=>r.q?.barDate) && days.length;
  const liveBasis=dated ? "종가 "+(days.length===1 ? days[0] : days[0]+"~"+days.at(-1)) : "최근 확보 시세 · 개별 가격일 확인";
  const basis=v.unknownBasis ? "평가 기준 미확인" : v.mixedBasis ? "계좌별 평가 기준 불일치 · 합산 보류" : v.fallbackWorthDate ? v.fallbackWorthDate+" 이력 대체" : v.on ? v.on+" 평가" : v.live ? liveBasis : "평가 기준 미확인";
  const expanded = view.querySelector("[data-dock-more]")?.getAttribute("aria-expanded") === "true";
  const selector = !window.saFamily && state.model.worth?.t?.length
    ? `<button type="button" data-open-accounts aria-expanded="${expanded}" aria-controls="period-dock-settings">${esc(title)}${icon("next")}<span class="sr">계좌 선택</span></button>`
    : esc(title);
  return `<div class="asset-scope-line"><h2 class="asset-scope">${selector}</h2>${keys.length>1 ? `<p class="account-selection" aria-label="현재 선택한 계좌">${esc(scope)}</p>` : ""}</div>
    <p class="asset-basis"><span data-actual-basis>${esc(basis)} · 실제 평가액${usd() && !v.fx ? " · 환율 미확인" : ""}</span><span data-virtual-basis hidden></span></p>
    <b class="fig total"><span data-total><span data-actual-total>${amt(v.total,v.fx)}</span><span data-virtual-total hidden></span></span></b>
    ${sinceSeen(v, keys)}<p class="asset-basis" data-scenario-actual hidden></p>`;
}
const seenScope = keys => [...keys].sort().join("+");
const comparableNow = v => v.live && !v.on && !v.mixedBasis && !v.fallbackWorthDate && Number.isFinite(v.total);
// 마지막으로 본 평가액과의 차이. 원화 표시에서만, 만원 단위로 달라졌을 때만 보인다.
function sinceSeen(v, keys) {
  if (comparableNow(v)) noteSeen(seenScope(keys), v.total);
  const seen = lastSeen(seenScope(keys));
  if (!seen || usd() || !comparableNow(v)) return "";
  const diff = v.total - seen.v;
  if (krwShort(v.total) === krwShort(seen.v) && Math.abs(diff) < 1e4 || !Math.round(diff)) return "";
  const at = new Date(seen.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  return `<p class="asset-since" data-since>마지막으로 본 뒤 <b class="fig tone-${tone(diff)}">${diff > 0 ? "+" : "−"}${krwShort(Math.abs(diff))}</b> <small>${esc(at)} 대비 · 입출금 포함</small></p>`;
}
// The hero and trend share the same already converted period result. Never
// mix today's live FX/holdings into a historical or counterfactual endpoint.
function paintScenarioHeader(header, hypothetical, sum, real) {
  if (!header) return;
  const actualBasis = header.querySelector("[data-actual-basis]");
  const actualTotal = header.querySelector("[data-actual-total]");
  const virtualBasis = header.querySelector("[data-virtual-basis]");
  const virtualTotal = header.querySelector("[data-virtual-total]");
  const comparison = header.querySelector("[data-scenario-actual]");
  actualBasis.hidden = actualTotal.hidden = hypothetical;
  virtualBasis.hidden = virtualTotal.hidden = !hypothetical;
  const valid = hypothetical && Number.isFinite(sum?.end);
  virtualBasis.textContent = !hypothetical ? "" : valid ? sum.to + " 평가 · 가상 평가액" : "가상 평가액 · 계산 보류";
  virtualTotal.textContent = !hypothetical ? "" : valid ? (usd() ? usdShort(sum.end) : krwShort(sum.end)) : "–";
  if (valid) virtualTotal.dataset.scenarioEnd = String(sum.end);
  else delete virtualTotal.dataset.scenarioEnd;
  const comparable = valid && Number.isFinite(real?.end) && real.to === sum.to;
  const since = header.querySelector("[data-since]");
  if (since) since.hidden = hypothetical;
  comparison.hidden = !comparable;
  comparison.textContent = comparable ? "같은 날 실제 평가액 " + money(real.end, usd() ? "USD" : "KRW") : "";
}
function accountExtras(v, live) {
  const a=v.a;
  return `${goalBlock(a)}${limitBlock(a,live)}
    ${a.purpose ? `<details class="purpose"><summary>${esc(a.purpose.split(/(?<=다\.)\s/)[0])}</summary><p>${esc(a.purpose)}</p></details>` : ""}`;
}
function accountPanel(v, keys, live, now, controls) {
  return `<section class="panel account asset-workspace" data-key="${esc(v.key)}">
    <header class="panel-h asset-header">${assetHeader(v,keys)}</header>
    ${trend(keys,now,v.a.label || v.key,controls)}
    <div class="asset-holdings"><h2 class="asset-section-title">실제 보유 구성</h2><div data-account-extras>${accountExtras(v,live)}</div><div data-hold>${holdBlock(v)}</div></div>
    <section class="asset-detail"><h2 class="asset-section-title">성과 상세</h2><div data-trend-detail></div></section>
  </section>`;
}
function refreshPanel(panel, v, keys) {
  if (!panel || !v) return;
  stopWatchingAmounts();
  panel.dataset.key=v.key;
  panel.querySelector(".asset-header").innerHTML=assetHeader(v,keys);
  panel.querySelector("[data-hold]").innerHTML=holdBlock(v);
}
// All configured accounts, actual history only, identical requested and actual endpoints.
// Use the existing return calculation unchanged; never rank non-comparable windows.
function paintComparison(opening = false) {
  const disclosure=view.querySelector("[data-asset-compare]");
  if (!disclosure?.open && opening !== true) return;
  const m=state.model, w=m.worth, body=disclosure.querySelector("[data-compare-body]");
  if (!w?.t?.length) {body.textContent="비교할 평가 이력이 없습니다.";return;}
  const period=presetWindow(w.t), basis=usd()?inUsd(w):w;
  // 전체 기간은 계좌마다 기록 시작일이 달라 같은 기초일이 없다: 각 계좌의 기록 시작부터 재고 시작일을 함께 보여 준다(순위 없음).
  const own=win.preset==="all";
  const start=w.t[Math.max(0,w.t.indexOf(period.from)-1)];
  const rows=compareKeys().map(k=>{
    const result=worthSeries(basis,k,period);
    const s=result.sum;
    const ok=s && s.to===period.to && (own ? !result.archiveGaps?.length : s.from===start && !result.coverage?.length);
    const rate=!ok ? "–" : s.rate!=null ? pct(s.rate,2) : s.principal<=0 ? "전액 출금" : "–";
    return `<tr><th scope="row">${esc(accountShort(k))}</th>${own?`<td>${ok?esc(rangeDate(s.from)):"–"}</td>`:""}<td class="fig">${ok ? esc(won(s.pnl)) : "–"}</td><td class="fig ${ok && s.rate!=null ? "tone-"+tone(s.pnl) : ""}">${rate}</td></tr>`;
  }).join("");
  body.innerHTML=`<p class="hint">실제 이력 · ${own?"계좌별 기록 시작":esc(start)+" 기초"} → ${esc(period.to)} 기말 · ${usd()?"USD":"KRW"}</p>
    <table class="asset-compare-table"><thead><tr><th scope="col">계좌</th>${own?'<th scope="col">시작</th>':""}<th scope="col">투자손익</th><th scope="col">수익률</th></tr></thead><tbody>${rows}</tbody></table>
`;
}

// 한 화면에서 계좌를 조합해 합계·성과·보유 내역을 확인한다.
export const renderAccounts = () => renderGroup();

// 자산 화면에서 고른 계좌·기간을 다른 화면(기록)이 그대로 쓰도록 내보낸다(F안: 한 번 고른 범위를 화면 사이에서 공유).
// 자산 화면을 아직 열지 않았다면 기본 선택(주 계좌·바이오, 주 계좌 기록 시작일부터 최신 기록일)을 같은 규칙으로 계산한다. 새 상태 저장소를 만들지 않는다.
export function assetScope() {
  const t = state.model?.worth?.t;
  if (!state.model?.accounts) return null;
  const keys = selectedKeys();
  const w = t?.length ? presetWindow(t) : null;
  const preset = PERIODS.find(([k]) => k === win.preset)?.[1];
  return { keys, from: w?.from || null, to: w?.to || null, label: `${keys.map(accountShort).join("·")} · ${preset || (w ? `${w.from}~${w.to}` : "전체 기간")}` };
}
state.assetScope = assetScope; // 기록 화면이 자산 모듈을 직접 불러오지 않고 쓰도록 공용 상태에 연결

const colorOf = k => SERIES[[...accountKeys(state.model.accounts),...HISTORICAL_BROKERS].indexOf(k) % SERIES.length]; // 같은 계좌는 어느 탭에서나 같은 색

// 성과·평가액 추이·보유종목 구성에 포함할 계좌만 고른다. 기본은 주 계좌와 바이오.
const compared = new Set();
let comparedReady = false;
let comparedFamily = null;
// One in-memory selection. Only a deliberate market navigation writes a one-shot
// same-tab handoff; new entries and browser reloads start with actual/default values.
const HANDOFF = "sa:asset-handoff:v1";
function storeMarketHandoff() {
  if (window.saFamily || !comparedReady) return;
  try { sessionStorage.setItem(HANDOFF, JSON.stringify({keys:[...compared],win:{...win},unit,giftMode,historical:historicalIncluded})); } catch {}
}
document.addEventListener("click", e => {
  if (!e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.target.closest?.('a[data-tab="sise"]:not([href^="#"])')) storeMarketHandoff();
});
function restoreMarketHandoff(options) {
  if (comparedReady || window.saFamily) return;
  try {
    const raw = sessionStorage.getItem(HANDOFF);
    sessionStorage.removeItem(HANDOFF);
    if (!raw || performance.getEntriesByType("navigation")[0]?.type === "reload") return;
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved.keys) || !saved.keys.some(k=>options.includes(k))) return;
    compared.clear();
    for (const k of saved.keys) if (options.includes(k)) compared.add(k);
    comparedReady = true;
    comparedFamily = false;
    const p = saved.win?.preset;
    if (p === "main-start" || PERIODS.some(([k])=>k===p)) Object.assign(win,{preset:p,from:null,to:null});
    else if (p === null && /^\d{4}-\d{2}-\d{2}$/.test(saved.win.from || "") && /^\d{4}-\d{2}-\d{2}$/.test(saved.win.to || ""))
      Object.assign(win,{preset:null,from:saved.win.from,to:saved.win.to});
    unit = wantedUnit = saved.unit === "USD" ? "USD" : "KRW";
    giftMode = saved.giftMode === "without" ? "without" : "actual";
    historicalIncluded = saved.historical === true;
  } catch {}
}
export function resetAssetScenario() {
  giftMode = "actual";
  historicalIncluded = false;
  try { sessionStorage.removeItem(HANDOFF); } catch {}
}
function activeKeys() {
  const keys = accountKeys(state.model.accounts);
  return window.saFamily ? keys.filter(k => k === "main" || k === "crypto") : keys;
}
function compareKeys() {
  return [...activeKeys(), ...archiveKeys()];
}
function selectedKeys() {
  const keys = activeKeys();
  if (!comparedReady || comparedFamily !== !!window.saFamily) {
    comparedReady = true;
    comparedFamily = !!window.saFamily;
    compared.clear();
    for (const k of (window.saFamily ? ["main", "crypto"] : ["main", "bio"])) if (keys.includes(k)) compared.add(k);
  }
  for (const k of [...compared]) if (!keys.includes(k)) compared.delete(k);
  if (!compared.size && keys.length) compared.add(keys[0]);
  return [...keys.filter(k => compared.has(k)), ...archiveKeys()];
}

// 추이를 무엇으로 계산했는지: 거래내역이 있는 계좌는 그 기간, 나머지는 계좌 설정 변경 기록부터
const topic = w => w + ((w.charCodeAt(w.length - 1) - 0xac00) % 28 ? "은" : "는"); // 받침에 따라 은·는

function worthNote(keys) {
  const w = state.model.worth;
  if (!w?.t?.length) return "";
  const md = d => d.slice(2).replaceAll("-", ".");
  const traded = keys.filter(k => w.trades?.[k]);
  const first = k => w.t[(w.v?.[k] || []).findIndex(Number.isFinite)];
  const rest = keys.filter(k => !traded.includes(k) && first(k));
  const lifeNote = keys.map(k=>{const l=accountLifecycle(w,k); if(!l || l.invalid || l.first<0)return null;return `${esc(accountShort(k))}: ${esc(w.t[l.first])}~${esc(w.t[l.last])}`;}).filter(Boolean);
  const est = keys.filter(k => w.estimated?.[k]).map(k => `${esc(accountShort(k))} ${esc(w.estimated[k])}`);
  return `<p class="hint foot">증권사 거래내역과 종가로 날마다 다시 계산합니다. 수익률 = 투자손익 ÷ (기초 + 순입출금).${est.length ? ` 추정: ${est.join(" · ")}.` : ""}</p>`;
}

// 가족 보기는 주 계좌와 코인만 한 화면에(바이오·퇴직연금은 보이지 않게)
function renderGroup() {
  const before = snapshotAmounts(view);
  const fam = !!window.saFamily;
  const options = activeKeys();
  restoreMarketHandoff(options);
  if (fam || !giftEvents(state.model.worth, options).length) giftMode = "actual";
  let keys = selectedKeys();
  if (!keys.length) { view.innerHTML = `<p class="none">계좌가 설정 파일(config/accounts.json)에 없습니다.</p>`; return; }
  const color = Object.fromEntries(options.map(k => [k, colorOf(k)]));
  let live = keys.map(accountView); // 지금 시세(성과 추이 끝의 '지금' 점)
  let nowAll = Object.fromEntries(live.filter(v => v.live).map(v => [v.key, v.total]));
  // 끝날의 구성: 끝 손잡이가 마지막 날이면 지금, 아니면 그날
  const views = () => viewsAt(keys);
  const selectedView = (vs = views()) => keys.length === 1 ? vs[0] : mergedView(vs);
  // Build controls once: account switching must not replace focused controls or the slider.
  const range=rangeBox({units:true});
  const controls=`
    <div class="account-filter" role="group" aria-label="합계와 추이에 포함할 계좌">
      <span class="account-filter-title">포함할 계좌</span>
      <div class="account-filter-row"><div class="compare-picks">${options.map(k=>`<button type="button" class="compare-pick" data-compare-key="${k}" aria-pressed="${compared.has(k)}"><i style="background:${color[k]}"></i>${esc(accountShort(k))}</button>`).join("")}</div>${rangeUnitSeg}</div>
    </div>${range}`;
  trends=[];
  const liveView=()=>keys.length===1?live[0]:mergedView(alignedViews(keys));
  const shownNow = selectedView();
  const seen = !usd() && comparableNow(shownNow) ? lastSeen(seenScope(keys)) : null;
  if (seen && !before.has("value")) before.set("value", krwShort(seen.v)); // 다시 열면 지난번 본 값에서 바뀐 자리만 굴린다
  view.innerHTML=`${miniBar()}<div class="accounts">${accountPanel(shownNow,keys,liveView(),nowAll,controls)}</div>${worthNote(keys)}`;
  const late = fam || asOfIdx() != null ? [] : keys.flatMap(k => state.model.accounts[k]?.holdings || []).map(h => h.symbol).filter(s => state.model.quotes[s]?.invalid && state.model.quotes[s].barDate);
  if (late.length) noteLate(late);
  else if (!shownNow.on) markChanged(view, before, state.model.boardAt);
  bindAllocation(view.querySelector("[data-hold]"));
  bindWeights(view.querySelector("[data-hold]"));
  view.querySelector("[data-hold]").addEventListener("change", e => {
    if (e.target.matches("[data-hold-sort]")) reorderHoldings(e.target);
  });
  const comparison=view.querySelector("[data-asset-compare]");
  // 열기 전에 채워야 펼치는 높이를 처음부터 끝까지 한 번에 잇는다
  comparison.querySelector("summary").addEventListener("click",()=>{ if (!comparison.open) paintComparison(true); });
  comparison.addEventListener("toggle",paintComparison);
  // 포함 계좌를 바꿀 때는 성과 칸만 갱신한다. 기간 조작 상태와 스크롤을 유지한다.
  const redrawSelection = button => {
    const previous = snapshotAmounts(view), slices = donutShares(view.querySelector("[data-hold]"));
    moving = "values";
    keys = selectedKeys();
    live = keys.map(accountView);
    nowAll = Object.fromEntries(live.filter(v => v.live).map(v => [v.key, v.total]));
    view.querySelectorAll("[data-compare-key]").forEach(x => x.setAttribute("aria-pressed", String(compared.has(x.dataset.compareKey))));
    view.querySelectorAll("[data-history-mode]").forEach(x => { if (!x.disabled) x.setAttribute("aria-pressed",String((x.dataset.historyMode === "include") === historicalIncluded)); });
    const redraw = () => {
      const panel = view.querySelector(".accounts > .panel.account");
      trends[0]={key:keys,now:nowAll,label:selectedView().a.label || "선택 계좌"};
      refreshPanel(panel,selectedView(),keys);
      panel.querySelector("[data-account-extras]").innerHTML=accountExtras(selectedView(),liveView());
      const foot = view.querySelector(".foot");
      if (foot) foot.outerHTML = worthNote(keys);
      if (state.model.worth?.t?.length) paintTrends(state.model, state.model.worth.t);
    };
    // 도크 안에 있는 계좌 선택이 진행 중이면, 바뀐 요약·보유 높이에 맞춰
    // 페이지 스크롤을 보정하지 않는다.
    if (button.closest(".period-dock")) redraw(); else keepPlace(redraw);
    turnDonut(view.querySelector("[data-hold]"), slices);
    rollAmounts(view, previous);
  };
  view.querySelectorAll("[data-compare-key]").forEach(button => button.addEventListener("click", () => {
    const k = button.dataset.compareKey;
    if (compared.has(k)) { if (compared.size === 1) return; compared.delete(k); }
    else compared.add(k);
    redrawSelection(button);
  }));
  view.querySelectorAll("[data-history-mode]").forEach(button => button.addEventListener("click", () => {
    if (historicalAccountKeys(state.model.worth).length !== HISTORICAL_BROKERS.length) return;
    historicalIncluded = button.dataset.historyMode === "include";
    redrawSelection(button);
  }));
  view.querySelectorAll("[data-gift-mode]").forEach(button => button.addEventListener("click", () => {
    const next = button.dataset.giftMode;
    if (giftMode === next) return;
    const panel = view.querySelector(".asset-workspace");
    const wasVirtual = panel.classList.contains("is-virtual");
    giftMode = button.dataset.giftMode;
    view.querySelectorAll("[data-gift-mode]").forEach(x => x.setAttribute("aria-pressed", String(x === button)));
    drawTrends();
    animateGiftBasis(panel, wasVirtual);
  }));
  // 끝 손잡이를 옮기면 선택 계좌의 평가액·종목도 그날 것으로 변경한다.
  holds = () => {
    refreshPanel(view.querySelector(".accounts > .panel.account"), selectedView(),keys);
  };
  holdsAt = asOfIdx();
  // 도크를 먼저 만들어 조작 DOM을 옮긴 뒤, 그 단일 DOM에 이벤트를 묶는다.
  periodDock();
  bindRange();
  drawTrends();
  rollAmounts(view, before);
}

// 도크 실제 높이에 맞춰 하단 여백을 잡는다. 고정 210px은 설정 패널이
// 열리면 모자라고 닫히면 남는다. 넓은 화면은 도크가 오른쪽 위에 있어
// 하단 여백이 필요 없다(CSS가 1024px 이상에서 여백을 끈다).
let dockHeightObserver = null;
function syncDockHeight() {
  const dock = view.querySelector(".period-dock");
  const root = document.documentElement;
  if (!dock) { clearPeriodDock(); return; }
  if (dock.classList.contains("is-tucked")) return; // 접힌 동안에도 본문 여백은 그대로 둬 스크롤이 튀지 않게 한다
  root.style.setProperty("--period-dock-h", `${Math.ceil(dock.getBoundingClientRect().height)}px`);
}
export function clearPeriodDock() {
  stopWatchingAmounts();
  dockHeightObserver?.disconnect(); dockHeightObserver = null;
  const root = document.documentElement;
  root.classList.remove("has-period-dock");
  root.style.removeProperty("--period-dock-h");
}
// 보관해 둔 자산 화면을 다시 붙였을 때 도크 여백만 되살린다(조작 상태는 노드에 그대로 있다)
export function resumePeriodDock() {
  const dock = view.querySelector(".period-dock");
  if (!dock) return;
  applyPeriodPreset = applyAssetPreset;
  if (!dock.querySelector("[data-dock-settings]").hidden) dock.querySelector("[data-dock-more]").click(); // 설정은 닫힌 채로 돌아온다
  dock.classList.remove("is-tucked");
  watchDock(dock);
}
function watchDock(dock) {
  document.documentElement.classList.add("has-period-dock");
  syncDockHeight();
  dockHeightObserver?.disconnect();
  if (typeof ResizeObserver === "function") {
    dockHeightObserver = new ResizeObserver(() => syncDockHeight());
    dockHeightObserver.observe(dock);
  }
}
// 차트가 화면 밖으로 나가면 슬라이더는 물러나고 프리셋 줄만 남는다. 조금이라도 되올리면 바로 돌아온다.
// 접는 것은 슬라이더뿐이라 어느 위치에서든 기간 프리셋은 한 번에 누를 수 있다.
let seenY = 0;
addEventListener("scroll", () => {
  const dock = view.querySelector(".period-dock");
  const y = scrollY, d = y - seenY;
  if (!dock || innerWidth >= 1024) { seenY = y; return; }
  const chart = view.querySelector("[data-trend-chart], [data-etf-result]");
  const away = chart && chart.getBoundingClientRect().bottom < 72;
  const busy = dock.contains(document.activeElement) && document.activeElement.matches("input") || !dock.querySelector("[data-dock-settings]").hidden;
  if (!away || busy || d < -6) dock.classList.remove("is-tucked");
  else if (d > 6) dock.classList.add("is-tucked");
  if (Math.abs(d) > 6) seenY = y;
}, { passive: true });

// 하단 기간 컨트롤(F안): 기간 조작을 한 곳으로 모은다. 스크롤 위치와
// 관계없이 하단에서 기간을 바로 조작한다. 새 상태를 만들지 않고 본문의
// [data-period]·기간 조작부를 그대로 옮겨 쓴다(복제 금지).
// 구조: 설정(계좌·손잡이 선택·날짜 직접 입력·미세 조정·상세 설정, ⚙로 열고 닫음)
// / 슬라이더(기본 펼침) / 프리셋 + ⚙.
// 기본 도크에는 별도 날짜 줄이나 시작일·종료일 버튼을 두지 않는다. 상단 조작 패널은 존재하지 않는다.
function periodDock({ accounts = true } = {}) {
  if (!view.querySelector(".range-top")) return;
  view.querySelector(".period-dock")?.remove();
  const src = [...view.querySelectorAll(".range-top [data-period]")];
  const dock = document.createElement("nav");
  dock.className = "period-dock";
  dock.setAttribute("aria-label", "기간");
  dock.innerHTML = `
    <div class="period-dock-settings" id="period-dock-settings" data-dock-settings role="group" aria-label="${accounts ? "계좌 선택 · 날짜 직접 입력 · 상세 설정" : "날짜 직접 입력"}" hidden></div>
    <div class="period-dock-slider" data-dock-slider></div>
    <div class="period-dock-row">
      <div class="period-dock-presets${accounts ? " asset-period-presets" : ""}" role="group" aria-label="기간 빠르게 고르기">${src.map(b => `<button type="button" data-dock-period="${b.dataset.period}" aria-pressed="${b.getAttribute("aria-pressed")}" ${b.disabled ? "disabled" : ""}>${esc(b.textContent)}</button>`).join("")}</div>
      <button type="button" class="period-dock-more" data-dock-more aria-expanded="false" aria-controls="period-dock-settings" aria-label="${accounts ? "계좌 선택 · 날짜 직접 입력 · 상세 설정" : "날짜 직접 입력"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></button>
    </div>`;
  // 단일 DOM을 옮긴다. 포커스가 옮기는 노드 안에 있으면 함께 따라간다.
  const movePreservingFocus = (node, target) => {
    const active = node.contains(document.activeElement) ? document.activeElement : null;
    target.append(node);
    if (active?.isConnected && document.activeElement !== active) active.focus({ preventScroll: true });
  };
  const settings = dock.querySelector("[data-dock-settings]");
  const filter = accounts ? view.querySelector(".account-filter") : null;
  if (filter) movePreservingFocus(filter, settings);
  const fine = view.querySelector(".range-fine");
  if (fine) movePreservingFocus(fine, settings);
  const gift = view.querySelector(".gift-settings");
  if (gift) movePreservingFocus(gift, settings);
  const portable = view.querySelector(".range-portable");
  if (portable) movePreservingFocus(portable, dock.querySelector("[data-dock-slider]"));
  // 숨긴 프리셋 원본도 도크 안에 둔다. 원본 버튼과 도크 버튼은
  // applyPeriodPreset() 하나로 상태를 바꾸고, syncPeriodDock()도 이 원본을 읽는다.
  const top = view.querySelector(".range-top");
  if (top) dock.append(top);
  // 비게 된 상단 껍데기는 남기지 않는다. CSS로 숨기는 임시 조치가 아니다.
  view.querySelectorAll(".range").forEach(sec => { if (!sec.querySelector("*")) sec.remove(); });
  view.querySelectorAll(".asset-controls").forEach(box => { if (!box.querySelector("*")) box.remove(); });
  view.append(dock);
  watchDock(dock);
  dock.addEventListener("focusin", () => dock.classList.remove("is-tucked"));
  dock.querySelectorAll("[data-dock-period]").forEach(b => b.addEventListener("click", () => {
    if (applyPeriodPreset) applyPeriodPreset(b.dataset.dockPeriod);
    else view.querySelector(`.range-top [data-period="${b.dataset.dockPeriod}"]`)?.click();
  }));
  const more = dock.querySelector("[data-dock-more]");
  // 설정 안의 details(날짜 범위·증여)를 열거나 닫으면 도크 높이가 바뀌므로
  // ResizeObserver의 다음 프레임만 기다리지 않고 바로 여백을 맞춘다.
  // toggle 이벤트는 열림 상태가 바뀐 뒤 작업으로 실행되며,
  // syncDockHeight의 getBoundingClientRect가 현재 높이를 강제 계산한다.
  dock.querySelectorAll("details").forEach((d) => d.addEventListener("toggle", syncDockHeight));
  // 합산 범위에서도 같은 도크를 연다. 계좌 변경 후 머리글은 새 노드로 교체된다.
  const scopeButton = () => view.querySelector("[data-open-accounts]");
  let fromScope = false;
  const toggleSettings = open => {
    slide(settings, open);
    more.setAttribute("aria-expanded", String(open));
    scopeButton()?.setAttribute("aria-expanded", String(open));
    syncDockHeight(); // 설정 패널 높이가 바뀌면 하단 여백도 바로 맞춘다
    if (open) (settings.querySelector(".compare-pick, summary, input, button"))?.focus({ preventScroll: true });
  };
  more.addEventListener("click", () => {
    fromScope = false;
    toggleSettings(settings.hidden);
  });
  if (filter) view.querySelector(".asset-header")?.addEventListener("click", e => {
    if (!e.target.closest("[data-open-accounts]")) return;
    fromScope = true;
    toggleSettings(settings.hidden);
  });
  // WebKit may scroll the document instead of the nested fixed settings pane
  // when a native date input receives focus in a short/landscape viewport.
  // Reveal the focused control within the existing scroll container only.
  const revealSetting = target => {
    if (settings.hidden || !settings.contains(target) || !settings.clientHeight) return;
    const frame = settings.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const scale = frame.height / settings.offsetHeight || 1;
    const top = frame.top + settings.clientTop * scale;
    const bottom = top + settings.clientHeight * scale;
    const inset = 4 * scale;
    if (rect.bottom > bottom - inset) settings.scrollTop += (rect.bottom - bottom + inset) / scale;
    if (rect.top < top + inset) settings.scrollTop -= (top + inset - rect.top) / scale;
  };
  // WebKit native date fields can emit focus without a bubbling focusin.
  // Capture focus to reveal the field even if native scrolling is late.
  settings.addEventListener("focus", e => {
    const target = e.target;
    revealSetting(target);
    // Correct any later native scroll without moving the page or the focus.
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => {
      if (document.activeElement === target) revealSetting(target);
    });
  }, { capture: true });
  dock.addEventListener("keydown", e => {
    if (e.key === "Escape" && !settings.hidden) {
      e.preventDefault();
      toggleSettings(false);
      if (fromScope && scopeButton()) scopeButton().focus();
      else more.focus({ preventScroll: true });
    }
  });
}
// 본문 프리셋·슬라이더가 바뀌면 칩 줄의 눌림 상태를 맞춘다.
function syncPeriodDock() {
  view.querySelectorAll("[data-dock-period]").forEach(b => {
    const src = view.querySelector(`.range-top [data-period="${b.dataset.dockPeriod}"]`);
    b.setAttribute("aria-pressed", src?.getAttribute("aria-pressed") || "false");
  });
}

/* ---------- 관심가: 종목마다 가격선을 높은 값부터 세우고 그 사이에 현재가를 끼운다 ---------- */
let levelAcct = "all";

function ladder(it, q) {
  const cur = it.currency;
  // 설명이 긴 선은 두 줄만 보이고, 누르면 다 펼쳐진다
  const rungs = it.prices.map(p => {
    // 판단에서 자동으로 걸린 관심가(id가 plan-)는 설명이 모두 같은 문장이라 뺀다
    const memo = String(p.id).startsWith("plan-") ? "" : levelNote(p.msg);
    const row = `<span class="rung-k">${esc(levelLabel(p.msg))}</span>
      <b class="fig">${money(p.price, cur)}</b>
      <span class="rung-d">${p.fired ? `${esc(p.fired.slice(5).replace("-", "/"))} 닿음` : q?.price ? distText((p.price / q.price - 1) * 100) : ""}</span>`;
    return { price: p.price, html: memo
      ? `<li><details class="rung ${p.fired ? "done" : ""}"><summary>${row}<p>${esc(memo)}</p></summary></details></li>`
      : `<li class="rung ${p.fired ? "done" : ""}">${row}</li>` };
  });
  if (q?.price) rungs.push({ price: q.price, html: `<li class="rung now"><span class="rung-k">현재가</span><b class="fig">${money(q.price, cur)}</b><span class="rung-d">${q.chg != null ? `<span class="fig tone-${tone(q.chg)}">${pct(q.chg, 2)}</span>` : ""}</span></li>` });
  return `<ol class="ladder">${rungs.sort((a, b) => b.price - a.price).map(r => r.html).join("")}</ol>`;
}

const levelCard = (it, today) => `<section class="panel level">
    ${head(it.name, `<span class="hint">${esc(it.code)}</span>`)}
    ${levelBody(it, today)}
  </section>`;
// 관심가 카드의 본문. 종목 시트도 같은 조각을 쓴다.
export function levelBody(it, today) {
  const q = state.model.quotes[it.code];
  const current = q?.invalid ? null : q;
  const sell = it.plan && it.hold != null && it.keep != null && it.keep < it.hold;
  return `${sell ? `<p class="lede">${nf(0).format(it.hold)}주에서 ${it.keep ? `${nf(0).format(it.keep)}주까지` : "전부"} 줄이는 계획</p>` : ""}
    ${it.prices.length ? ladder(it, current) : ""}
    ${it.dates.length ? `<ul class="dates">${it.dates.map(d => `<li class="${d.fired ? "done" : d.date <= today ? "due" : ""}">
      <span class="dday fig">${d.fired ? "알림" : dday(d.date, today)}</span>
      <span class="dates-main"><b>${esc(d.date.slice(5).replace("-", "/"))} ${esc(levelLabel(d.msg))}</b><p>${esc(levelNote(d.msg))}</p></span>
    </li>`).join("")}</ul>` : ""}
    ${!current?.price && it.prices.length ? `<p class="hint">${q?.invalid ? `시세 날짜가 지연되어 종가 ${esc(q.barDate || "미확인")} 기준의 관심가 거리는 숨겼습니다.` : "현재가가 없어 거리를 계산하지 못했습니다."} 새로 불러오기로 다시 확인해 주세요.</p>` : ""}`;
}

// 연휴를 넘겨서도 점검이 없으면 알림이 온다고 약속하지 않는다.
const ALERT_STALE_MS = 4 * 24 * 60 * 60 * 1000;
export function alertNote(checkedAt, now = Date.now()) {
  const at = checkedAt ? new Date(checkedAt) : null;
  if (!at || !Number.isFinite(+at)) return `<p class="lede">가격이나 날짜에 닿으면 GitHub 이슈로 알림이 옵니다.</p>`;
  if (now - at <= ALERT_STALE_MS) return `<p class="lede">가격이나 날짜에 닿으면 GitHub 이슈로 알림이 옵니다. 마지막 점검 ${dateLabel(at)}.</p>`;
  return `<p class="lede tone-warn" role="status">가격·날짜 알림 점검이 ${dateLabel(at)} 뒤로 멈춰 있습니다. 조건에 닿아도 알림이 오지 않을 수 있습니다.</p>`;
}

export function renderLevels(focusCode = "") {
  const m = state.model;
  // 가격선도 날짜도 없는 항목(보유 수량만 적힌 종목)은 빈 카드로 만들지 않는다.
  const items = levelItems().filter(it => (!focusCode || it.code === focusCode) && (it.prices.length || it.dates.length));
  const keys = ACCOUNT_ORDER.filter(k => items.some(it => it.account === k));
  if (levelAcct !== "all" && !keys.includes(levelAcct)) levelAcct = "all";
  const today = todayKST();
  const shown = keys.filter(k => levelAcct === "all" || k === levelAcct);
  view.innerHTML = `
    ${subtabs(MARKET_TABS, "levels")}
    ${focusCode ? `<a class="back" href="#/market/levels">${icon("back")}전체 관심가 보기</a>` : ""}
    ${alertNote(m.alertState?.checked_at)}
    ${chips([["all", "전체"], ...keys.map(k => [k, accountShort(k)])], levelAcct, "계좌")}
    ${shown.map(k => `<section class="group"><h2>${esc(accountLabel(k))}</h2><div class="cards">${items.filter(it => it.account === k).map(it => levelCard(it, today)).join("")}</div></section>`).join("")
      || `<p class="none">${focusCode ? `${esc(focusCode)}의 관심가가 없습니다.` : "걸어 둔 관심가가 없습니다."}</p>`}
    ${m.alerts?.proceeds ? `<p class="hint foot">${esc(m.alerts.proceeds)}</p>` : ""}`;
  bindChips(v => { levelAcct = v; renderLevels(focusCode); });
}

/* ---------- ETF 구성 감시 ---------- */
function parseRebalLog(md) {
  const sec = md.split(/^## 리밸런싱 일지.*$/m)[1] || "";
  return sec.split(/^### /m).slice(1).map(chunk => {
    const [h, ...rest] = chunk.split("\n");
    const groups = rest.filter(l => l.startsWith("- **")).map(l => {
      const m = l.match(/^- \*\*([^*]+)\*\* \((\d+)\): (.*)$/);
      if (!m) return null;
      const items = m[3].split("; ").map(t => {
        const x = t.match(/^(.*) \(([^)]+?)(?: US| KS)?\) ([\d.]+)% → ([\d.]+)%$/);
        return x ? { name: x[1], tick: x[2], from: +x[3], to: +x[4] } : { name: t };
      });
      return { kind: m[1], items };
    }).filter(Boolean);
    return { date: h.match(/^(\d{4}-\d{2}-\d{2})/)?.[1], turnover: h.match(/회전율 ([\d.]+)%/)?.[1], count: h.match(/종목 수 (\d+→\d+)/)?.[1], idx: h.match(/지수 노출 ([\d.]+→[\d.]+%)/)?.[1], groups };
  });
}
const KIND = { "신규 편입": "in", "전량 편출": "out", "비중 확대": "in", "비중 축소": "out" };
const ETF_CHOICES = [["426020", "TIME 미국S&P500액티브"], ["0168K0", "TIGER 기술이전바이오액티브"]];
let etfCode = "426020", etfAll = false, etfRequest = 0;
const etfHeader = () => `${subtabs(MARKET_TABS, "etf")}${chips(ETF_CHOICES, etfCode, "감시할 ETF")}`;
function bindEtf() {
  bindChips(code => {
    if (!ETF_CHOICES.some(([id]) => id === code) || code === etfCode) return;
    etfCode = code; etfAll = false;
    renderEtf(true);
  });
  document.getElementById("etf-more")?.addEventListener("click", () => { etfAll = !etfAll; renderEtf(); });
  for (const btn of view.querySelectorAll(".etf-date")) btn.addEventListener("click", () => {
    const detail = document.getElementById(btn.getAttribute("aria-controls"));
    if (!detail) return;
    detail.hidden = !detail.hidden;
    btn.setAttribute("aria-expanded", String(!detail.hidden));
  });
}
function bioLog(data) {
  const d = data || {};
  const groups = new Map();
  // Separate official date, KIS observation date and article/report date; never
  // join them as if they were consecutive official disclosures.
  const add = (row, source, basis) => {
    const id = [source, basis, row.date].join("|");
    if (!groups.has(id)) groups.set(id, {...row, source_url:row.source, source, basis, changes: []});
    groups.get(id).changes.push(...(row.changes || []));
  };
  for (const e of d.events || []) add(e,"공식 CU 공시", "공시일");
  for (const e of d.kis?.events || []) add(e,"KIS 조회 자료", "조회일");
  for (const e of d.secondary_events || []) add(e,e.source_label || "공개 2차 자료",e.date_basis || "자료 표시일");
  return [...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)).map(e => {
    const types = [...new Set(e.changes.map(x=>x.type))];
    return {...e, count: e.count0 != null && e.count1 != null ? e.count0+"→"+e.count1 : null,
      groups: types.map(kind=>({kind,items:e.changes.filter(x=>x.type===kind).map(x=>({
        name:x.name,tick:x.key,label:x.name,from:x.w0,to:x.w1,qty:x.qty_change_pct,hypothesis:x.hypothesis,
        confidence:x.confidence,evidence:x.evidence || [],source:x.source || e.source_url || (String(e.source).startsWith("https://")?e.source:null)
      }))}))};
  });
}
function etfEvidence(e, id) {
  const items = e.groups.flatMap(g=>g.items);
  return `<div class="etf-detail" id="${id}" hidden>
    <p class="hint">${esc([e.source,e.basis,e.gap?"공시 누락 포함":null].filter(Boolean).join(" · "))}</p>
    ${items.filter(x=>x.hypothesis).map(x=>`<p><b>${esc(x.name)}</b>${x.qty!=null?` · 수량 ${x.qty>0?"+":""}${nf(1).format(x.qty)}%`:""}<br>${esc(x.hypothesis)} <span class="hint">· ${esc(x.confidence || "운용 의도 미확인")}</span></p>
    ${x.source && /^https:\/\//.test(x.source)?`<a class="more" href="${esc(x.source)}" target="_blank" rel="noopener noreferrer">변경 자료 원문</a>`:""}
    ${x.evidence?.length?`<ul class="plain">${x.evidence.map(f=>`<li>${/^\d{14}$/.test(f.id||"")?`<a class="more" href="https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${esc(f.id)}" target="_blank" rel="noopener noreferrer">${esc(f.date)} · ${esc(f.title)}</a>`:`${esc(f.date)} · ${esc(f.title)}`}</li>`).join("")}</ul>`:""}`).join("")}
  </div>`;
}
function etfRow(e, i) {
  const id = "etf-detail-"+i;
  const expandable = e.groups.some(g=>g.items.some(x=>x.hypothesis));
  const meta = [e.turnover!=null?"회전율 "+e.turnover+"%":null,e.count?"종목 "+e.count:null,e.idx?"지수 노출 "+e.idx:null].filter(Boolean).join(", ");
  return `<li>
    <div class="rebal-h">${expandable?`<button type="button" class="etf-date fig" aria-expanded="false" aria-controls="${id}" aria-label="${esc(e.date)} 변경 사유 및 출처">${esc(e.date)}</button>`:`<b class="fig">${esc(e.date)}</b>`}${meta?`<span class="hint">${esc(meta)}</span>`:""}</div>
    ${e.groups.map(g=>`<div class="rebal-g"><span class="tone-${KIND[g.kind]==="in"?"up":KIND[g.kind]==="out"?"down":"flat"}">${esc(g.kind)}</span><span>${g.items.map(it=>it.tick?`<span class="pill" title="${esc(it.name)}"><b>${esc(it.label||it.tick)}</b> ${it.from==null?"–":nf(2).format(it.from)}→${it.to==null?"–":nf(2).format(it.to)}%</span>`:`<span class="pill">${esc(it.name)}</span>`).join("")}</span></div>`).join("")}
    ${expandable?etfEvidence(e,id):""}
  </li>`;
}

const etfPeriod = {from:null,to:null,preset:"90"};
function etfComparison(report) {
  const rows = validEtfRows(report);
  if(rows.length<2) return `<section class="panel">${head("패시브 ETF 대비 성과")}<p class="hint">공통 거래일 수정주가 자료가 아직 없습니다.</p></section>`;
  const t=rows.map(r=>r[0]);
  return `<section class="panel" data-etf-comparison>
    ${head("패시브 ETF 대비 성과")}
    <div data-etf-result></div>
    <div class="asset-controls">${rangeControls(t,etfPeriod,{accounts:false})}</div>
    <details class="asset-comparison"><summary>성과 지표 및 산출 기준</summary><div data-etf-details></div>
      <p class="hint">원화 수정주가 · Yahoo Finance · ${esc(t.at(-1))} 기준. 시장가격 비교이며 공식 NAV·기초지수 수익률과 다릅니다. 분배금·분할은 제공자 수정주가 반영 범위에 따릅니다.</p>
    </details>
    </section>`;
}
function bindEtfComparison(report) {
  const root=view.querySelector("[data-etf-comparison]"), rows=validEtfRows(report);
  if(!root || rows.length<2) return;
  const t=rows.map(r=>r[0]),result=root.querySelector("[data-etf-result]"),details=root.querySelector("[data-etf-details]");
  let settledKey = null, effectiveKey = null;
  const render=()=>{
    syncPeriodDock();
    const w=presetWindow(t,etfPeriod);
    const p=etfReturnPeriod(rows,w.from,w.to);
    effectiveKey = p ? p.first + "/" + p.last : null;
    if(!p){result.innerHTML='<p class="hint">공통 거래일을 2일 이상 선택하세요.</p>';details.innerHTML="";bindLines(result);return;}
    const num=(v,unit="%")=>esc(etfSigned(v,unit));
    const colored=(v,unit)=>`<b class="fig tone-${tone(v)}">${num(v,unit)}</b>`;
    result.innerHTML=`<p class="asset-period-label">성과 기간 <span class="fig">${p.first} – ${p.last}</span> · KRW</p>
      <div class="worth"><span>TIME − TIGER 초과수익률</span>${colored(p.excess,"%p")}</div>
      <div class="perf"><div><span>TIME 액티브</span>${colored(p.a)}</div><div><span>TIGER 패시브</span>${colored(p.b)}</div></div>
      ${line(p.points.map(x=>({t:x.date,v:x.a,p:x.b})),{fmt:etfSigned,label:"TIME과 TIGER 누적 수익률 비교",valueLabel:"TIME",referenceLabel:"TIGER",referenceMode:"line",commonZero:true})}
      <p class="ln-key"><span><i class="k-v"></i>TIME (426020)</span><span><i class="k-p"></i>TIGER (360750)</span><span>공통 시작 0%</span></p>`;
    bindLines(result);
    details.innerHTML=`<p class="hint">${p.days}개 공통 수익률 관측</p>
      <div class="md"><table><thead><tr><th scope="col">구분</th><th scope="col">TIME</th><th scope="col">TIGER</th></tr></thead><tbody>
      <tr><td>최대낙폭</td><td>${num(p.mddA)}</td><td>${num(p.mddB)}</td></tr>
      <tr><td>연환산 변동성</td><td>${num(p.volA)}</td><td>${num(p.volB)}</td></tr>
      </tbody></table></div>
      <dl class="facts perf-facts"><div><dt>상대 누적수익</dt><dd class="fig">${num(p.relative)}</dd></div><div><dt>정보비율</dt><dd class="fig">${num(p.ir,"")}</dd></div><div><dt>하락일 포착률</dt><dd class="fig">${num(p.downside)}</dd></div></dl>
      <p class="hint">정보비율은 공통 관측 수익률 차이의 평균/표준편차 × √252. 하락일 포착률은 TIGER 하락일 수익률 합 대비 TIME의 합. 짧은 기간·자료 누락 시 해석 주의.</p>`;
  };
  periodDock({ accounts: false });
  const settled = animate => {
    const changed = !!effectiveKey && !!settledKey && effectiveKey !== settledKey;
    settledKey = effectiveKey;
    if (animate && changed && document.visibilityState === "visible")
      result.querySelector(".zero-dock")?.classList.add("is-docking");
  };
  bindRange({ dates: t, selection: etfPeriod, redraw: render, accounts: false, onSettle:settled });
  render(); settled(false);
}
function bioPerformance(report) {
  const events=report?.schema===1 && report.basis==="market_close_price_only" && report.reference==="0168K0" ? report.events||[]:[];
  if(!events.length) return `<section class="panel">${head("매매 사후 평가")}<p class="hint">검증된 가격·공시 자료 부족으로 평가 미산출. 공식 비교지수와 무매매 성과는 확인 불가.</p></section>`;
  const fmt=x=>Number.isFinite(x)?esc(etfSigned(x,"%p")):"–";
  const summary=[21,63,126].map(h=>{
    const scores=events.map(e=>e.horizons?.[h]?.directional_excess_pp).filter(Number.isFinite);
    return `<tr><td>${h}거래일</td><td>${scores.length}</td><td>${scores.length?fmt(scores.reduce((s,x)=>s+x,0)/scores.length):"–"}</td><td>${scores.length?(scores.filter(x=>x>0).length/scores.length*100).toFixed(0)+"%":"–"}</td></tr>`;
  }).join("");
  const row=e=>`<tr><td>${esc(e.date)}<br>${esc(e.name)} · ${esc(e.type)}</td>${[21,63,126,"latest"].map(h=>`<td>${fmt(e.horizons?.[h]?.directional_excess_pp)}${h==="latest"&&e.horizons?.[h]?`<br><small>${esc(e.horizons[h].days)}일</small>`:""}</td>`).join("")}</tr>`;
  return `<section class="panel">${head("종목 교체 사후 평가")}
    <p class="hint">${esc(report.asof)} 기준 · ETF 대비 방향성 점수 (원화 종가, 분배금 미반영). 변경 표시일 다음 공통 거래일부터 계산. 공식 KRX 기술이전바이오 지수 및 전체 무매매 기여도 미확보.</p>
    <p class="hint">평가 ${events.length}/${esc(report.event_count)}건 · 가격 미확보 ${esc((report.missing_codes||[]).length)}종목. 확대 후 ETF보다 상승하거나 축소 후 ETF보다 하락하면 양수. 펀드 수익률 기여도 아님.</p>
    <div class="md"><table><thead><tr><th>기간</th><th>건수</th><th>평균 점수</th><th>양수 비율</th></tr></thead><tbody>${summary}</tbody></table></div>
    <details><summary>종목별 사후 성과 보기</summary><div class="md"><table><thead><tr><th>변경</th><th>21일</th><th>63일</th><th>126일</th><th>최근</th></tr></thead><tbody>${events.map(row).join("")}</tbody></table></div></details>
    </section>`;
}

export async function renderEtf(restoreFocus = false) {
  const token = ++etfRequest;
  clearPeriodDock();
  view.innerHTML = `${etfHeader()}<p class="none">불러오는 중…</p>`;
  bindEtf();
  const repo = state.repo;
  const code = etfCode;
  const current = () => token === etfRequest && view.querySelector('.seg [aria-current][href="#/market/etf"]');
  const focus = () => { if (restoreFocus) view.querySelector(`[data-chip="${code}"]`)?.focus({preventScroll:true}); };
  const bio = code === "0168K0";
  const lost = new Set(); // 받지 못한 자료. 저장소에 없는 파일(null)과 구분해 알린다.
  const get = (request, what) => request.catch(() => { lost.add(what); return null; });
  const lostPanel = title => `<section class="panel">${head(title)}<p class="hint">자료를 받지 못했습니다. 새로고침해 주세요.</p></section>`;
  const [md, ev, data, performance] = await Promise.all([
    bio ? null : get(repo.text(`etfwatch/reports/${code}.md`), "log"),
    get(repo.text(`etfwatch/reports/${code}_eval.md`), "eval"),
    bio ? get(repo.json("etfwatch/reports/0168K0.json"), "log") : null,
    get(repo.json(`etfwatch/reports/${code}_performance.json`), "performance"),
  ]);
  if (!current()) return;
  if (!md && !bio) { view.innerHTML = `${etfHeader()}<p class="none">${lost.has("log") ? "감시 리포트를 받지 못했습니다. 새로고침해 주세요." : "감시 리포트가 없습니다."}</p>`; bindEtf(); focus(); return; }
  const title = bio ? "TIGER 기술이전바이오액티브 (0168K0)" : md.match(/^# (.*)$/m)?.[1]?.replace(/ 구성 변경 이력$/, "") || code;
  const dataLine = bio ? (data?.asof ? `공식 CU ${data.first} ~ ${data.asof} · ${data.observations}개 공시일` : "공개 구성 변경·수량 관측 (일부 이력)") : md.match(/^- 데이터: (.*)$/m)?.[1] || "";
  const dataEnd = bio ? null : dataLine.match(/~ (\d{4}-\d{2}-\d{2})/)?.[1];
  const late = dataEnd && Date.now() - Date.parse(dataEnd) > 7 * 24 * 60 * 60 * 1000; // 연휴를 넘긴 공백
  const log = bio ? bioLog(data) : parseRebalLog(md);
  const missing = bio ? data?.missing_dates || [] : [];
  const shown = etfAll ? log : log.slice(0, 6);
  const evPeriods = ev ? (ev.split(/^## 기간별.*$/m)[1] || "").split(/^## /m)[0] : "";
  const evSummary = ev ? (ev.match(/^- 리밸런싱 \d+회.*$/gm) || []) : [];
  const evBasis = ev ? ev.match(/^- 기준일 (.*)$/m)?.[1] : null;
  const evTrades = ev ? (ev.split(/^## 리밸런싱 일별.*$/m)[1] || "") : "";
  view.innerHTML = `
    ${etfHeader()}
    <header class="worth"><span>${esc(dataLine)}</span><b>${esc(title)}</b></header>
    <p class="lede">${bio ? "구성 변경을 감시합니다. 날짜를 누르면 변경 사유와 근거를 확인할 수 있습니다." : late
      ? `구성 기록이 ${esc(dataEnd)} 뒤로 갱신되지 않았습니다. 그 뒤의 구성 변경은 알림이 오지 않았을 수 있습니다.` : "하루 회전율이 4%를 넘거나 큰 종목 교체가 3건 이상이면 GitHub 이슈로 알립니다."}</p>
    ${bio ? "" : lost.has("performance") ? lostPanel("패시브 ETF 대비 성과") : etfComparison(performance)}
    <div class="etf">
      <section class="panel">
        ${head("리밸런싱 일지", lost.has("log") ? "" : `<span class="hint">${log.length}회, 최근 순</span>`)}
        <ol class="rebal">${shown.map(etfRow).join("")}</ol>
        ${bio && !log.length ? `<p class="hint">${lost.has("log") ? "구성 변경 자료를 받지 못했습니다. 새로고침해 주세요." : "확인된 구성 변경 내역 없음"}</p>` : ""}
        ${log.length > 6 ? `<button class="btn btn-ghost" type="button" id="etf-more">${etfAll ? "최근 6회만 보기" : `나머지 ${log.length - 6}회 더 보기`}</button>` : ""}
      </section>
      ${lost.has(bio ? "performance" : "eval") ? lostPanel("매매 사후 평가") : bio ? bioPerformance(performance) : ev ? `<section class="panel">
        ${head("매매 사후 평가")}
        ${evBasis ? `<p class="hint">평가 기준 ${esc(evBasis)}</p>` : ""}
        ${evSummary.length ? `<ul class="plain">${evSummary.map(l => `<li>${inline(l.replace(/^- /, ""))}</li>`).join("")}</ul>` : ""}
        <div class="md">${markdown(evPeriods)}</div>
        <p class="hint">매매 효과 = 구성 반영 모의수익의 무매매 대비 상대수익률. 달러 기준 모의평가이며 실제 NAV가 아닙니다.</p>
        ${evTrades ? `<details><summary>리밸런싱별 기여도 보기</summary><div class="md">${markdown(evTrades)}</div></details>` : ""}
      </section>` : ""}
    </div>
    ${bio ? `<details><summary class="hint">자료 범위 및 사후 평가</summary><p class="hint">${lost.has("log") ? "" : `공식 CU 미수집 ${missing.length}거래일. `}전체 이력 아님. 원본 부족으로 전체 무매매 기여도 미산출. KIS 관측일 및 공개 변경일은 원본 공시일과 다를 수 있습니다.</p>    ${data?.weight_archive ? `<details ><summary class="hint">비중 관측 ${esc(data.weight_archive.first)} ~ ${esc(data.weight_archive.asof)} · ${esc(data.weight_archive.observations)}거래일 / ${esc(data.weight_archive.rows)}행</summary><p class="hint">${esc(data.weight_archive.note)}</p><div class="md"><table><thead><tr><th scope="col">월말 관측일</th><th scope="col">종목 수</th><th scope="col">상위 5개 비중</th></tr></thead><tbody>${(data.weight_archive.monthly||[]).slice().reverse().map(m=>`<tr><td>${esc(m.date)}</td><td>${esc(m.count)}</td><td>${m.top5.map(x=>esc(x.name)+" "+nf(2).format(x.weight)+"%").join(" · ")}</td></tr>`).join("")}</tbody></table></div><a class="more" href="https://gjbuffet.kr/tools/etf/" target="_blank" rel="noopener noreferrer">비중 자료 출처</a></details>` : ""}
</details>` : ""}`;
  bindEtf(); if(!bio) bindEtfComparison(performance); focus();
}
