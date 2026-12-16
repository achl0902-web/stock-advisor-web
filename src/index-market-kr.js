import { INDEX_VIEW_BYTES, verifiedIndexRows } from "./index-board-wire.js";

const owner = "achl0902-web", repoName = "stock-advisor";
export const KR_MARKET_REPO = owner + "/" + repoName;
export const KR_MARKET_BRANCH = "market-index-kr";
const base = "/repos/" + KR_MARKET_REPO, size = { kospi200:200, kosdaq150:150 };
const fixedFields = new Set([
  "id","label","market","trade_date","previous_trade_date","provider","source_url","cohort","quote_status",
  "return_basis","membership","classification","capitalization","weight_basis","counts","eligible","excluded",
  "rows","sector_summary","grouping","group_summary","investment_taxonomy","investment_group_summary","investment_industry_summary",
]);
const forbidden = /(?:^|[_-])(?:accounts?|holdings|portfolio|orders?|balances?|cash|quantity|positions?|ledger|settings|tokens?|passwords?|secrets?|credentials?|authorization|api[_-]?key)(?:$|[_-])/i;
const rawFields = new Set(["last","reference","vendor_symbol","issuer_id","market_cap_krw"]);
const isText = x => typeof x === "string";

export function krMarketConfig(cfg) {
  return isText(cfg?.token) && !!cfg.token.trim() && isText(cfg.owner) && isText(cfg.repo)
    && cfg.owner.toLowerCase()===owner && cfg.repo.toLowerCase()===repoName;
}

async function readBoundedMarketText(response) {
  const n = response.headers.get("content-length");
  if (n !== null && (!Number.isSafeInteger(Number(n)) || Number(n)<0 || Number(n)>INDEX_VIEW_BYTES)) return null;
  if (!response.body?.getReader) return null;
  const reader=response.body.getReader(), data=new Uint8Array(INDEX_VIEW_BYTES);
  let bytes=0;
  try {
    for (;;) {
      const part=await reader.read();
      if (part.done) break;
      if (bytes+part.value.byteLength>INDEX_VIEW_BYTES) { await reader.cancel(); return null; }
      data.set(part.value,bytes);
      bytes+=part.value.byteLength;
    }
    return new TextDecoder("utf-8",{fatal:true}).decode(data.subarray(0,bytes));
  } finally { reader.releaseLock(); }
}

function isMarketData(wire) {
  if (wire?.schema!==2 || Object.keys(wire).length!==2 || !wire.indexes || Object.keys(wire.indexes).length!==2
      || !Object.keys(size).every(id=>Object.hasOwn(wire.indexes,id))) return false;
  if (!Object.entries(wire.indexes).every(([id,row])=>row?.market==="KR" && row.id===id &&
      row.membership?.instrument_count===size[id] && row.eligible===size[id] && row.excluded===0
      && row.quote_status==="observed_cohort" && Object.keys(row).every(k=>fixedFields.has(k)))) return false;
  const todo=[wire];
  while (todo.length) {
    const item=todo.pop();
    if (!item || typeof item!=="object") continue;
    for (const [key,value] of Object.entries(item)) {
      if (forbidden.test(key) || rawFields.has(key) || ["__proto__","constructor","prototype"].includes(key)) return false;
      if (value && typeof value==="object") todo.push(value);
    }
  }
  return true;
}

export function verifiedKrMarketRows(wire, now, history) {
  if (!isMarketData(wire)) return [];
  const rows=verifiedIndexRows(wire,"KR",now,history,true);
  if (rows.length!==2 || rows.some(r=>r.point.market!=="KR" || r.point.total!==size[r.id])) return [];
  const [a,b]=rows.map(r=>r.point);
  // Production family/owner delivery is receipt-only. A separately proven
  // final close is not interchangeable with this short-lived capture profile.
  if (a.returnBasis!=="undated_provider_reference" || a.previous!==null || a.sourceAt!==null
      || a.sourceSession!==null || a.delay!==null || a.to-a.from>20_000 || a.until-a.from>120_000) return [];
  const shared=["date","previous","from","to","until","returnBasis","sourceAt","sourceSession","delay"];
  return shared.every(k=>a[k]===b[k]) ? rows : [];
}

// The only network path is read-only on the existing authenticated GitHub
// origin. Neither the regular board branch nor its refresh workflow is used.
export async function readKrMarketIndex(cfg, active, signal, fetcher=globalThis.fetch) {
  const check=()=>krMarketConfig(cfg) && !signal.aborted && active();
  if (!check()) return null;
  async function read(path, raw=false) {
    if (!check()) return null;
    const r=await fetcher("https://api.github.com"+base+path,{
      method:"GET",credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",redirect:"error",signal,
      headers:{Authorization:"Bearer "+cfg.token,Accept:raw?"application/vnd.github.raw+json":"application/vnd.github+json"},
    });
    if (!check() || r.status!==200) return null;
    const value=raw ? await readBoundedMarketText(r) : await r.json();
    return check() ? value : null;
  }
  try {
    const repo=await read("");
    if (repo?.private!==true || repo.visibility!=="private" || repo.full_name?.toLowerCase?.()!==KR_MARKET_REPO) return null;
    const head=await read("/branches/"+KR_MARKET_BRANCH);
    const sha=head?.commit?.sha;
    if (head?.name!==KR_MARKET_BRANCH || !isText(sha) || !/^[a-f0-9]{40}$/.test(sha)) return null;
    const wire=await read("/contents/index-heatmap-kr.json?ref="+sha,true);
    return wire===null ? null : JSON.parse(wire);
  } catch { return null; }
}
