import { test } from 'node:test';
import assert from 'node:assert/strict';
import {GithubBoard, readGithubConfig} from '../src/github-board.js';
import {inspectRun} from '../src/collection-status.js';
import {Repo} from '../assets/data.js';
import {routes} from '../assets/publication-routes.js';
const S='/repos/achl0902-web/stock-advisor/',D='/repos/achl0902-web/stock-advisor-data/',E='/repos/achl0902-web/stock-advisor-runner/';
const cfg={owner:'achl0902-web',repo:'stock-advisor',token:'owner-fixture'};
const fc={...cfg,share:true,token:'family-fixture'};
const ts='2026-12-18T00:00:00Z';
let calls;
const ok=d=>new Response(JSON.stringify(d),{status:200});
function setup(fn, family=false) {
 globalThis.window={saSplitPublication:true,saFamily:family};calls=[];
 globalThis.fetch=async(url,opts)=>{const u=new URL(url); assert.equal(u.origin,'https://api.github.com'); calls.push([u.pathname+u.search,opts.method||'GET',opts.headers.Authorization]); return fn(u.pathname+u.search,opts);};
}
const board=(c=cfg)=>new GithubBoard(c,{now:()=>Date.parse(ts),sleep:async()=>{}});
const row=(path,sha)=>({path,sha,type:'blob',size:200});
const tree={tree:[row('market--snapshot.json','s1'),row('networth--history.json','w1'),row('bars--A.json','c1')]};
function snap(asof=ts){return {asof,macro:[],watch:[]};}
test('existing working source identity retained, URL/localStorage/destination injection cannot select data or executor',()=>{
 globalThis.window={}; assert.equal(routes(cfg).executor, routes(cfg).source); globalThis.window.saSplitPublication=true;
 assert.deepEqual(routes({...cfg,data:'attacker/repo',executor:'attacker/repo'}),{source:S.slice(7,-1),data:D.slice(7,-1),executor:E.slice(7,-1)});
 const custom=routes({owner:'owner',repo:'original'});assert.deepEqual(custom,{source:'owner/original',data:'owner/original',executor:'owner/original'});
});
test('real Repo.board pins head to tree and data-repo blob; config continues to read source',async()=>{
 const expected={[D+'branches/board-data']:{commit:{sha:'head1'}},[D+'git/trees/head1']:tree,[D+'git/blobs/s1']:snap(),[D+'git/blobs/w1']:{fixture:true},[S+'contents/rules.json']:{src:true}};
 setup(async path=>Object.hasOwn(expected,path)?ok(expected[path]):new Response(null,{status:404})); const repo=new Repo(cfg);
 assert.equal((await repo.board('market--snapshot.json')).asof,ts);assert.deepEqual(await repo.board('networth--history.json'),{fixture:true});assert.deepEqual(await repo.raw('rules.json'),{src:true});assert.equal(repo.boardSeed.dataRepo,D.slice(7,-1));assert.equal(calls.length,Object.keys(expected).length);
 assert.ok(calls.every(x=>x[2]==='Bearer owner-fixture'));
});
test('sector data, plan and workflow status are fetched from three distinct repositories',async()=>{
 const expected={[D+'contents/heatmap-kr.json?ref=market-heatmap']:{heat:true},[S+'contents/config/price_alerts.json?ref=main']:{plan:true},[E+'actions/workflows/board.yml/runs?status=queued&per_page=1']:{total_count:0,workflow_runs:[]},[E+'actions/workflows/board.yml/runs?status=in_progress&per_page=1']:{total_count:0,workflow_runs:[]},[E+'actions/runs/23']:{id:23,status:'in_progress'}};
 setup(async path=>Object.hasOwn(expected,path)?ok(expected[path]):new Response(null,{status:404})); const b=board(); assert.deepEqual(JSON.parse(await b.readMarketHeatmap('KR')),{heat:true});assert.deepEqual(await b.planConfig(),{plan:true});assert.equal(await b.collecting(),false);assert.equal((await inspectRun(b,23)).status,'in_progress');assert.deepEqual(Object.keys(expected).sort(),calls.map(x=>x[0]).sort());
});
test('owner board button follows dispatch at executor, checks data SHA and snapshot date, not just command completion',async()=>{
 setup(async path=>{if(path.endsWith('per_page=1')) return ok({total_count:0,workflow_runs:[]}); if(path===E+'actions/workflows/board.yml/dispatches') return new Response(null,{status:204}); if(path===D+'branches/board-data') return ok({commit:{sha:'head1'}}); if(path===D+'git/trees/head1')return ok(tree); if(path===D+'git/blobs/s1')return ok(snap()); return new Response(null,{status:404});}); const b=board(); assert.equal(await b.collect(()=>{}),true); assert.equal(calls.filter(x=>x[1]==='POST').length,1);assert.equal(calls.filter(x=>x[1]==='POST')[0][0],E+'actions/workflows/board.yml/dispatches'); 
});
test('asset seed cache rejected across repo; older candidate cannot replace known-good snapshot; no dual-read fallback on 403',async()=>{
 setup(async path=>path===D+'git/trees/new'?ok(tree):path===D+'git/blobs/s1'?ok(snap('2026-12-17T20:00:00Z')):new Response(null,{status:403})); const b=board(); b.seed({dataRepo:S.slice(7,-1),head:'old',files:tree.tree,snapshot:snap()});assert.equal(b.head,null);b.seed({dataRepo:D.slice(7,-1),head:'good',files:[row('market--snapshot.json','good-snapshot')],snapshot:snap()});assert.equal(await b.refresh('new'),false);assert.equal(b.head,'good');await assert.rejects(b.readMarketHeatmap('US'));assert.ok(calls.every(x=>x[0].startsWith(D)));
});
test('family uses its existing storage slot, can read data only in heatmap flow; neither dispatch nor source policy read occurs',async()=>{
 globalThis.localStorage={getItem:k=>k==='sa:share'?JSON.stringify({token:'family-fixture'}):JSON.stringify({token:'owner-fixture'})};
 setup(async path=>path===D+'contents/heatmap-us.json?ref=market-heatmap'?ok({session:'US'}):new Response(null,{status:404}),true);
 const b=board(readGithubConfig()); assert.equal(JSON.parse(await b.readMarketHeatmap('US')).session,'US'); assert.equal(await b.planConfig(),null);assert.equal(await b.requestMarketHeatmap('US'),false);await assert.rejects(b.collecting());assert.deepEqual(calls,[[D+'contents/heatmap-us.json?ref=market-heatmap','GET','Bearer family-fixture']]);
});
test('insufficient family permission: explicit error, no secondary credential or source fallback',async()=>{
 setup(async()=>new Response(null,{status:404}),true);await assert.rejects(board(fc).readMarketHeatmap('KR'));assert.equal(calls.length,1);assert.equal(calls[0][2],'Bearer family-fixture');
});
test('unrelated or malformed market identifiers do not create calls, private owner cannot invoke family route after mode switch',async()=>{setup(async()=>ok({}),true);const b=board();assert.equal(await b.readMarketHeatmap('BAD'),null);await assert.rejects(b.readMarketHeatmap('KR'));assert.equal(calls.length,0);});
test('switching to family while owner fetch is in flight blocks that response in market client',async()=>{setup(async()=>{globalThis.window.saFamily=true;return ok({owner:true})});await assert.rejects(board().readMarketHeatmap('KR'));assert.equal(calls.length,1);});

test('owner heatmap requests use the same executor and never attach the data writer', async()=>{
 setup(async (path,opts)=>{
   assert.equal(path,E+'actions/workflows/market-heatmap.yml/dispatches');
   assert.equal(opts.method,'POST');
   assert.deepEqual(JSON.parse(opts.body),{ref:'main',inputs:{target:'us'}});
   return new Response(null,{status:204});
 });
 assert.equal(await board().requestMarketHeatmap('US'),true);
 assert.equal(calls.length,1);
 assert.equal(calls[0][2],'Bearer owner-fixture');
});
