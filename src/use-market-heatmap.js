import * as React from "react";
import { MARKET_FILES, readWire, shouldRequest } from "./market-heatmap.js";

const POLL = 60_000, REQUEST_GAP = 10 * 60_000;
const cacheKey = (market, ownerKr) => ownerKr ? "sa:market-heatmap:owner:v3:KR" : "sa:market-heatmap:v3:" + market;
const requestKey = market => "sa:market-heatmap:requested:" + market;
const visible = () => !window.saShell?.hidden && document.visibilityState === "visible";

export function cachedMarketHeatmap(market, ownerKr = false) {
  if (ownerKr && (market !== "KR" || window.saFamily)) return null;
  try {
    const wire = readWire(localStorage.getItem(cacheKey(market, ownerKr)));
    return wire?.market === market ? wire : null;
  } catch { return null; }
}
function remember(market, wire, ownerKr) {
  if (ownerKr && window.saFamily) return;
  try { localStorage.setItem(cacheKey(market, ownerKr), JSON.stringify(wire)); } catch { /* 저장 공간 부족: 화면 표시는 계속 */ }
}

// 두 시장 파일을 읽어 마지막 정상 자료를 유지한다. 읽기 실패는 기존 자료를 지우지 않는다.
// 개인 보기에서만, 장중인데 자료가 10분 넘게 지났으면 수집 작업을 한 번 요청한다(10분 간격 제한).
export function useMarketHeatmap(board, latestKr) {
  const [wires, setWires] = React.useState(() => ({ KR: cachedMarketHeatmap("KR", board?.hasOwnerKrHeatmap?.() === true) ?? cachedMarketHeatmap("KR"), US: cachedMarketHeatmap("US") }));
  const [phase, setPhase] = React.useState({ KR: "loading", US: "loading" });
  const [failures, setFailures] = React.useState({});
  const busy = React.useRef(false);

  const adopt = React.useCallback((market, wire, ownerKr = false) => {
    setWires(old => {
      if (ownerKr && window.saFamily) return old;
      const prev = old[market];
      if (prev && ((market === "KR" && prev.trade_date > wire.trade_date) ||
        Date.parse(prev.collected_at) > Date.parse(wire.collected_at))) return old;
      remember(market, wire, ownerKr);
      return { ...old, [market]: wire };
    });
  }, []);
  React.useEffect(() => {
    const v = readWire(latestKr);
    if (v?.market === "KR" && board?.hasOwnerKrHeatmap?.()) adopt("KR", v, true);
  }, [latestKr, adopt, board]);

  const load = React.useCallback(async () => {
    if (!board?.readMarketHeatmap || busy.current || !visible()) return;
    busy.current = true;
    try {
      await Promise.all(Object.keys(MARKET_FILES).map(async market => {
        const ownerKr = market === "KR" && board.hasOwnerKrHeatmap?.() === true;
        const wire = readWire(await board.readMarketHeatmap(market).catch(() => null));
        if (wire?.market === market) adopt(market, wire, ownerKr);
        setPhase(old => ({ ...old, [market]: wire?.market === market ? "ready" : "unavailable" }));
        const now = Date.now();
        let last = 0;
        try { last = +localStorage.getItem(requestKey(market)) || 0; } catch { /* ignore */ }
        const after = wire?.market === market ? wire : cachedMarketHeatmap(market, ownerKr);
        if (!ownerKr && board.requestMarketHeatmap && after?.market === market && shouldRequest(after, now) && now - last > REQUEST_GAP) {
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
