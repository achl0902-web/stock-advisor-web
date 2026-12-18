import * as React from "react";
import { MARKET_FILES, readWire, shouldRequest } from "./market-heatmap.js";

const POLL = 60_000, REQUEST_GAP = 10 * 60_000;
// 개인·가족 보기의 마지막 자료는 따로 보관한다(가족 보기로 바뀌면 개인 쪽 보관분은 지운다).
const cacheKey = market => `sa:market-heatmap:${window.saFamily ? "family" : "owner"}:v3:${market}`;
const requestKey = market => "sa:market-heatmap:requested:" + market;
const visible = () => !window.saShell?.hidden && document.visibilityState === "visible";

export function cachedMarketHeatmap(market) {
  try {
    const wire = readWire(localStorage.getItem(cacheKey(market)));
    return wire?.market === market ? wire : null;
  } catch { return null; }
}
function remember(market, wire) {
  try { localStorage.setItem(cacheKey(market), JSON.stringify(wire)); } catch { /* 저장 공간 부족: 화면 표시는 계속 */ }
}

// 두 시장 파일을 1분마다 읽어 마지막 정상 자료를 유지한다. 읽기 실패는 기존 자료를 지우지 않는다.
// 개인 보기에서 장중인데 자료가 10분 넘게 지났으면 새 수집을 한 번 요청한다(10분 간격 제한).
// ownerDocs: 새로 불러오기에서 게시를 확인한 자료.
export function useMarketHeatmap(board, ownerDocs) {
  const [wires, setWires] = React.useState(() => Object.fromEntries(Object.keys(MARKET_FILES).map(m => [m, cachedMarketHeatmap(m)])));
  const [phase, setPhase] = React.useState({ KR: "loading", US: "loading" });
  const busy = React.useRef(false);

  const adopt = React.useCallback((market, wire) => {
    setWires(old => {
      const prev = old[market];
      if (prev && ((market === "KR" && prev.trade_date > wire.trade_date) ||
        Date.parse(prev.collected_at) > Date.parse(wire.collected_at))) return old;
      remember(market, wire);
      return { ...old, [market]: wire };
    });
  }, []);
  React.useEffect(() => {
    for (const m of Object.keys(MARKET_FILES)) {
      const v = readWire(ownerDocs?.[m]);
      if (v?.market === m) adopt(m, v);
    }
  }, [ownerDocs, adopt]);

  const load = React.useCallback(async () => {
    if (!board?.readMarketHeatmap || busy.current || !visible()) return;
    busy.current = true;
    try {
      let stale = false;
      await Promise.all(Object.keys(MARKET_FILES).map(async market => {
        const wire = readWire(await board.readMarketHeatmap(market).catch(() => null));
        if (wire?.market === market) adopt(market, wire);
        setPhase(old => ({ ...old, [market]: wire?.market === market ? "ready" : "unavailable" }));
        const now = Date.now(), after = wire?.market === market ? wire : cachedMarketHeatmap(market);
        let last = 0;
        try { last = +localStorage.getItem(requestKey(market)) || 0; } catch { /* ignore */ }
        if (after && shouldRequest(after, now) && now - last > REQUEST_GAP) {
          try { localStorage.setItem(requestKey(market), String(now)); } catch { /* ignore */ }
          stale = true;
        }
      }));
      if (stale) board.requestRefresh?.();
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

  return { wires, phase };
}
