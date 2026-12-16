import * as React from "react";
import { readGithubConfig } from "./github-board.js";
import { rememberIndexObservation } from "./index-board-wire.js";
import { krMarketConfig,readKrMarketIndex,verifiedKrMarketRows } from "./index-market-kr.js";

const visible = () => !window.saShell?.hidden && document.visibilityState === "visible";
function sameMarketSession(cfg) {
  const current=readGithubConfig();
  return visible() && krMarketConfig(current) && current.token===cfg.token && !!current.share===!!cfg.share;
}

export function useKrMarketIndex(board) {
  const cfg=board?.cfg;
  const supported=krMarketConfig(cfg);
  const [state,setState]=React.useState({});
  const inflight=React.useRef(null);
  const seen=React.useRef({cfg:null,latest:new Map()});
  const clear=React.useCallback(()=>{
    inflight.current?.abort();
    inflight.current=null;
    setState({});
  },[]);
  React.useEffect(()=>{
    if (!supported) return;
    const root=document.getElementById("root");
    const hidden=()=>{ if (!sameMarketSession(cfg)) clear(); };
    const observer=root && new MutationObserver(hidden);
    if (observer) observer.observe(root,{attributeFilter:["hidden"]});
    const storage=e=>{if(e.key===null || ["sa:settings","sa:share","sa:view"].includes(e.key)) clear();};
    document.addEventListener("visibilitychange",hidden);
    window.addEventListener("pagehide",clear);
    window.addEventListener("storage",storage);
    return ()=>{
      observer?.disconnect();
      inflight.current?.abort();
      inflight.current=null;
      document.removeEventListener("visibilitychange",hidden);
      window.removeEventListener("pagehide",clear);
      window.removeEventListener("storage",storage);
    };
  },[cfg,supported,clear]);

  const usable=supported && state.cfg===cfg && sameMarketSession(cfg);
  const result=usable && state.result && Date.now()<state.result.until ? state.result : null;
  React.useEffect(()=>{
    if (!result) return;
    const timer=setTimeout(()=>{
      if (sameMarketSession(cfg)) setState({cfg,notice:"국내 지수 시세의 유효 기간이 지나 기존 주요 종목을 표시합니다."});
      else clear();
    },Math.max(1,Math.min(2_147_483_647,result.until-Date.now())));
    return ()=>clearTimeout(timer);
  },[cfg,result,clear]);

  async function open() {
    if (!supported || inflight.current || !sameMarketSession(cfg)) return;
    const controller=new AbortController();
    inflight.current=controller;
    const active=()=>inflight.current===controller && !controller.signal.aborted && sameMarketSession(cfg);
    const timer=setTimeout(()=>{
      if (active()) {
        controller.abort();
        inflight.current=null;
        setState({cfg,notice:"국내 지수 시세를 확인하지 못해 기존 주요 종목을 표시합니다."});
      }
    },8000);
    setState({cfg,busy:true,notice:"국내 지수 시세를 확인하는 중입니다."});
    try {
      const wire=await readKrMarketIndex(cfg,active,controller.signal);
      if (!active()) return;
      if (seen.current.cfg!==cfg) seen.current={cfg,latest:new Map()};
      const rows=verifiedKrMarketRows(wire,Date.now(),seen.current.latest);
      if (rows.length===2) {
        for (const row of rows) rememberIndexObservation(seen.current.latest,row);
        setState({cfg,result:{points:Object.fromEntries(rows.map(r=>[r.id,r.point])),until:Math.min(...rows.map(r=>r.viewUntil ?? r.until))}});
      } else setState({cfg,notice:"국내 지수 시세를 확인하지 못해 기존 주요 종목을 표시합니다."});
    } finally {
      clearTimeout(timer);
      if (inflight.current===controller) inflight.current=null;
    }
  }
  return {supported,result,notice:usable?state.notice:null,open,clear};
}
