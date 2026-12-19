import { jsx, jsxs } from "react/jsx-runtime";

function awaitingRender(result, asof) {
  const expected = result?.docs?.board?.snapshot?.asof;
  const applied = !!expected && (asof === expected || Date.parse(asof) >= Date.parse(expected));
  return result?.status?.board?.state === "done" && !applied;
}

// Success refers to verified publications that this view has applied, never
// a dispatch reply. The existing per-market notes retain partial failures.
export function MarketRefresh({ onRefresh, result, busy, renderedAsOf }) {
  const statuses = Object.entries(result?.status ?? {});
  const rendering = awaitingRender(result, renderedAsOf);
  const disabled = !!busy || statuses.some(([, status]) => status.state === "pending");
  const failure = statuses.some(([, status]) => status.state === "failed");
  const success = statuses.some(([, status]) => status.state === "done");
  const mode = rendering || disabled ? "pending" : failure ? "warning" : success ? "done" : "ready";
  const caption = disabled ? "수집 중" : "새로 불러오기";
  const hint = rendering ? "새 게시 확인 · 화면 반영 중" : mode === "pending" ? "갱신 중" :
    failure ? success ? "일부 갱신" : "갱신 미확인" : success ? "갱신 완료" : undefined;
  return jsxs("button", {
    type: "button", className: "btn refresh-capsule", onClick: onRefresh, disabled,
    "aria-label": caption, "data-refresh-mode": mode, title: hint,
    children: [
      mode !== "ready" && jsx("span", { className: "refresh-capsule-icon", "aria-hidden": "true", key: mode,
        children: mode === "warning" ? "!" : mode === "done" ? "✓" : "" }),
      caption,
    ],
  });
}

export function PublicationStatus({ result, renderedAsOf }) {
  const statuses = Object.entries(result?.status ?? {});
  if (!statuses.length) return null;
  const rendering = awaitingRender(result, renderedAsOf);
  return jsx("p", {
    role: "status", className: "refresh-publication sub",
    children: statuses.map(([key, status]) => key === "board" && rendering
      ? "시세판·평가손익 게시 확인 · 화면 반영 중" : status.text).join(" · "),
  });
}
