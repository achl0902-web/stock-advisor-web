// Pure cryptographic and immutable-run checks. This module does not make requests or store keys.
const ROOT = "https://api.github.com";
const REPO = "achl0902-web/stock-advisor";
const OWNER = "achl0902-web";
const WORKFLOW = ".github/workflows/kr-owner-heatmap.yml";
const DISPATCH = "/repos/" + REPO + "/actions/workflows/kr-owner-heatmap.yml/dispatches";
const RESULT = "/repos/" + REPO + "/contents/index-heatmap-kr.sealed.json?ref=owner-index-kr-sealed";
const KIND = "kr-owner-capsule-v1";
const TERM = "sa-kr-index-capsule-v1";
const DIGITS = /^[1-9][0-9]{0,19}$/;
const REQUEST = /^[a-f0-9]{32}$/;
const SHA40 = /^[a-f0-9]{40}$/;
const SHA64 = /^[a-f0-9]{64}$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const B64 = /^[A-Za-z0-9_-]+$/;
const BOUNDS = { kospi200: 200, kosdaq150: 150 };
const MAX_ENVELOPE = 700_000;
const MAX_WIRE = 512_000;
const META = ["repository", "owner_id", "workflow", "run_id", "head_sha", "request_id", "trade_date", "expires_at"];

function need(ok, reason) { if (!ok) throw new Error(reason); }
function shape(v, ks) {
  return v !== null && typeof v === "object" && !Array.isArray(v) &&
    ks.length === Object.keys(v).length && ks.every(k => Object.hasOwn(v, k));
}
function matches(re, v) { return typeof v === "string" && re.test(v); }
function bytes(v) { return v instanceof Uint8Array; }
function text(v) { return new TextDecoder("utf-8", { fatal: true }).decode(v); }
const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
function decode(s, max) {
  need(matches(B64,s) && s.length <= Math.ceil(max * 4 / 3), "ciphertext_size");
  const raw = atob(s.replaceAll("-", "+").replaceAll("_", "/"));
  const canonical = btoa(raw).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  need(canonical === s && raw.length <= max, "ciphertext_encoding");
  return Uint8Array.from(raw, ch => ch.charCodeAt(0));
}
function aad(m) {
  return new TextEncoder().encode(JSON.stringify([KIND, m.repository, m.owner_id, m.workflow, m.run_id,
    m.head_sha, m.request_id, m.trade_date, m.expires_at]));
}

function ownerView(boundary) {
  // In the real app this is an observation of the EXISTING authenticated owner
  // session, not a privilege grant or fallback to browser localStorage flags.
  return boundary?.verifiedExistingOwner === true && boundary?.isFamily === false &&
    boundary?.isShare === false && boundary?.privateRepo === true &&
    boundary?.repository === REPO && matches(DIGITS, boundary?.ownerId);
}

export function routeOwnerResult(boundary) {
  return ownerView(boundary) ? { url: ROOT + RESULT, method: "GET",
    accept: "application/vnd.github.raw+json", cache: "no-store", redirect: "error" } : null;
}

export async function makeOwnerChallenge(crypto, boundary) {
  need(ownerView(boundary), "owner_only");
  // WebCrypto permits exporting the public key and keeps the private key
  // nonextractable. The private handle must stay local to this visit.
  const pair = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, false, ["encrypt", "decrypt"]);
  need(pair.privateKey.extractable === false, "extractable_private_key");
  const { kty, n, e } = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const id = hex(crypto.getRandomValues(new Uint8Array(16)));
  const intended = { ref: "main", inputs: { request_id: id, public_jwk: JSON.stringify({ kty, n, e }) } };
  return { id, privateKey: pair.privateKey, dispatch: { url: ROOT + DISPATCH, method: "POST", body: intended,
    cache: "no-store", redirect: "error" }, result: routeOwnerResult(boundary) };
}

function checkRunReceipt(trusted, boundary, request) {
  // Caller must independently observe trusted GitHub runner provenance and
  // digest, not manufacture either from the ciphertext or dispatch inputs.
  need(shape(trusted, ["verifiedFromTrustedRun", "envelopeSha256", "repository", "workflow",
    "headBranch", "headSha", "actor", "actorId", "event", "attempt", "runId","conclusion","requestId"])
    && trusted.verifiedFromTrustedRun === true && trusted.repository === REPO && trusted.workflow === WORKFLOW
    && trusted.headBranch === "main" && matches(SHA40,trusted.headSha) && trusted.actor === OWNER
    && trusted.actorId === boundary.ownerId && trusted.event === "workflow_dispatch" && trusted.attempt === 1
    && matches(DIGITS,trusted.runId) && trusted.conclusion === "success" && trusted.requestId === request.id
    && matches(SHA64,trusted.envelopeSha256), "unverified_runner_receipt");
}

