// Presentation only: true rail coordinates do not move to resolve label collisions.
export function spreadPriceLabels(levels, span, gap = 26) {
  const rows = levels.map((row,index) => ({...row,index})).sort((a,b)=>a.y-b.y || a.index-b.index);
  const blocks=[];
  rows.forEach((row,index)=>{
    blocks.push({from:index,to:index,sum:row.y-index*gap,count:1});
    while(blocks.length>1){
      const b=blocks.at(-1), a=blocks.at(-2);
      if(a.sum/a.count<=b.sum/b.count) break;
      a.to=b.to; a.sum+=b.sum; a.count+=b.count; blocks.pop();
    }
  });
  const limit=Math.max(0,span-(rows.length-1)*gap);
  for(const block of blocks){
    const origin=Math.max(0,Math.min(limit,block.sum/block.count));
    for(let i=block.from;i<=block.to;i++) rows[i].labelY=origin+i*gap;
  }
  let group=0;
  rows.forEach((row,i)=>{
    const prev=rows[i-1];
    const displaced=Math.abs(row.y-row.labelY)>.01 || (!!prev && Math.abs(prev.y-prev.labelY)>.01);
    if(prev && row.y-prev.y>=gap-.01 && (row.labelY-prev.labelY>gap+.01 || !displaced)) group++;
    row.group=group;
  });
  return rows;
}
const ISO_DAY=/^\d{4}-\d{2}-\d{2}$/;
const TIMED=/^\d{4}-\d{2}-\d{2}T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;
const priceDay=value=>typeof value==="string" && ISO_DAY.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0,10)===value ? value : null;
const quoteTime=value=>typeof value==="string" && TIMED.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
const sourceText=value=>typeof value==="string" && value.trim() ? value.trim() : "출처 미표기";
const days = new Map();
function observedDay(now,country){
  const zone=({US:"America/New_York",KR:"Asia/Seoul",JP:"Asia/Tokyo"})[country]??"UTC";
  if(!days.has(zone)) days.set(zone,new Intl.DateTimeFormat("en",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}));
  const parts=days.get(zone).formatToParts(now);
  return ["year","month","day"].map(type=>parts.find(x=>x.type===type)?.value).join("-");
}
export function selectedQuoteDetail(item,stale,now=Date.now()){
  const raw=item.watch??item.macro??item.heat;
  const date=priceDay(raw?.date);
  const future=!!date && date>observedDay(now,item.country);
  const extended=item.extended, session=extended?.session, at=quoteTime(extended?.asof);
  const closeDate=priceDay(extended?.close_date), baseAt=quoteTime(raw?.quote_asof);
  const eligible=["pre","post","after","overnight"].includes(session) && at && Date.parse(at)<=now &&
    Number.isFinite(extended?.last) && extended.last>0;
  const base=Number.isFinite(item.last) && item.last>0;
  const matchedClose=eligible && !!date && !future && closeDate===date;
  // Same-day alone is not proof that the selected baseline is the close used by the
  // extended feed. Confirm the published rounded percent; never synthesize a replacement.
  const comparable=matchedClose && base && Number.isFinite(extended.vs_close_pct) &&
    Math.abs((extended.last/item.last-1)*100-extended.vs_close_pct) <= .005001;
  // Existing selected US watch quote can accompany an explicitly dated close
  // comparison. An explicit non-close session always overrides that convention.
  const regularBasis=!!date && !future && (raw?.session==="regular_close" ||
    (comparable && item.country==="US" && !!item.watch && raw.session==null));
  return {
    date,
    label:stale?"이전 관측 가격":future?"가격일 확인 필요":base && regularBasis?"정규장 종가":"기준 시세",
    source:sourceText(raw?.source),
    at:baseAt && !future && Date.parse(baseAt)<=now ? baseAt : null,
    layer:eligible?{session,at,last:extended.last,source:sourceText(extended.source),closeDate,
      change:!stale && regularBasis && comparable ?
        extended.vs_close_pct : null}:null,
  };
}
