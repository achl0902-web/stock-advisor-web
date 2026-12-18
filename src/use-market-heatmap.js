import * as React from "react";
import { MARKET_FILES, readWire, shouldRequest } from "./market-heatmap.js";

const POLL = 60_000, REQUEST_GAP = 10 * 60_000;
const cacheKey = (market, kind) => (kind ? `sa:market-heatmap:${kind}:v3:` : "sa:market-heatmap:v3:") + market;
const requestKey = market => "sa:market-heatmap:requested:" + market;
const visible = () => !window.saShell?.hidden && document.visibilityState === "visible";

export function cachedMarketHeatmap(market, kind = null) {
  if (kind && Boolean(window.saFamily) !== (kind === "family")) return null;
  try {
    const wire = readWire(localStorage.getItem(cacheKey(market, kind)));
    return wire?.market === market ? wire : null;
  } catch { return null; }
}
function remember(market, wire, kind) {
  if (kind && Boolean(window.saFamily) !== (kind === "family")) return;
  try { localStorage.setItem(cacheKey(market, kind), JSON.stringify(wire)); } catch { /* 저장 공간 부족: 화면 표시는 계속 */ }
}

// 두 시장 파일을 읽어 마지막 정상 자료를 유지한다. 읽기 실패는 기존 자료를 지우지 않는다.
// 개인 보기에서만, 장중인데 자료가 10분 넘게 지났으면 수집 작업을 한 번 요청한다(10분 간격 제한).
export function useMarketHeatmap(board, ownerDocs) {
  const [wires, setWires] = React.useState(() => Object.fromEntries(Object.keys(MARKET_FILES).map(m =>
    [m,cachedMarketHeatmap(m,board?.hasPublication?.() ? board.publicationKind : null) ?? cachedMarketHeatmap(m)])));
  const [phase, setPhase] = React.useState({ KR: "loading", US: "loading" });
  const [failures, setFailures] = React.useState({});
  const busy = React.useRef(false);

  const adopt = React.useCallback((market, wire, kind = null) => {
    setWires(old => {
      if (kind && Boolean(window.saFamily) !== (kind === "family")) return old;
      const prev = old[market];
      if (prev && ((market === "KR" && prev.trade_date > wire.trade_date) ||
        Date.parse(prev.collected_at) > Date.parse(wire.collected_at))) return old;
      remember(market, wire, kind);
      return { ...old, [market]: wire };
    });
  }, []);
  React.useEffect(() => {
    if (!board?.hasPublication?.()) return;
    for (const m of Object.keys(MARKET_FILES)) {
      const v = readWire(ownerDocs?.[m]);
      if (v?.market === m) adopt(m, v, board.publicationKind);
    }
  }, [ownerDocs, adopt, board]);

  const load = React.useCallback(async () => {
    if (!board?.readMarketHeatmap || busy.current || !visible()) return;
    busy.current = true;
    try {
      await Promise.all(Object.keys(MARKET_FILES).map(async market => {
        const kind = board.hasPublication?.() ? board.publicationKind : null;
        const wire = readWire(await board.readMarketHeatmap(market).catch(() => null));
        if (wire?.market === market) adopt(market, wire, kind);
        setPhase(old => ({ ...old, [market]: wire?.market === market ? "ready" : "unavailable" }));
        const now = Date.now();
        let last = 0;
        try { last = +localStorage.getItem(requestKey(market)) || 0; } catch { /* ignore */ }
        const after = wire?.market === market ? wire : cachedMarketHeatmap(market, kind);
        if (!kind && board.requestMarketHeatmap && after?.market === market && shouldRequest(after, now) && now - last > REQUEST_GAP) {
          try { localStorage.setItem(requestKey(market), String(now)); } catch { /* ignore */ }
          board.requestMarketHeatmap(market).catch(error => {
            if (error?.collectionKind) {
              setFailures(old => ({ ...old, [market]: { after: Date.parse(after.collected_at), text: error.message } }));
            }
          });
        }
      }));
    } finally { busy.current = false; }
  }, [board, adopt]);

  React.useEffect(() => {
    if (!board) return;
    load();
    const again = () => { if (visible()) load(); };
    const timer = setInterval(again, POLL);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("sa:market-shown", again);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("sa:market-shown", again);
    };
  }, [board, load]);

  return { wires, phase, failures };
}
