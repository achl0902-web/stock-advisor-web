// Test-only build of the production ChartStage, with a read-only engine observer.
// Never copied into assets/ or the Pages deployment. Source anchors fail closed.
import {build} from "esbuild";
import {readFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {root} from "./browser.mjs";
import assert from "node:assert/strict";
export function patchExactly(source,from,to){
  assert.equal(source.split(from).length,2,"mutation/probe anchor must occur once: "+from);
  return source.replace(from,to);
}
const chartMutations={
  symbol:["c.setSymbol(e).catch(() => {});","void e;"],
  past:['chart.scrollBars(direction === "past" ? -page : page);','if(direction !== "past") chart.scrollBars(page);'],
  zoom:['chart.zoom(1.5);','void chart;'],
};
const bundles=new Map();
async function bundle(mutation){
  const key=mutation||"control";
  if(!bundles.has(key)) bundles.set(key,(async()=>{
    const out=await build({
      absWorkingDir:root,entryPoints:["src/chart-app.jsx"],bundle:true,write:false,minify:true,format:"iife",target:["es2022"],charset:"utf8",logLevel:"silent",
      plugins:[{name:"f3-test-only-engine-observer",setup(b){
        b.onLoad({filter:/chart-app\.jsx$/},async args=>{
          let source=await readFile(args.path,"utf8");
          if(chartMutations[mutation]) source=patchExactly(source,...chartMutations[mutation]);
          source=patchExactly(source,"o.current = c;",`o.current = c;
            window.__f3Chart = () => {
              const chart=c.chart, range=chart.timeScale.visibleRange(), bars=chart.store.bars;
              const first=bars[range.from], last=bars[range.to], latest=bars[bars.length-1];
              return {symbol:chart.symbol?.symbol,count:bars.length,visible:Math.max(0,range.to-range.from+1),first:first?.time,last:last?.time,latest:latest?.time,close:latest?.close,realtime:chart.isAtRealtime(),span:chart.getVisibleTimeRange()};
            };`);
          return {contents:source,loader:"jsx",resolveDir:dirname(args.path)};
        });
      }}],
    });
    assert.equal(out.outputFiles.length,1);
    return out.outputFiles[0].text;
  })());
  return bundles.get(key);
}
// Match the chart engine's replay termination, candle store write, and
// viewport & price-scale reset. The minifier is free to rename the data
// parameter; the same captured identifier must feed the store. Ambiguity
// or a changed engine shape still fails closed, never selects the first hit.
export function observeDeployedChart(source) {
  const engine=/\bsetData\(([A-Za-z_$][\w$]*)\)\{this\.endReplay\(!1\),this\.store\.set\(\1\),this\.timeScale\.barCount=this\.store\.length,this\.timeScale\.rightOffset=this\.timeScale\.options\.rightOffset,this\.mainScale\.autoScale=!0,this\.volumeScale\.autoScale=!0,/g;
  const matches=[...source.matchAll(engine)];
  assert.equal(matches.length,1,"chart engine setData/store/viewport-reset probe anchor must occur once");
  const [match]=matches;
  const at=match.index+match[0].indexOf("{")+1;
  const observation="window.__f3Chart=()=>{const chart=this,r=chart.timeScale.visibleRange(),bars=chart.store.bars,first=bars[r.from],last=bars[r.to],latest=bars[bars.length-1];return {symbol:chart.symbol?.symbol,count:bars.length,visible:Math.max(0,r.to-r.from+1),first:first?.time,last:last?.time,latest:latest?.time,close:latest?.close,realtime:chart.isAtRealtime(),span:chart.getVisibleTimeRange()}};";
  return source.slice(0,at)+observation+source.slice(at);
}
// The clean oracle observes the checked-in deployment bundle itself; mutant builds use source.
export async function installChartProbe(ctx,origin,mutation){
  const site=process.env.F_TARGET_ROOT?resolve(process.env.F_TARGET_ROOT):root;
  const original=mutation?null:await readFile(resolve(site,"assets/sise.js"),"utf8");
  const js=mutation?await bundle(mutation):observeDeployedChart(original);
  await ctx.addInitScript(()=>localStorage.setItem("board:last","SYN-A"));
  await ctx.route(url=>url.origin===origin&&url.pathname==="/assets/sise.js",r=>r.fulfill({status:200,contentType:"application/javascript",body:js}));
}
export async function chartState(p,expected){
  await p.waitForFunction(symbol=>{
    const s=window.__f3Chart?.();
    return s&&s.symbol===symbol&&s.count>=100&&s.visible>2&&s.latest!=null&&s.first!=null&&s.last!=null;
  },expected,{timeout:12000});
  return p.evaluate(()=>window.__f3Chart());
}
async function until(p,fn,arg,label){
  try{await p.waitForFunction(fn,arg,{timeout:4000});}
  catch(e){if(e.name!=="TimeoutError")throw e;assert.fail("ORACLE: "+label);}
}
export async function verifySymbol(p){
  const before=await chartState(p,"SYN-A");
  assert.equal(before.close,120);
  const q=p.locator(".quick-pick").filter({hasText:"Synthetic B"});
  await q.click();
  await until(p,()=>{const s=window.__f3Chart?.();return s?.symbol==="SYN-B"&&s.count>=100&&s.close===210},null,"symbol and actual loaded closing price must change");
  assert.equal(await p.locator(".quick-pick.is-active").count(),1);
  assert.match(await p.locator(".quick-pick.is-active").innerText(),/Synthetic B/);
  if(!process.env.F_TARGET_ROOT){assert.match(await p.locator(".selected-quote").innerText(),/Synthetic B/);assert.match(await p.locator(".selected-price b").innerText(),/210/);}
  await p.getByRole("tab",{name:"가격선"}).click();
  await p.locator(".ladder-price b").waitFor();
  assert.match(await p.locator(".ladder-price b").innerText(),/210/);
  return {before,after:await chartState(p,"SYN-B")};
}
export async function verifyPast(p){
  const before=await chartState(p,"SYN-A");
  await p.getByRole("button",{name:"차트를 과거로 이동"}).click();
  await until(p,b=>{const s=window.__f3Chart?.();return s?.first<b.first&&s.last<b.last},before,"visible candle time range must move into past");
  return {before,after:await chartState(p,"SYN-A")};
}
export async function verifyZoom(p){
  const before=await chartState(p,"SYN-A");
  await p.getByRole("button",{name:"차트 가로축 확대"}).click();
  await until(p,b=>{const s=window.__f3Chart?.();return s?.visible<b.visible&&s.visible>0&&s.span&&b.span&&s.span.to-s.span.from<b.span.to-b.span.from},before,"zoom must shrink actual visible candle count and time span");
  return {before,after:await chartState(p,"SYN-A")};
}
export async function verifyLatest(p){
  const {before,after:past}=await verifyPast(p);
  await p.getByRole("button",{name:"최신 시세 위치로 이동"}).click();
  await until(p,b=>{const s=window.__f3Chart?.();return s?.realtime&&s.last===s.latest&&s.latest===b.latest},before,"latest must restore last loaded candle to viewport");
  return {before,past,after:await chartState(p,"SYN-A")};
}
