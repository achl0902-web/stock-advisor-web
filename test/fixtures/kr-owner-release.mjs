import { createHash, webcrypto } from "node:crypto";
export const OWNER_REPO = "achl0902-web/stock-advisor";
export const OWNER_BASE = "/repos/" + OWNER_REPO;
export const WORKFLOW = ".github/workflows/kr-owner-heatmap.yml";
export const HEAD = "f".repeat(40);
export const WHEN = "2026-12-16T03:00:01.000Z";
export const DUE = "2026-12-16T03:01:01.000Z";
export const RUN_ID = 3674;
export const sha = value => createHash("sha256").update(value).digest("hex");

export function fixtureKrOwner() {
  const w={schema:2,indexes:{}}, date=WHEN.slice(0,10);
  const source=(name,path)=>({provider:name,source_url:"https://example.invalid/"+path,effective_date:"2026-12-15"});
  for (const [id,label,n,listing,first] of [["kospi200","코스피 200",200,"XKRX","9SYN01"],["kosdaq150","코스닥 150",150,"XKOS","9KQ001"]]) {
    const counts={up:0,flat:0,down:0};
    const rows=Array.from({length:n},(_,i)=>{
      const change=[-1,0,2][i%3];
      counts[change<0?"down":change>0?"up":"flat"]++;
      const sym=i===0?first:String(i+700000);
      return { id:"KR/"+listing+"/FICT"+i+"/KRW", sym, listing, market:"KR", name:"가상 종목 "+i,
        sector:i%2 ? "반도체 장비" : "전력 기기", sector_group:null, quote:{change_pct:change,weight:i+1},
        ...(i===0 ? {chart_ref:sym+(listing==="XKRX"?".KS":".KQ")} : {}) };
    });
    w.indexes[id]={id,label,market:"KR",trade_date:date,previous_trade_date:null,provider:"합성 수신",
      source_url:"https://example.invalid/quotes",quote_status:"observed_cohort",return_basis:"undated_provider_reference",
      membership:{...source("합성 구성","roster"),completeness:"verified",instrument_count:n},
      classification:{...source("합성 업종","sector"),taxonomy:"가상 업종표"},
      capitalization:source("합성 시총","cap"),weight_basis:"reference_cap",counts,eligible:n,excluded:0,rows,
      cohort:{received_from:"2026-12-16T02:59:46.000Z",received_to:"2026-12-16T03:00:00.500Z",
        source_as_of:null,source_delay_s:null,source_session:null,valid_until:DUE}};
  }
  return w;
}
export async function mockOwnerCapsule(signed, enrollment, expiry = DUE) {
  const { request_id,public_jwk,device_key_id,signature,issued_at } = signed;
  const { publicJwk, pin } = enrollment;
  const p=JSON.parse(public_jwk), text=new TextEncoder();
  const signer=await webcrypto.subtle.importKey("jwk",publicJwk,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  const challenge=text.encode(JSON.stringify(["kr-owner-request-v1",OWNER_REPO,WORKFLOW,HEAD,request_id,
    issued_at,device_key_id,p.kty,p.n,p.e]));
  if (pin!==device_key_id || !await webcrypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},signer,
    Buffer.from(signature,"base64url"),challenge)) throw new Error("Unexpected unsigned synthetic action");
  const recipient=await webcrypto.subtle.importKey("jwk",p,{name:"RSA-OAEP",hash:"SHA-256"},false,["encrypt"]);
  const key=webcrypto.getRandomValues(new Uint8Array(32)), iv=webcrypto.getRandomValues(new Uint8Array(12));
  const aes=await webcrypto.subtle.importKey("raw",key,"AES-GCM",false,["encrypt"]);
  const m={repository:OWNER_REPO,owner_id:"1234",workflow:WORKFLOW,run_id:String(RUN_ID),head_sha:HEAD,
    request_id,trade_date:WHEN.slice(0,10),expires_at:expiry};
  const kind="kr-owner-capsule-v1";
  const aad=text.encode(JSON.stringify([kind,m.repository,m.owner_id,m.workflow,m.run_id,m.head_sha,m.request_id,m.trade_date,m.expires_at]));
  const encrypted=await webcrypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},aes,text.encode(JSON.stringify(fixtureKrOwner())));
  const wrapped=await webcrypto.subtle.encrypt({name:"RSA-OAEP",label:text.encode("sa-kr-index-capsule-v1")},recipient,key);
  const b64=x=>Buffer.from(x).toString("base64url");
  const envelope=JSON.stringify({kind,meta:m,iv:b64(iv),key:b64(wrapped),ciphertext:b64(encrypted)});
  return {envelope,digest:sha(envelope),request_id};
}
