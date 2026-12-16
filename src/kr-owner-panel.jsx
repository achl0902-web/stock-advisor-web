import * as React from "react";
import { readGithubConfig } from "./github-board.js";
import { krOwnerDevices } from "./kr-owner-device.js";
import { krOwnerClient, krOwnerConfig } from "./kr-owner-transport.js";

const views = {
  owner_only:"본인 GitHub 연결을 확인하지 못했습니다.",
  owner_permission:"기존 GitHub 연결에서 이 국내 작업 권한을 확인할 수 없습니다.",
  owner_unavailable:"국내 시세 작업이나 승인 정보를 아직 확인할 수 없습니다.",
  owner_not_enabled:"국내 전용 시세 작업이 아직 켜져 있지 않습니다.",
  owner_device_unregistered:"이 기기의 공개키가 아직 운영 설정에 등록되지 않았습니다.",
  owner_input_unapproved:"오늘 사용할 국내 구성·분류·참고 시총 자료가 아직 확인되지 않았습니다.",
  owner_outside_session:"국내 정규장 시간(09:00~15:30 KST)에 다시 확인해 주세요.",
  owner_dispatch_unknown:"국내 작업 ID를 확인하지 못했습니다. 자동으로 다시 요청하지 않습니다.",
  owner_run_failed:"국내 시세 수집이 완료되지 않았습니다. 확인되지 않은 시세는 표시하지 않습니다.",
  owner_timeout:"국내 작업을 기다리는 시간이 지났습니다. 이전 시세를 다시 표시하지 않습니다.",
  device_storage:"이 브라우저에서 기기 키를 보관하지 못했습니다.",
  device_key:"기기에 보관된 등록 키를 읽지 못했습니다.",
};

function sameOwner(cfg) {
  const current = readGithubConfig();
  return !window.saFamily && !window.saShell?.hidden && document.visibilityState === "visible"
    && krOwnerConfig(current) && current.token===cfg.token;
}

export function useKrOwnerHeatmap(board) {
  const cfg = board?.cfg;
  const enabled = krOwnerConfig(cfg) && !window.saFamily && window.isSecureContext && !!window.crypto?.subtle;
  const [state,setState] = React.useState({});
  const operation = React.useRef(null);
  const clear = React.useCallback(() => {
    operation.current?.abort();
    operation.current=null;
    setState({});
  },[]);
  React.useEffect(() => {
    if (!enabled) return;
    const hidden = () => { if (!sameOwner(cfg)) clear(); };
    const storage = e => { if (e.key===null || ["sa:settings","sa:view","sa:share"].includes(e.key)) clear(); };
    document.addEventListener("visibilitychange",hidden);
    window.addEventListener("sa:market-hidden",clear);
    window.addEventListener("pagehide",clear);
    window.addEventListener("hashchange",hidden);
    window.addEventListener("storage",storage);
    return () => {
      operation.current?.abort();
      operation.current=null;
      document.removeEventListener("visibilitychange",hidden);
      window.removeEventListener("sa:market-hidden",clear);
      window.removeEventListener("pagehide",clear);
      window.removeEventListener("hashchange",hidden);
      window.removeEventListener("storage",storage);
    };
  },[board,cfg,enabled,clear]);

  const valid = enabled && state.cfg===cfg && state.result && sameOwner(cfg) && Date.now()<state.result.until ? state.result : null;
  React.useEffect(() => {
    if (!valid) return;
    const t=setTimeout(()=>{
      if (sameOwner(cfg)) setState({cfg,message:"국내 시세의 유효 기간이 지나 기존 화면으로 돌아왔습니다."});
      else clear();
    },Math.max(1,valid.until-Date.now()));
    return () => clearTimeout(t);
  },[cfg,valid,clear]);

  async function start(intent) {
    if (!enabled || operation.current || !sameOwner(cfg)) return;
    const controller=new AbortController();
    operation.current=controller;
    const active=()=>operation.current===controller && !controller.signal.aborted && sameOwner(cfg);
    const timer=setTimeout(()=>{
      if (active()) {
        controller.abort();
        operation.current=null;
        setState({cfg,message:views.owner_timeout});
      }
    },112_000);
    setState({cfg,busy:true,message:"본인 연결 확인 중"});
    try {
      const client=krOwnerClient({cfg,active,signal:controller.signal});
      const boundary=await client.identify();
      const devices=krOwnerDevices(window.crypto,window.indexedDB);
      if (intent==="enroll") {
        const device=await devices.enroll(boundary.ownerId,active);
        if (!active()) return;
        setState({cfg,registration:JSON.stringify({ device_public_jwk:device.publicJwk, device_key_sha256:device.keyId },null,2),
          message:"기기의 공개 등록 정보입니다. 개인키는 이 브라우저에 남습니다."});
        return;
      }
      const device=await devices.load(boundary.ownerId,active);
      if (!device) throw new Error("owner_device_unregistered");
      const result=await client.capture(boundary,device,()=>{
        if (active()) setState({cfg,busy:true,message:"국내 시세 수집과 결과 확인 중"});
      });
      if (active()) setState({cfg,result,message:"국내 두 지수 시세를 확인했습니다."});
    } catch (error) {
      if (active()) setState({cfg,message:views[error?.message] ?? "국내 시세를 안전하게 확인하지 못했습니다. 자동 재요청하지 않습니다."});
    } finally {
      clearTimeout(timer);
      if (operation.current===controller) operation.current=null;
    }
  }
  return {enabled, valid, state:enabled && state.cfg===cfg && sameOwner(cfg) ? state : {}, start, clear};
}

export function KrOwnerControls({owner}) {
  const ref=React.useRef(null);
  const [copy,done]=React.useState("");
  const {busy,message,registration}=owner.state;
  React.useEffect(()=>{done("");},[registration]);
  if (!owner.enabled) return null;
  async function copyPublic() {
    if (!registration) return;
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(registration);
      done("공개 등록 정보를 복사했습니다.");
    } catch {
      ref.current?.focus();
      ref.current?.select();
      done("선택된 공개 등록 정보를 복사하세요.");
    }
  }
  return <details className="heat-owner">
    <summary>본인 전용 · 국내 지수 시세</summary>
    <p>등록된 기기에서 직접 요청한 코스피 200·코스닥 150 데이터를 확인합니다. 미국 시세와 기존 새로 불러오기는 그대로입니다.</p>
    <div className="heat-owner-actions">
      <button type="button" onClick={()=>owner.start("fetch")} disabled={!!busy}>국내 시세 확인</button>
      <button type="button" onClick={()=>owner.start("enroll")} disabled={!!busy}>이 기기 등록 정보</button>
      {busy && <button type="button" onClick={owner.clear}>이 화면에서 확인 중지</button>}
    </div>
    {message && <p role="status">{message}</p>}
    {registration && <div>
      <label htmlFor="kr-owner-public-enrollment">공개 등록 정보</label>
      <textarea id="kr-owner-public-enrollment" readOnly value={registration} ref={ref} rows={4} />
      <button type="button" onClick={copyPublic}>공개 등록 정보 복사</button>
      <p>처음 한 번 이 공개 정보만 운영 설정에 등록합니다. 토큰·비밀번호를 추가하거나 보내지 마세요.</p>
      {copy && <p role="status">{copy}</p>}
    </div>}
  </details>;
}
