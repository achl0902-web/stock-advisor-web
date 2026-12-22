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
const quoteTime=value=>typeof value==="string" && TIMED.test(value) && priceDay(value.slice(0,10)) &&
  Number.isFinite(Date.parse(value)) ? value : null;
const sourceText=value=>typeof value==="string" && value.trim() ? value.trim() : "출처 미표기";
const days = new Map();
function observedDay(now,country){
  // 환율 일봉 날짜는 런던 기준이라 서머타임에는 UTC보다 한 시간 먼저 바뀐다.
  const zone=({US:"America/New_York",KR:"Asia/Seoul",JP:"Asia/Tokyo",CRYPTO:"Asia/Seoul"})[country]??"Europe/London";
  if(!days.has(zone)) days.set(zone,new Intl.DateTimeFormat("en",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}));
  const parts=days.get(zone).formatToParts(now);
  return ["year","month","day"].map(type=>parts.find(x=>x.type===type)?.value).join("-");
}
const EXTENDED_MAX_AGE = 20 * 60 * 1000;

// Market presentation only. Keep last-good observations visible, but no view
// can turn them into a current baseline or compare an unverified extended tick.
export function trustedQuote(item,snapshot,now=Date.now()){
  const raw=item.watch??item.macro??item.heat;
  const date=priceDay(raw?.date);
  const today=observedDay(now,item.country);
  const at=quoteTime(raw?.quote_asof);
  const stamp=at===null?null:Date.parse(at);
  const futureDate=!!date && date>today;
  const futureTime=stamp!==null && stamp>now;
  const badTime=raw?.quote_asof!=null && (!at || futureTime);
  const validSession=raw?.session==null || ["regular","regular_close"].includes(raw.session);
  const ids=[item.sym,item.watch?.code].filter(Boolean);
  const stale=!!(snapshot?.stale_quotes?.some(q=>ids.includes(q?.sym)) ||
    snapshot?.errors?.some(q=>ids.includes(q)) ||
    ids.some(id=>{
      const required=snapshot?.required_quotes?.[id], expiry=snapshot?.quote_valid_until?.[id];
      const due=Date.parse(expiry);
      return (required && (!priceDay(required) || !date || date<required)) ||
        ((required || expiry!=null) && (!Number.isFinite(due) || now>=due));
    }));
  const last=!futureDate && !futureTime && Number.isFinite(item.last) &&
    (item.kind==="macro" || item.last>0) ? item.last : null;
  const trusted=last!==null && !!date && !stale && !badTime && validSession;

  const extended=item.extended, session=extended?.session;
  const extAt=quoteTime(extended?.asof), extStamp=Date.parse(extAt);
  const age=now-extStamp;
  const closeDate=priceDay(extended?.close_date);
  const extendedUsWatch=item.country==="US" && !!item.watch;
  const eligible=extendedUsWatch && ["pre","post","after","overnight"].includes(session) &&
    age>=0 && age<EXTENDED_MAX_AGE && Number.isFinite(extended?.last) && extended.last>0;
  const extDay=eligible?observedDay(extStamp,"US"):null;
  // The producer is responsible for trading holidays, early closes and session
  // selection. Check inconsistent dates/times here without inventing a calendar.
  const chronological=!!closeDate && !!extDay && (session==="pre"?closeDate<extDay:
    session==="overnight"?closeDate<=extDay:closeDate===extDay) &&
    (stamp===null || stamp<=extStamp);
  const comparable=trusted && eligible && chronological && closeDate===date && raw?.in_progress!==true &&
    Number.isFinite(extended.vs_close_pct) && Math.abs((extended.last/last-1)*100-extended.vs_close_pct)<=.005001;
  // Older US watch payloads omit the regular-close label. Infer it only if
  // the producer's independently published close-date/percent match the price.
  const regularBasis=trusted && raw?.in_progress!==true &&
    (raw?.session==="regular_close" || (comparable && raw?.session==null));
  return {
    date, last, trusted, stale,
    label:futureDate?"가격일 확인 필요":badTime?"가격 시각 확인 필요":
      stale?"이전 관측 가격":!date?"가격일 미확인":regularBasis?"정규장 종가":"기준 시세",
    change:trusted && !item.changeUnavailable && Number.isFinite(item.chg) ? item.chg : null,
    source:sourceText(raw?.source),
    at:!badTime && !futureDate ? at : null,
    layer:eligible?{session,at:extAt,last:extended.last,source:sourceText(extended.source),closeDate,
      change:regularBasis && comparable ? extended.vs_close_pct : null}:null,
  };
}
