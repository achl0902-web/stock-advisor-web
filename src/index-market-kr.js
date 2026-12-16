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

function isMarketData(wire, market="KR", expected=size) {
  if (wire?.schema!==2 || Object.keys(wire).length!==2 || !wire.indexes || Object.keys(wire.indexes).length!==2
      || !Object.keys(expected).every(id=>Object.hasOwn(wire.indexes,id))) return false;
  if (!Object.entries(wire.indexes).every(([id,row])=>row?.market===market && row.id===id &&
      row.membership?.instrument_count===expected[id] && row.eligible===expected[id] && row.excluded===0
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

// One authorized Dec 16 after-close capture, not an exchange closing mark.
const afterContext = "after_regular_close";
const afterDay = "2026-12-16";
const regularCloseAt = "2026-12-16T06:30:00Z";
const afterCaptureEnd = Date.parse("2026-12-16T11:00:00Z");
const historicalViewEnd = "2026-12-17T00:00:00Z";
const closeMs = Date.parse(regularCloseAt), viewMs = Date.parse(historicalViewEnd);

export function verifiedKrMarketRows(wire, now, history) {
  if (!Number.isFinite(now) || !isMarketData(wire)) return [];
  const cohorts=Object.keys(size).map(id=>wire.indexes[id].cohort);
  const after=cohorts.some(c=>c && ["receipt_context","regular_close_at","view_until"].some(k=>Object.hasOwn(c,k)));
  if (after && (now>=viewMs || !cohorts.every(c=>c?.receipt_context===afterContext
      && c.regular_close_at===regularCloseAt && c.view_until===historicalViewEnd))) return [];

  // The writer must publish inside the original short validity window.
  // Validate that unmodified window independently of the later viewing time;
  // only this explicit snapshot can be displayed historically.
  const proofNow=after ? Math.min(now,Date.parse(cohorts[0].valid_until)-1) : now;
  if (!Number.isFinite(proofNow)) return [];
  const rows=verifiedIndexRows(wire,"KR",proofNow,history,true);
  if (rows.length!==2 || rows.some(r=>r.point.market!=="KR" || r.point.total!==size[r.id])) return [];
  const [a,b]=rows.map(r=>r.point);
  // Neither receipt profile gives a confirmed exchange closing price.
  if (a.returnBasis!=="undated_provider_reference" || a.previous!==null || a.sourceAt!==null
      || a.sourceSession!==null || a.delay!==null || a.to-a.from>20_000 || a.until-a.from>120_000) return [];
  const shared=["date","previous","from","to","until","returnBasis","sourceAt","sourceSession","delay"];
  if (!shared.every(k=>a[k]===b[k])) return [];
  if (!after) return a.date===afterDay && a.to>=closeMs ? [] : rows;
  if (a.date!==afterDay || a.from<=closeMs || a.until>afterCaptureEnd) return [];
  return rows.map(row=>({...row,viewUntil:viewMs,point:{...row.point,receiptContext:afterContext}}));
}

// The only network path is read-only on the existing authenticated GitHub
// origin. Neither the regular board branch nor its refresh workflow is used.
export const US_MARKET_BRANCH = "market-index-us";
const usSize = {sp500:503,nasdaq100:101};
export function usMarketConfig(cfg) {
  return krMarketConfig(cfg) && !cfg.share && !globalThis.window?.saFamily;
}
export function verifiedUsMarketRows(wire, now, history) {
  if (!Number.isFinite(now) || !isMarketData(wire,"US",usSize)) return [];
  const rows=verifiedIndexRows(wire,"US",now,history,true);
  if (rows.length!==2 || rows.some(r=>r.point.market!=="US" || r.point.total!==usSize[r.id])) return [];
  const [a,b]=rows.map(r=>r.point);
  if (a.returnBasis!=="undated_provider_reference" || a.previous!==null || a.sourceAt!==null
      || a.sourceSession!==null || a.delay!==null || a.to-a.from>900_000 || a.until-a.from>1_800_000) return [];
  const shared=["date","previous","from","to","until","returnBasis","sourceAt","sourceSession","delay"];
  if (!shared.every(k=>a[k]===b[k])) return [];
  const x=wire.indexes.sp500.rows, y=wire.indexes.nasdaq100.rows;
  const map=new Map(x.map(r=>[r.id,r]));
  const overlap=y.filter(r=>map.has(r.id));
  if (overlap.length!==86 || overlap.some(r=>r.quote?.change_pct!==map.get(r.id).quote?.change_pct
      || r.sym!==map.get(r.id).sym || r.listing!==map.get(r.id).listing)) return [];
  return rows;
}

export async function readKrMarketIndex(cfg, active, signal, fetcher=globalThis.fetch) {
  return readMarketIndex(cfg,active,signal,fetcher,"KR");
}
export async function readUsMarketIndex(cfg, active, signal, fetcher=globalThis.fetch) {
  return readMarketIndex(cfg,active,signal,fetcher,"US");
}
async function readMarketIndex(cfg, active, signal, fetcher, market) {
  const branch=market==="US"?US_MARKET_BRANCH:KR_MARKET_BRANCH;
  const file=market==="US"?"index-heatmap-us.json":"index-heatmap-kr.json";
  const check=()=>(market==="US"?usMarketConfig(cfg):krMarketConfig(cfg)) && !signal.aborted && active();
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
    const head=await read("/branches/"+branch);
    const sha=head?.commit?.sha;
    if (head?.name!==branch || !isText(sha) || !/^[a-f0-9]{40}$/.test(sha)) return null;
    const wire=await read("/contents/"+file+"?ref="+sha,true);
    return wire===null ? null : JSON.parse(wire);
  } catch { return null; }
}
