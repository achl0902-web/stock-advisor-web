import { makeOwnerChallenge, openOwnerResult, routeRunProof, signRegisteredChallenge, verifyRunProof } from "./kr-owner-capsule.js";
import { verifiedIndexRows } from "./index-board-wire.js";

const API = "https://api.github.com";
const VERSION = "2026-03-10";
const OWNER = "achl0902-web";
const REPO = OWNER + "/stock-advisor";
const BASE = "/repos/" + REPO;
const WORKFLOW = ".github/workflows/kr-owner-heatmap.yml";
const WORK = BASE + "/actions/workflows/kr-owner-heatmap.yml";
const RESULT = BASE + "/contents/index-heatmap-kr.sealed.json?ref=owner-index-kr-sealed";
const RUN = /^\/repos\/achl0902-web\/stock-advisor\/actions\/runs\/[1-9][0-9]{0,19}(?:\/attempts\/1\/jobs)?$/;
const PIN = /^\/repos\/achl0902-web\/stock-advisor\/contents\/config\/kr_owner_heatmap\.json\?ref=[a-f0-9]{40}$/;
const PIN_KEYS = ["schema","enabled","device_public_jwk","device_key_sha256","approved_input_trade_date","approved_input_sha256"];
const hex64 = v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const SAFE_READ = new Set(["/user", BASE, BASE+"/branches/main", WORK, RESULT]);
const oid = x => Number.isSafeInteger(x) && x > 0 ? String(x) : typeof x === "string" && /^[1-9][0-9]{0,19}$/.test(x) ? x : null;
const safeSha = x => typeof x === "string" && /^[a-f0-9]{40}$/.test(x);
const assert = (condition, code) => { if (!condition) throw new Error(code); };

function seoulClock(at) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone:"Asia/Seoul", year:"numeric", month:"2-digit",
    day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(at);
  const part = k => f.find(p => p.type === k)?.value;
  return {date:[part("year"),part("month"),part("day")].join("-"),minute:60*Number(part("hour"))+Number(part("minute"))};
}
function checkPin(pin, device, date) {
  assert(pin && typeof pin==="object" && !Array.isArray(pin) && Object.keys(pin).length===PIN_KEYS.length
    && PIN_KEYS.every(k=>Object.hasOwn(pin,k)) && pin.schema===1 && pin.enabled===true, "owner_not_enabled");
  const pub=pin.device_public_jwk;
  assert(hex64(device?.keyId) && pin.device_key_sha256===device.keyId
    && pub && Object.keys(pub).length===4 && ["kty","crv","x","y"].every(k=>pub[k]===device.publicJwk?.[k]), "owner_device_unregistered");
  assert(pin.approved_input_trade_date===date && hex64(pin.approved_input_sha256), "owner_input_unapproved");
}

export function krOwnerConfig(cfg) {
  return !cfg?.share && typeof cfg?.token === "string" && !!cfg.token && cfg.owner?.toLowerCase?.() === OWNER
    && cfg.repo?.toLowerCase?.() === "stock-advisor";
}

