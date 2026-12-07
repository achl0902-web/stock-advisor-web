// Browser-context counters, kept outside the page. Counts synthetic user-input events,
// not human effort. Touch-generated clicks are included in clicks; taps are reported separately.
export async function attachJourneyMetrics(context,row,origin) {
  const cost={clicks:0,taps:0,keys:0,scrollPx:0,documents:0,transitions:0,backForwards:0,popstateEvents:0,focusLosses:0,occludedFocuses:0};
  row.cost=cost;
  const seen=new Set(), totals=new Map();
  let lastUrl=null, pageCount=0;
  context.on("page",page=>{
    pageCount++;
    page.on("framenavigated",frame=>{
      if(frame!==page.mainFrame()||!frame.url().startsWith(origin+"/"))return;
      const url=frame.url();
      if(lastUrl!==null&&lastUrl!==url)cost.transitions++;
      lastUrl=url;
    });
  });
  await context.exposeBinding("__f3Metric",({frame,page},doc,seq,snapshot)=>{
    if(frame!==page.mainFrame())return;
    const prev=totals.get(doc);
    if(prev&&seq<=prev.seq)return;
    if(!seen.has(doc)){seen.add(doc);cost.documents++;}
    for(const k of Object.keys(snapshot))cost[k]+=snapshot[k]-(prev?.snapshot[k]||0);
    totals.set(doc,{seq,snapshot});
  });
  await context.addInitScript(expected=>{
    if(window!==window.top||location.origin!==expected)return;
    // Per-document cumulative snapshots avoid reordered async event messages losing counts.
    const doc=String(performance.timeOrigin)+":"+Math.random();
    let seq=0,y=scrollY,lastFocus=null;
    const counts={clicks:0,taps:0,keys:0,scrollPx:0,popstateEvents:0,focusLosses:0,occludedFocuses:0};
    const emit=()=>window.__f3Metric(doc,++seq,{...counts});
    const scroll=()=>{const next=scrollY;counts.scrollPx+=Math.abs(next-y);y=next;return emit()};
    window.__f3Flush=()=>scroll();
    emit();
    addEventListener("click",()=>{counts.clicks++;emit()},true);
    addEventListener("touchend",()=>{counts.taps++;emit()},{passive:true,capture:true});
    addEventListener("keydown",()=>{counts.keys++;emit()},true);
    addEventListener("scroll",scroll,{passive:true});
    addEventListener("popstate",()=>{counts.popstateEvents++;emit()});
    addEventListener("pagehide",scroll);
    addEventListener("focusin",event=>{
      lastFocus=event.target;
      const r=lastFocus.getBoundingClientRect(); let x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
      const slider=lastFocus.matches?.(".slider input[type=range]")&&lastFocus.closest(".slider");
      if(slider){const t=slider.querySelector(".slider-track").getBoundingClientRect();x=t.left+t.width*(+lastFocus.value-+lastFocus.min)/Math.max(1,+lastFocus.max-+lastFocus.min);y=t.top+t.height/2;}
      if(r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight){
        const h=document.elementFromPoint(x,y);
        if(h&&h!==lastFocus&&!lastFocus.contains(h)&&!h.contains(lastFocus)&&!(slider&&slider.contains(h))){counts.occludedFocuses++;emit()}
      }
    },true);
    new MutationObserver(()=>{
      if(lastFocus&&!lastFocus.isConnected&&document.activeElement===document.body){counts.focusLosses++;lastFocus=null;emit()}
    }).observe(document,{childList:true,subtree:true});
  },origin);
  return async page=>{
    const ok=await page.evaluate(async()=>{if(!window.__f3Flush)return false;await window.__f3Flush();return true});
    if(!ok||!cost.documents||pageCount!==1)throw Error("journey metric evidence incomplete");
    return {...cost};
  };
}
// Count explicit traversal requested by the journey, including same-document history.
export async function measuredBack(page,row){await page.goBack();row.cost.backForwards++}
export async function initialTarget(locator){
  if(await locator.count()!==1)return {status:"UNAVAILABLE"};
  return locator.evaluate(e=>{
    const r=e.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2,h=document.elementFromPoint(x,y);
    return {status:"MEASURED",inViewport:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth,hit:!!h&&(h===e||e.contains(h)),rect:[r.x,r.y,r.width,r.height]};
  });
}
export async function rangeTarget(locator){
  return locator.evaluate(e=>{
    const box=e.closest(".slider"),track=box.querySelector(".slider-track").getBoundingClientRect(),r=e.getBoundingClientRect();
    const x=track.left+(track.right-track.left)*(+e.value-+e.min)/Math.max(1,+e.max-+e.min),y=track.top+track.height/2;
    const h=document.elementFromPoint(x,y);
    return {x,y,inViewport:x>=0&&x<innerWidth&&y>=0&&y<innerHeight,hit:!!h&&box.contains(h),focus:document.activeElement===e,rect:[r.x,r.y,r.width,r.height],hitClass:h?.className||""};
  });
}
