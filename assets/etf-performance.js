// Shared-date KRW performance; intentionally separate market return from holdings simulations.
export function validRows(report) {
  if(report?.schema !== 1 || report.currency !== "KRW" || report.basis !== "vendor_adjusted_market_close" || report.active !== "426020" || report.passive !== "360750") return [];
  const rows = (report.rows || []).filter(r=>Array.isArray(r) && /^\d{4}-\d{2}-\d{2}$/.test(r[0]) && Number.isFinite(r[1]) && Number.isFinite(r[2]) && r[1]>0 && r[2]>0);
  return rows.every((r,i)=>!i || r[0]>rows[i-1][0]) ? rows : [];
}
export function period(rows, from, to) {
  const selected = rows.filter(r=>r[0]>=from && r[0]<=to);
  if(selected.length<2) return null;
  const first=selected[0], last=selected.at(-1);
  const points=selected.map(r=>({date:r[0],a:100*(r[1]/first[1]-1),b:100*(r[2]/first[2]-1)}));
  const returns=selected.slice(1).map((r,i)=>[r[1]/selected[i][1]-1,r[2]/selected[i][2]-1]);
  const excess=returns.map(r=>r[0]-r[1]);
  const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
  const sd=x=>x.length>1?Math.sqrt(x.reduce((a,b)=>a+(b-mean(x))**2,0)/(x.length-1)):null;
  const mdd=k=>{let peak=selected[0][k],draw=0;for(const row of selected){peak=Math.max(peak,row[k]);draw=Math.min(draw,row[k]/peak-1);}return draw*100;};
  const vol=k=>{const s=sd(returns.map(r=>r[k]));return s==null?null:s*Math.sqrt(252)*100;};
  const down=returns.filter(r=>r[1]<0);
  const denom=down.reduce((a,r)=>a+r[1],0);
  const tracking=sd(excess);
  const a=points.at(-1).a,b=points.at(-1).b;
  return {first:first[0],last:last[0],points,a,b,excess:a-b,relative:100*((1+a/100)/(1+b/100)-1),
    mddA:mdd(1),mddB:mdd(2),volA:vol(0),volB:vol(1),ir:tracking>0?mean(excess)/tracking*Math.sqrt(252):null,
    downside:denom?100*down.reduce((s,r)=>s+r[0],0)/denom:null,days:returns.length};
}
export const signed=(v,unit="%")=>Number.isFinite(v)?(v>0?"+":"")+v.toFixed(2)+unit:"–";
export function chart(points) {
  const vals=points.flatMap(p=>[p.a,p.b]);const lo=Math.min(0,...vals),hi=Math.max(0,...vals),span=hi-lo||1;
  const W=600,H=220,left=55,right=588,top=12,bottom=188;
  const start=Date.parse(points[0].date),end=Date.parse(points.at(-1).date);
  const x=p=>left+(Date.parse(p.date)-start)/(end-start||1)*(right-left);
  const y=v=>bottom-(v-lo+span*.06)/(span*1.12)*(bottom-top);
  const path=k=>points.map((p,i)=>(i?"L":"M")+x(p).toFixed(1)+","+y(p[k]).toFixed(1)).join(" ");
  const ticks=[lo,(lo+hi)/2,hi];
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="선택 기간 TIME 실선과 TIGER 점선의 누적 수익률 비교">
    ${ticks.map(v=>`<line x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="50" y="${y(v)+4}" font-size="14" text-anchor="end" fill="var(--sub)">${v.toFixed(1)}%</text>`).join("")}
    <line x1="${left}" x2="${right}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line-strong)"/>
    <path d="${path("a")}" fill="none" stroke="var(--accent)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
    <path d="${path("b")}" fill="none" stroke="var(--down-ink)" stroke-width="2.5" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>
    <text x="${left}" y="211" font-size="14" fill="var(--sub)">${points[0].date}</text><text x="${right}" y="211" font-size="14" text-anchor="end" fill="var(--sub)">${points.at(-1).date}</text>
  </svg>`;
}
export function presetStart(end,days) {
  const d=new Date(end+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-days);return d.toISOString().slice(0,10);
}