async function bounded(response, limit) {
  const length = response.headers.get("content-length");
  if (length !== null) assert(Number.isSafeInteger(Number(length)) && Number(length) <= limit, "owner_size");
  assert(response.body, "owner_invalid");
  const reader = response.body.getReader(), parts = [];
  let total = 0;
  try {
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      total += r.value.byteLength;
      if (total > limit) { await reader.cancel(); throw new Error("owner_size"); }
      parts.push(r.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  return bytes;
}

function sleep(ms, signal) {
  return new Promise((resolve,reject) => {
    if (signal.aborted) { reject(new DOMException("Owner view inactive","AbortError")); return; }
    const stop=()=>{clearTimeout(timer); reject(new DOMException("Owner view inactive","AbortError"));};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",stop); resolve();},ms);
    signal.addEventListener("abort",stop,{once:true});
  });
}

// No general-purpose token forwarding. The only mutation is a deliberately
// signed action to this exact workflow, through the existing authenticated origin.
export function krOwnerClient({ cfg, active, signal, crypto = globalThis.crypto, fetch = globalThis.fetch,
  wait = sleep, now = Date.now }) {
  assert(krOwnerConfig(cfg), "owner_only");
  const token = cfg.token;
  function check() {
    if (signal.aborted || !active()) throw new DOMException("Owner view inactive", "AbortError");
  }
  async function req(path, body) {
    check();
    assert(body === undefined ? (SAFE_READ.has(path) || RUN.test(path) || PIN.test(path)) : path === WORK + "/dispatches", "owner_route");
    const sealed = path === RESULT, raw = sealed || PIN.test(path);
    const response = await fetch(API+path, {
      method:body===undefined ? "GET" : "POST",
      redirect:"error", cache:"no-store", credentials:"omit", referrerPolicy:"no-referrer", signal,
      headers:{ Authorization:"Bearer "+token, "X-GitHub-Api-Version":VERSION,
        Accept:raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        ...(body===undefined ? {} : {"Content-Type":"application/json"}) },
      ...(body===undefined ? {} : {body:JSON.stringify(body)}),
    });
    check();
    if (response.status === 401 || response.status === 403) throw new Error("owner_permission");
    if (response.status === 404) throw new Error("owner_unavailable");
    assert(response.status === 200, body===undefined ? "owner_invalid" : "owner_dispatch_unknown");
    const bytes = await bounded(response,sealed ? 700_000 : raw ? 8_192 : 262_144);
    check();
    return sealed ? bytes : JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  }
  async function identify() {
    const [actor,repo] = await Promise.all([req("/user"),req(BASE)]);
    const ownerId=oid(actor?.id);
    assert(ownerId && actor?.login===OWNER && repo?.full_name===REPO && repo?.private===true
      && repo?.visibility==="private" && repo?.owner?.login===OWNER && oid(repo.owner.id)===ownerId, "owner_only");
    return { verifiedExistingOwner:true, isFamily:false, isShare:false, privateRepo:true, repository:REPO, ownerId };
  }
  async function capture(boundary, device, progress = () => {}) {
    const clock=seoulClock(now());
    assert(clock.minute>=9*60 && clock.minute<15*60+30,"owner_outside_session");
    const branch=await req(BASE + "/branches/main");
    const mainHead=branch?.commit?.sha;
    assert(branch?.name==="main" && safeSha(mainHead), "owner_unavailable");
    const pin=await req(BASE+"/contents/config/kr_owner_heatmap.json?ref="+mainHead);
    checkPin(pin,device,clock.date);
    const workflow=await req(WORK);
    const expected={mainHead,workflowId:workflow?.id};
    assert(oid(expected.workflowId) && workflow.path===WORKFLOW && workflow.state==="active", "owner_unavailable");
    const challenge=await makeOwnerChallenge(crypto,boundary);
    check();
    const signed=await signRegisteredChallenge(crypto,device?.key,device?.keyId,expected.mainHead,challenge,new Date(now()).toISOString());
    check();
    const receipt=await req(WORK+"/dispatches",signed.body); // no retries, including ambiguous transport failures
    const routes=routeRunProof(boundary,200,receipt);
    assert(routes, "owner_dispatch_unknown");
    progress();
    const after=now();
    let proof=null;
    for (const ms of [0, 1500, 2500, ...Array(18).fill(5000)]) {
      if (ms) await wait(ms,signal);
      check();
      if (now()-after>95_000) break;
      const run=await req(new URL(routes.run.url).pathname);
      assert(oid(run?.id)===routes.runId, "owner_invalid");
      if (run.status==="completed") {
        assert(run.conclusion==="success", "owner_run_failed");
        const jobs=await req(new URL(routes.jobs.url).pathname);
        proof=verifyRunProof(boundary,challenge,routes,run,jobs,expected);
        assert(proof,"owner_invalid");
        break;
      }
      assert(["queued","in_progress","waiting","pending","requested"].includes(run.status),"owner_invalid");
    }
    assert(proof,"owner_timeout");
    const envelope=await req(RESULT);
    const sealed=await openOwnerResult(crypto,envelope,boundary,challenge,proof,now());
    check();
    const acceptedAt=now();
    assert(acceptedAt < sealed.expiresAt,"owner_invalid");
    const validated=verifiedIndexRows(sealed.wire,"KR",acceptedAt,new Map(),true);
    assert(validated.length===2 && validated.every(row=>row.point.measured && row.point.market==="KR"),"owner_invalid");
    const points=Object.fromEntries(validated.map(row=>[row.id,row.point]));
    return {points, until:Math.min(sealed.expiresAt,...validated.map(row=>row.until))};
  }
  return { identify, capture };
}
