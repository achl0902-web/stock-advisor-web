import { fixtureFiles } from "./f-design.mjs";
import { marketWires } from "./market-heatmap.mjs";
export const SOURCE="/repos/achl0902-web/stock-advisor";
export const DATA=SOURCE+"-data";
export const RUNNER=SOURCE+"-runner";
export const TOKEN="github_pat_"+"fixture_only_".repeat(4);
export const CLOCK="2026-12-17T01:00:00Z";
export const WORK=RUNNER+"/actions/workflows/board.yml";
export function mockSplit() {
  const docs=new Map(), states={board:0,KR:0,US:0}, names=new Map();
  const hash=(id)=>id.toString(16).padStart(40,"0");
  for (const [version,core] of [["old",fixtureFiles({expanded:true,fullRoutes:true,f3History:true}).board],
      ["new",fixtureFiles({expanded:true,fullRoutes:true,f3History:true}).board]]) {
    const index=version==="old"?0:1, snap=core["market--snapshot.json"], worth=core["networth--history.json"];
    const point=version==="old"?"2026-12-17T00:45:00Z":"2026-12-17T01:00:00Z";
    Object.assign(snap,{asof:point,history_source_asof:point,history_asof:new Date(Date.parse(point)+30_000).toISOString(),quality:"ok",errors:[],stale_quotes:[]});
    Object.assign(worth,{asof:point,missing:[],t:[worth.t[0],"2026-12-17"]});
    for(const q of [...snap.watch,...snap.macro]) q.date="2026-12-17";
    snap.quote_valid_until=Object.fromEntries([...snap.watch,...snap.macro].map(q=>[q.yf??q.sym??q.code,"2026-12-17T07:30:00Z"]));
    snap.required_quotes=Object.fromEntries([...snap.watch,...snap.macro].map(q=>[q.yf??q.sym??q.code,q.date]));
    // Produce a changed, paired valuation, not just a publication timestamp.
    // The position size is one unit; 120 → 171 changes this valuation by 51.
    if(index) {
      snap.watch[0].last=171;
      snap.macro[0].last=1321;
      worth.v.main[worth.v.main.length-1] += 51;
      worth.px["SYN-A"][1][worth.px["SYN-A"][1].length-1] = 171;
    }
    const files=Object.entries(core).map(([path,value],i)=>{
      const sha=hash(1000+index*100+i); docs.set(sha,value); return {type:"blob",path,sha};
    });
    names.set("board"+index,hash(100+index)); docs.set(hash(100+index),{tree:files});
  }
  const older=marketWires();
  const younger=marketWires({kr:{collectedAt:"2026-12-17T00:59:00Z",tradeDate:"2026-12-17",session:"open"},
    us:{collectedAt:"2026-12-16T22:30:00Z",tradeDate:"2026-12-16",session:"closed"}});
  for (const [i,wires] of [[0,older],[1,younger]]) for(const [m,n] of [["KR",0],["US",1]]) docs.set(hash(300+i*10+n),wires[m]);
  const heatSha=m=>hash(300+states[m]*10+(m==="US"?1:0));
  return { states, docs, older, younger, value(path) {
    if (path===WORK) return {path:".github/workflows/board.yml",state:"active"};
    if (path===DATA+"/branches/board-data") return {commit:{sha:names.get("board"+states.board)}};
    if (path===DATA+"/branches/market-heatmap") return {commit:{sha:hash(200+states.KR*2+states.US)}};
    if (path.startsWith(DATA+"/git/trees/"+hash(200).slice(0,-1))) {
      return {tree:["KR","US"].map(m=>({type:"blob",path:"heatmap-"+m.toLowerCase()+".json",sha:heatSha(m)}))};
    }
    if (path.startsWith(DATA+"/git/")) return docs.get(path.split("/").at(-1));
    const market=/\/contents\/heatmap-(kr|us)\.json\?ref=market-heatmap$/.exec(path);
    if (path.startsWith(DATA) && market) return docs.get(heatSha(market[1].toUpperCase()));
  }};
}