function checkPayload(wire, expiration, d) {
  need(shape(wire, ["schema", "indexes"]) && wire.schema === 2
    && shape(wire.indexes, Object.keys(BOUNDS)), "not_kr_v2");
  for (const [key,n] of Object.entries(BOUNDS)) {
    const r=wire.indexes[key], c=r?.cohort;
    need(r?.id === key && r.market === "KR" && r.trade_date === d && r.eligible === n
      && r.excluded === 0 && Array.isArray(r.rows) && r.rows.length === n
      && r.quote_status === "observed_cohort" && r.return_basis === "undated_provider_reference"
      && r.previous_trade_date === null && r.weight_basis === "reference_cap" &&
      c?.source_as_of === null && c.source_delay_s === null && c.source_session === null
      && Number.isFinite(Date.parse(c.valid_until)) && Date.parse(c.valid_until) >= expiration, "not_complete_kr_cohort");
  }
}

export async function openOwnerResult(crypto, envelopeBytes, boundary, request, trusted, now) {
  need(ownerView(boundary), "owner_only");
  need(bytes(envelopeBytes) && envelopeBytes.byteLength > 0 && envelopeBytes.byteLength <= MAX_ENVELOPE
    && matches(REQUEST,request?.id) && !!request.privateKey && request.privateKey.extractable === false
    && Number.isFinite(now), "invalid_capsule");
  checkRunReceipt(trusted,boundary,request);
  const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", envelopeBytes)));
  need(digest === trusted.envelopeSha256,"capsule_digest_mismatch");
  const e = JSON.parse(text(envelopeBytes)), m = e?.meta;
  need(shape(e, ["kind","meta","iv","key","ciphertext"]) && e.kind === KIND && shape(m,META)
    && m.repository === REPO && m.workflow === WORKFLOW && m.owner_id === boundary.ownerId
    && m.run_id === trusted.runId && m.head_sha === trusted.headSha && m.request_id === request.id
    && matches(DAY,m.trade_date) && matches(UTC,m.expires_at), "capsule_outside_request");
  const due = Date.parse(m.expires_at);
  need(Number.isFinite(due) && new Date(due).toISOString() === m.expires_at && now < due, "expired_capsule");
  const iv=decode(e.iv,12), wk=decode(e.key,256), ct=decode(e.ciphertext,MAX_WIRE+16);
  need(iv.byteLength === 12 && wk.byteLength === 256 && ct.byteLength > 16, "ciphertext_size");
  const rawKey = new Uint8Array(await crypto.subtle.decrypt({ name: "RSA-OAEP", label: new TextEncoder().encode(TERM) }, request.privateKey, wk));
  need(rawKey.byteLength === 32, "cipher_key");
  let key;
  try { key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]); }
  finally { rawKey.fill(0); }
  const data = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv,
    additionalData: aad(m), tagLength: 128 }, key, ct));
  try {
    const result = JSON.parse(text(data));
    checkPayload(result,due,m.trade_date);
    return { wire:result, expiresAt:due }; // the caller still validates the wire and clamps its lifetime
  } finally { data.fill(0); }
}

