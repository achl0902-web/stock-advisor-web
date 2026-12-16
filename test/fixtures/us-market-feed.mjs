// Synthetic-only full US cohort; never published or fetched from a provider.
export const US_WHEN="2026-12-16T15:00:01Z";
export function usMarketFixture(){
  const indexes={};
  for(const [id,label,nums] of [
    ["sp500","S&P 500",Array.from({length:503},(_,i)=>i)],
    ["nasdaq100","나스닥 100",[...Array.from({length:86},(_,i)=>i),...Array.from({length:15},(_,i)=>503+i)]],
  ]){
    const counts={up:0,flat:0,down:0};
    const rows=nums.map(i=>{
      const sym="SIM"+i,change=[-1,0,2][i%3];
      counts[change>0?"up":change<0?"down":"flat"]++;
      return {id:"US/XNAS/"+sym+"/USD",sym,listing:"XNAS",market:"US",name:"합성 "+sym,
        sector:"합성 업종",sector_group:null,quote:{change_pct:change,weight:1}};
    });
    const origin=(provider,part)=>({provider,source_url:"https://example.com/"+part,effective_date:"2026-12-15"});
    indexes[id]={id,label,market:"US",trade_date:"2026-12-16",previous_trade_date:null,
      provider:"KIS",source_url:"https://apiportal.koreainvestment.com/apiservice",
      cohort:{received_from:"2026-12-16T14:50:15Z",received_to:"2026-12-16T15:00:00Z",
        source_as_of:null,source_delay_s:null,source_session:null,valid_until:"2026-12-16T15:05:00Z"},
      quote_status:"observed_cohort",return_basis:"undated_provider_reference",
      membership:{...origin("합성 구성","roster"),completeness:"verified",instrument_count:rows.length},
      classification:{...origin("합성 분류","classification"),taxonomy:"합성"},
      capitalization:null,weight_basis:"equal_cell",counts,eligible:rows.length,excluded:0,rows,
      sector_summary:[{sector:"합성 업종",sector_group:null,eligible:rows.length,excluded:0,counts,
        change_pct:rows.reduce((s,r)=>s+r.quote.change_pct,0)/rows.length}]};
  }
  return {schema:2,indexes};
}
