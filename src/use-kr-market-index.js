import * as React from "react";
import { readGithubConfig } from "./github-board.js";
import { rememberIndexObservation } from "./index-board-wire.js";
import { krMarketConfig,readKrMarketIndex,verifiedKrMarketRows,usMarketConfig,readUsMarketIndex,verifiedUsMarketRows } from "./index-market-kr.js";

const visible = () => !window.saShell?.hidden && document.visibilityState === "visible";
function sameMarketSession(cfg, market) {
  const current=readGithubConfig();
  return visible() && (market==="US"?usMarketConfig(current):krMarketConfig(current)) && current.token===cfg.token && !!current.share===!!cfg.share;
}

export function useKrMarketIndex(board, market="KR") {
  const cfg=board?.cfg;
  const supported=market==="US"?usMarketConfig(cfg):krMarketConfig(cfg);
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
    const hidden=()=>{ if (!sameMarketSession(cfg, market)) clear(); };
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
  },[cfg,supported,clear,market]);

  const usable=supported && state.cfg===cfg && sameMarketSession(cfg, market);
  const result=usable && state.result && Date.now()<state.result.until ? state.result : null;
  React.useEffect(()=>{
    if (!result) return;
    const timer=setTimeout(()=>{
      if (sameMarketSession(cfg, market)) setState({cfg,phase:"expired"});
      else clear();
    },Math.max(1,Math.min(2_147_483_647,result.until-Date.now())));
    return ()=>clearTimeout(timer);
  },[cfg,result,clear,market]);

  async function open() {
    if (!supported || inflight.current || !sameMarketSession(cfg, market)) return;
    const controller=new AbortController();
    inflight.current=controller;
    const active=()=>inflight.current===controller && !controller.signal.aborted && sameMarketSession(cfg, market);
    const timer=setTimeout(()=>{
      if (active()) {
        controller.abort();
        inflight.current=null;
        setState({cfg,phase:"unavailable"});
      }
    },8000);
    setState({cfg,phase:"loading"});
    try {
      const wire=await (market==="US"?readUsMarketIndex:readKrMarketIndex)(cfg,active,controller.signal);
      if (!active()) return;
      if (seen.current.cfg!==cfg) seen.current={cfg,latest:new Map()};
      const rows=(market==="US"?verifiedUsMarketRows:verifiedKrMarketRows)(wire,Date.now(),seen.current.latest);
      if (rows.length===2) {
        for (const row of rows) rememberIndexObservation(seen.current.latest,row);
        setState({cfg,result:{points:Object.fromEntries(rows.map(r=>[r.id,r.point])),until:Math.min(...rows.map(r=>r.viewUntil ?? r.until))}});
      } else setState({cfg,phase:"unavailable"});
    } finally {
      clearTimeout(timer);
      if (inflight.current===controller) inflight.current=null;
    }
  }
  return {supported,result,phase:usable ? state.phase : supported ? "loading" : "unavailable",open};
}
