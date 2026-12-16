export const REGION = "/repos/achl0902-web/stock-advisor";
export const MOCK_HEAD = "7".repeat(40);
export const WHEN = "2026-12-16T03:00:01.000Z";
export const DUE = "2026-12-16T03:01:01.000Z";

export function krMarketFixture() {
  const w={schema:2,indexes:{}}, date=WHEN.slice(0,10);
  const note=(provider,segment)=>({provider,source_url:"https://example.invalid/"+segment,effective_date:"2026-12-15"});
  for (const [id,label,n,listing,first] of [["kospi200","코스피 200",200,"XKRX","9SYN01"],["kosdaq150","코스닥 150",150,"XKOS","9KQ001"]]) {
    const counts={up:0,flat:0,down:0};
    const rows=Array.from({length:n},(_,i)=>{
      const change=[-1,0,2][i%3];
      counts[change<0?"down":change>0?"up":"flat"]++;
      const sym=i===0?first:String(i+700000);
      return {id:"KR/"+listing+"/FICT"+i+"/KRW",sym,listing,market:"KR",name:"가상 종목 "+i,
        sector:i%2 ? "반도체 장비" : "전력 기기",sector_group:null,quote:{change_pct:change,weight:i+1},
        ...(i===0 ? {chart_ref:sym+(listing==="XKRX"?".KS":".KQ")} : {})};
    });
    w.indexes[id]={id,label,market:"KR",trade_date:date,previous_trade_date:null,provider:"합성 수신",
      source_url:"https://example.invalid/quotes",quote_status:"observed_cohort",return_basis:"undated_provider_reference",
      membership:{...note("합성 구성","roster"),completeness:"verified",instrument_count:n},
      classification:{...note("합성 업종","sector"),taxonomy:"가상 업종표"},
      capitalization:note("합성 시총","cap"),weight_basis:"reference_cap",counts,eligible:n,excluded:0,rows,
      cohort:{received_from:"2026-12-16T02:59:46.000Z",received_to:"2026-12-16T03:00:00.500Z",
        source_as_of:null,source_delay_s:null,source_session:null,valid_until:DUE}};
  }
  return w;
}


export function markUndatedReferenceCapitalization(wire) {
  for (const row of Object.values(wire.indexes)) {
    row.capitalization={provider:"KIS",source_url:"https://new.real.download.dws.co.kr/common/master/",
      effective_date:null,basis:"provider_reference_date_unknown",observed_at:"2026-12-16T02:59:40Z"};
  }
  return wire;
}


export const AFTER_VIEW_TIME = "2026-12-16T08:29:00Z";
export const AFTER_VIEW_END = "2026-12-17T00:00:00Z";

export function markAfterRegularClose(wire) {
  for (const row of Object.values(wire.indexes)) {
    Object.assign(row.cohort,{
      receipt_context:"after_regular_close", regular_close_at:"2026-12-16T06:30:00Z",
      received_from:"2026-12-16T08:15:00Z",received_to:"2026-12-16T08:15:12Z",
      valid_until:"2026-12-16T08:17:00Z",view_until:AFTER_VIEW_END,
    });
  }
  return wire;
}