const RUN_ACTOR_PATH = "/repos/" + REPO + "/actions/runs/";
const API_VERSION = "2026-03-10";
const JOB = "kr-owner-capture-and-seal";
const PROOF = /^KR-CIPHERTEXT-V1 ([a-f0-9]{32}) ([a-f0-9]{64})$/;
function id(v) {
  if (Number.isSafeInteger(v) && v > 0) return String(v);
  return matches(DIGITS,v) ? v : null;
}
function octetsBase64url(v) {
  return btoa(String.fromCharCode(...v)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}
// GitHub 2026-03-10 documented trusted reply gives workflow_run_id. No
// guess, list/rank/search, or arbitrary follow-up URL if it returns no ID.
export function routeRunProof(boundary, status, trustedDispatchReply) {
  const runId=id(trustedDispatchReply?.workflow_run_id), relative=RUN_ACTOR_PATH+runId;
  if (!ownerView(boundary) || status!==200 || !runId || trustedDispatchReply?.run_url!==ROOT+relative) return null;
  const shared={method:"GET",accept:"application/vnd.github+json",apiVersion:API_VERSION,cache:"no-store",redirect:"error"};
  return {runId,run:{url:ROOT+relative,...shared},jobs:{url:ROOT+relative+"/attempts/1/jobs",...shared}};
}

// Only feed real authenticated GitHub API data obtained through the fixed
// route and known production head/definition. No payload-supplied digest.
export function verifyRunProof(boundary, request, routes, run, jobs, expected) {
  if (!ownerView(boundary) || !matches(REQUEST,request?.id) || !matches(DIGITS,routes?.runId)
      || !matches(SHA40,expected?.mainHead) || !id(expected?.workflowId)) return null;
  const runPath=RUN_ACTOR_PATH+routes.runId;
  if (routes.run?.url!==ROOT+runPath || routes.jobs?.url!==ROOT+runPath+"/attempts/1/jobs"
      || id(run?.id)!==routes.runId || id(run?.workflow_id)!==id(expected.workflowId)
      || ![WORKFLOW, WORKFLOW+"@main", WORKFLOW+"@refs/heads/main"].includes(run?.path)
      || run?.repository?.full_name!==REPO || run?.repository?.private!==true
      || id(run?.repository?.owner?.id)!==boundary.ownerId || run?.event!=="workflow_dispatch"
      || run?.run_attempt!==1 || run?.head_branch!=="main" || run?.head_sha!==expected.mainHead
      || run?.actor?.login!==OWNER || id(run?.actor?.id)!==boundary.ownerId
      || run?.triggering_actor?.login!==OWNER || id(run?.triggering_actor?.id)!==boundary.ownerId
      || run?.status!=="completed" || run?.conclusion!=="success" || run?.display_title!=="Owner KR "+request.id
      || jobs?.total_count!==1 || !Array.isArray(jobs?.jobs) || jobs.jobs.length!==1) return null;
  const job=jobs.jobs[0];
  if (job?.name!==JOB || id(job?.run_id)!==routes.runId || job?.head_sha!==expected.mainHead
      || job?.status!=="completed" || job?.conclusion!=="success" || !Array.isArray(job?.steps)
      || job.steps.length<1 || job.steps.length>40) return null;
  const proof=job.steps.filter(step => matches(PROOF,step?.name));
  if (proof.length!==1 || proof[0].status!=="completed" || proof[0].conclusion!=="success") return null;
  const [, nonce, digest]=PROOF.exec(proof[0].name);
  if (nonce!==request.id) return null;
  return {verifiedFromTrustedRun:true,envelopeSha256:digest,repository:REPO,workflow:WORKFLOW,
    headBranch:"main",headSha:expected.mainHead,actor:OWNER,actorId:boundary.ownerId,
    event:"workflow_dispatch",attempt:1,runId:routes.runId,conclusion:"success",requestId:request.id};
}

export async function signRegisteredChallenge(crypto, ownerPrivateSigningKey, deviceKeyId, headSha, request, issuedAt) {
  // Owner device key is local/nonextractable and has already been independently
  // enrolled. No enrollment, storage, or browser token handling here.
  need(ownerPrivateSigningKey?.extractable===false && matches(SHA64,deviceKeyId) && matches(SHA40,headSha) &&
    matches(REQUEST,request?.id) && matches(UTC,issuedAt) && request?.dispatch?.url===ROOT+DISPATCH &&
    request?.dispatch?.body?.ref==="main" && request?.dispatch?.body?.inputs?.request_id===request.id,
    "device_not_bound");
  const { kty,n,e }=JSON.parse(request.dispatch.body.inputs.public_jwk);
  need(kty==="RSA" && e==="AQAB" && matches(B64,n) && n.length===342,"invalid_public_key");
  const msg=new TextEncoder().encode(JSON.stringify(["kr-owner-request-v1",REPO,WORKFLOW,headSha,request.id,
    issuedAt,deviceKeyId,kty,n,e]));
  const s=new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},ownerPrivateSigningKey,msg));
  need(s.byteLength===64,"device_signature");
  return { ...request.dispatch, apiVersion: API_VERSION, body:{ref:"main",inputs:{...request.dispatch.body.inputs,
    issued_at:issuedAt,device_key_id:deviceKeyId,signature:octetsBase64url(s)}} };
}
