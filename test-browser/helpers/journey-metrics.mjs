// Context-owned counters survive full-document navigation. No silent zero fallback.
export async function attachJourneyMetrics(context, row, origin) {
  const cost={clicks:0,keys:0,scrollPx:0,documents:0,transitions:0,backForwards:0};
  row.cost=cost;
  let lastUrl=null;
  await context.exposeBinding("__f3Metric",({frame,page},kind,value)=>{
    if(frame!==page.mainFrame())return;
    if(kind==="url"){
      if(lastUrl!==null&&lastUrl!==value)cost.transitions++;
      lastUrl=value;
    }else if(Object.hasOwn(cost,kind))cost[kind]+=value;
  });
  await context.addInitScript(expected=>{
    if(window!==window.top||location.origin!==expected)return;
    const emit=(kind,value)=>window.__f3Metric(kind,value);
    emit("documents",1);emit("url",location.href);
    if(performance.getEntriesByType("navigation")[0]?.type==="back_forward")emit("backForwards",1);
    let y=scrollY;
    addEventListener("click",()=>emit("clicks",1),true);
    addEventListener("keydown",()=>emit("keys",1),true);
    addEventListener("scroll",()=>{const next=scrollY;emit("scrollPx",Math.abs(next-y));y=next},{passive:true});
    addEventListener("hashchange",()=>emit("url",location.href));
    addEventListener("popstate",()=>emit("url",location.href));
  },origin);
  return async page=>{
    await page.evaluate(async()=>{if(window.__f3Metric)await window.__f3Metric("url",location.href)});
    if(!cost.documents)throw Error("journey metrics not initialized");
    return {...cost};
  };
}
