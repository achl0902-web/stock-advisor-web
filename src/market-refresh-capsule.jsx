import { jsx, jsxs } from "react/jsx-runtime";

const READY_CAPTION = "새로 불러오기";
const LABELS = {
  requesting: ["요청 중", "새로 수집을 요청하는 중이에요."],
  waiting: ["게시 대기", "새 수집 요청을 확인했어요. 검증할 새 게시를 기다려요."],
  reading: ["기록 읽는 중", "저장소에 게시된 자료를 읽는 중이에요."],
  applying: ["화면 반영", "새 시세판과 평가손익을 확인해 화면에 반영하는 중이에요."],
  done: ["갱신 완료", "검증된 새 자료를 반영했어요."],
  partial: ["일부 갱신", "새로 확인한 자료만 반영했어요. 나머지는 기존 자료를 유지합니다."],
  unchanged: ["기존 유지", "새 자료를 확인하지 못해 기존 자료를 유지합니다."],
};

function viewState(result, busy, asof) {
  const entries = Object.entries(result?.status ?? {});
  const expected = result?.docs?.board?.snapshot?.asof;
  const applied = !!expected && (asof === expected || Date.parse(asof) >= Date.parse(expected));
  const rendering = result?.status?.board?.state === "done" && !applied;
  const polling = entries.some(([, status]) => status.state === "pending");
  const failed = entries.some(([, status]) => status.state === "failed");
  const succeeded = entries.some(([, status]) => status.state === "done");
  const phase = rendering ? "applying"
    : polling ? result.phase === "waiting" ? "waiting" : "requesting"
    : busy ? "reading"
    : failed ? succeeded ? "partial" : "unchanged" : succeeded ? "done" : null;
  // Preserve the original retry path if client rendering does not complete.
  // Concurrent requests while collection/reads are pending still use the shared job.
  const disabled = !!busy || polling;
  const mode = rendering || disabled ? "pending" : failed ? "warning" : succeeded ? "done" : "ready";
  return {entries, rendering, phase, disabled, mode};
}

export function MarketRefresh({ onRefresh, result, busy, renderedAsOf }) {
  const {phase, disabled, mode} = viewState(result, busy, renderedAsOf);
  const caption = disabled ? "갱신 중" : READY_CAPTION;
  const stageLabel = LABELS[phase]?.[0];
  const hint = phase === "unchanged" ? "갱신 미확인" : LABELS[phase]?.[1];
  return jsxs("button", {
    type: "button", className: "btn refresh-capsule", onClick: onRefresh, disabled,
    "aria-label": caption, "data-refresh-mode": mode, "data-refresh-stage": phase ?? "idle", title: hint,
    children: [
      mode !== "ready" && jsx("span", { className: "refresh-capsule-icon", "aria-hidden": true, key: mode,
        children: mode === "warning" ? "!" : mode === "done" ? "✓" : "" }),
      jsxs("span", { className: "refresh-capsule-copy", "aria-hidden": true,
        "data-caption-reserve": READY_CAPTION, "data-stage-reserve": LABELS.reading[0], children: [
        jsx("span", { className: "refresh-capsule-caption", children: caption }),
        stageLabel && jsx("small", { className: "refresh-capsule-stage", children: stageLabel }),
      ] }),
    ],
  });
}

export function PublicationStatus({ result, busy, renderedAsOf }) {
  const {entries, rendering, phase} = viewState(result, busy, renderedAsOf);
  const detail = entries.map(([key, status]) => key === "board" && rendering
    ? "시세판·평가손익 게시 확인 · 화면 반영 중" : status.text).join(" · ");
  return jsxs("div", { role: "status", "aria-atomic": true, className: "refresh-feedback",
    "data-has-detail": !!detail,
    children: [
      jsx("span", { className: "refresh-announcement", children: LABELS[phase]?.[1] }),
      detail && jsx("p", { className: "refresh-publication sub", children: detail }),
    ],
  });
}
