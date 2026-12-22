// 네 탭이 함께 쓰는 머리글: 상태 한 줄, 눌러 펴는 상세, 새로 불러오기, 당겨서 갱신, 단계선.
// 판단 일지(app.js)와 직접 연 시장(index.html)이 같은 문구·같은 순서로 그린다. 데이터를 읽거나 계산하지 않는다.
import { bindPull, stageLine } from "./pull-refresh.js";
import { slide } from "./slide.js";

const SETTLE = 8000; // 모두 새로 받았으면 잠시 뒤 완료 문구를 수집 시각으로 바꾼다
const safe = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export function stampText(at) {
  const d = new Date(at);
  if (at == null || !Number.isFinite(+d)) return "";
  const part = Object.fromEntries(new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
  return `${part.month}/${part.day} ${part.hour}:${part.minute}`;
}
// 이력의 완료는 늦어도 원본 시세는 더 오래됐을 수 있다. 구 버전에는 완료시각만 있다.
export function historyIsPrevious(snapshot) {
  const asof = Date.parse(snapshot.asof);
  return Object.hasOwn(snapshot, "history_source_asof")
    ? Date.parse(snapshot.history_source_asof) !== asof
    : !(Date.parse(snapshot.history_asof) >= asof);
}
// 시세와 자산 이력은 따로 끝나므로 두 완료시각을 따로 적는다.
export const collectedRows = snapshot => !snapshot?.asof ? [] : [
  `시세 수집 ${stampText(snapshot.asof)}`,
  Number.isFinite(Date.parse(snapshot.history_asof))
    ? `자산 이력 ${stampText(snapshot.history_asof)}${historyIsPrevious(snapshot) ? " · 이전 수집분" : ""}`
    : "자산 이력 갱신 대기",
];

// paintedAt: 지금 화면이 실제로 그린 수집 시각. 게시를 확인했어도 화면이 그 값을 그리기 전에는 완료라고 하지 않는다.
export function refreshStage([status = {}, docs = {}, phase = null] = [], paintedAt) {
  const states = Object.values(status), has = state => states.some(item => item.state === state);
  const expected = docs?.board?.snapshot?.asof;
  if (has("pending")) return phase === "waiting" ? "waiting" : "requesting";
  if (status.board?.state === "done" && paintedAt !== undefined && !(Date.parse(paintedAt) >= Date.parse(expected))) return "applying";
  if (has("failed")) return has("done") ? "partial" : "unchanged";
  return has("done") ? "done" : "idle";
}
const WORDS = { requesting: "시장 데이터 갱신 중", waiting: "시장 데이터 갱신 중", applying: "화면에 반영 중", done: "갱신 완료", partial: "일부만 갱신", unchanged: "기존 데이터 유지" };

export function createTop({ header, start, ready }) {
  const sync = header.querySelector("#sync"), opener = header.querySelector("#sync-open");
  const detail = header.querySelector("#sync-detail"), button = header.querySelector("#refresh");
  const line = stageLine(header.querySelector(".top-inner"));
  let stage = "idle", settled = false, timer = 0, last = null, held = null, painted = "";

  function text(words, dot = "", timed = false) {
    const next = `<i class="${dot}"></i><span>${safe(words)}${timed ? '<span data-elapsed aria-hidden="true"></span>' : ""}</span>`;
    if (next !== painted || held != null) sync.innerHTML = painted = next; // 같은 문구를 다시 써서 낭독을 되풀이하지 않는다
    held = null;
  }
  function rows(list) {
    const html = list.filter(Boolean).map(x => `<li>${safe(x)}</li>`).join("");
    if (detail.innerHTML !== html) detail.innerHTML = html;
    opener.disabled = !html;
    if (!html) fold(false);
  }
  function fold(open) { if (detail.hidden === !open) return; opener.setAttribute("aria-expanded", String(open)); slide(detail, open); }
  opener.addEventListener("click", () => fold(detail.hidden));

  // late: 지연된 시세가 있으면 그 문구. 갱신이 끝나도 완료 문구가 지연을 가리지 않는다.
  // refresh: [status, docs, phase]. reading: 저장소 읽는 중. rest: 평소 문구. suffix: 바뀐 종목 수 등. notes: 상세에 덧붙일 줄
  function show(view) {
    last = view;
    const { refresh, paintedAt, reading = false, rest, late = "", suffix = "", notes = [] } = view;
    const next = refreshStage(refresh ?? [], paintedAt), pending = next === "requesting" || next === "waiting";
    if (next !== stage) {
      clearTimeout(timer); settled = false; stage = next;
      line.show(pending ? next : next === "applying" ? "waiting" : next === "done" || next === "partial" ? "done" : "");
      if (next === "done") timer = setTimeout(() => { settled = true; if (last) show(last); }, SETTLE);
    }
    const busy = pending || next === "applying" || reading;
    header.dataset.stage = reading && !pending ? "reading" : next;
    button.setAttribute("aria-label", busy ? "갱신 중" : "새로 불러오기");
    button.setAttribute("aria-busy", String(busy));
    if (!pending && reading) text("불러오는 중", "busy");
    else if (next === "idle" || settled || late && next === "done") text((late || rest) + suffix, late ? "warn" : "");
    else text(WORDS[next] + (late && !pending && next !== "applying" ? ` · ${late}` : "") + suffix, pending || next === "applying" ? "busy" : next === "done" ? "" : "warn", pending);
    if (pending) line.show(next); // 문구를 새로 썼으면 지난 시간을 이어 적는다
    const results = Object.entries(refresh?.[0] ?? {}).map(([key, item]) => key === "board" && next === "applying" ? "시세판·평가손익 게시 확인 · 화면 반영 중" : item.text);
    rows([...notes, ...results]);
  }
  button.addEventListener("click", start);
  bindPull({
    header, line, ready, start: () => button.click(),
    say(words) {
      if (words == null) { if (held != null) sync.innerHTML = painted = held; held = null; return; }
      const before = held ?? sync.innerHTML;
      if (sync.textContent !== words) text(words);
      held = before;
    },
  });
  return { show, text, rows, clear() { stage = "idle"; settled = false; clearTimeout(timer); line.show(""); } };
}
