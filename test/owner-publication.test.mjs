import assert from "node:assert/strict";
import test from "node:test";
import { Repo } from "../assets/data.js";
import { GithubBoard } from "../src/github-board.js";
import { createOwnerRefresh, createPublicationRefresh, ownerPublicationCredential, publicationCredential,
  readOwnerPublication, saveOwnerPublicationCredential, savePublicationCredential } from "../assets/owner-publication.js";
import { DATA, RUNNER, SOURCE, TOKEN, WORK, mockSplit } from "./fixtures/owner-publication.mjs";

const cfg={owner:"achl0902-web",repo:"stock-advisor",token:"existing-owner-fixture"};
const baseKey="sa:owner-publication-token";
function setup({token=null, family=false, authorized=true}={}) {
  const provider=mockSplit(), calls=[], values=new Map(token?[[baseKey,token]]:[]);
  globalThis.window={saFamily:family,saSplitPublication:false};
  globalThis.localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  globalThis.fetch=async(url,options)=>{
    const u=new URL(url),p=u.pathname+u.search,method=options.method??"GET",auth=options.headers.Authorization;
    assert.equal(u.origin,"https://api.github.com");
    assert.ok(!url.includes(TOKEN));
    calls.push({p,method,auth});
    if(p===WORK+"/dispatches") {
      assert.deepEqual(JSON.parse(options.body),{ref:"main",inputs:{target:"refresh"}});
      if(authorized) return new Response(null,{status:204});
      return new Response(JSON.stringify({message:TOKEN}),{status:403});
    }
    if(p.startsWith(SOURCE+"/")) return new Response(JSON.stringify({source:true}),{status:200});
    assert.equal(options.redirect,"error"); assert.equal(options.credentials,"omit");
    const value=provider.value(p);
    return new Response(JSON.stringify(value??{}),{status:value===undefined ? 404:200});
  };
  return {provider,calls,values};
}
test("registration reads one verified pair, heatmap shards and workflow without dispatch and stores separately",async()=>{
  const {calls,values}=setup();
  await saveOwnerPublicationCredential(cfg,TOKEN);
  assert.equal(values.get(baseKey),TOKEN);
  assert.ok(calls.every(r=>r.method==="GET" && r.auth==="Bearer "+TOKEN));
  assert.ok(calls.some(r=>r.p===WORK)); assert.ok(calls.some(r=>r.p===DATA+"/branches/board-data"));
});
test("owner publication addresses financial reads separately from the existing journal credential",async()=>{
  const {calls}=setup({token:TOKEN});
  const repo=new Repo(cfg);
  const snapshot=await repo.board("market--snapshot.json"), worth=await repo.board("networth--history.json");
  assert.equal(snapshot.asof,worth.asof);
  assert.deepEqual(await repo.raw("config/accounts.json"),{source:true});
  const view=new GithubBoard(cfg);
  assert.equal(await view.requestMarketHeatmap("KR"),false);
  assert.equal(await view.requestMarketHeatmap("US"),false);
  await assert.rejects(view.collecting());
  await view.readMarketHeatmap("US");
  assert.equal(calls.filter(r=>r.p===DATA+"/branches/board-data").length,1);
  assert.ok(calls.filter(r=>r.p.startsWith(DATA)).every(r=>r.auth==="Bearer "+TOKEN));
  assert.ok(calls.filter(r=>r.p.startsWith(SOURCE+"/")).every(r=>r.auth==="Bearer existing-owner-fixture"));
  assert.ok(calls.every(r=>r.method==="GET"));
  await assert.rejects(readOwnerPublication(TOKEN,SOURCE+"/contents/config/accounts.json"));
});
test("one dispatch coalesces clicks; new board and KR succeed independently of unchanged US",async()=>{
  const {provider,calls}=setup({token:TOKEN});
  let tick=0, status, docs;
  const c=createOwnerRefresh({attempts:3,sleep:async()=>{
    tick++; if(tick===1) provider.states.KR=1;
    if(tick===2) provider.states.board=1;
  }});
  c.subscribe((s,d)=>{status=s;docs=d;});
  const a=c.start(cfg), b=c.start(cfg);
  assert.equal(a,b);
  await a;
  assert.equal(status.KR.state,"done"); assert.equal(status.board.state,"done"); assert.equal(status.US.state,"failed");
  assert.equal(docs.board.snapshot.history_source_asof,docs.board.snapshot.asof);
  assert.equal(docs.board.worth.asof,docs.board.snapshot.asof);
  assert.equal(calls.filter(r=>r.method==="POST").length,1);
});
test("unchanged legacy reads when the common publication token is not registered",async()=>{
  const legacy=setup();
  await new GithubBoard(cfg).readMarketHeatmap("KR");
  assert.equal(createOwnerRefresh().start(cfg),null);
  assert.deepEqual(legacy.calls,[{p:SOURCE+"/contents/heatmap-kr.json?ref=market-heatmap",method:"GET",auth:"Bearer existing-owner-fixture"}]);
  const f=setup({family:true});
  const family={...cfg,share:true,token:"family-fixture"};
  assert.equal(ownerPublicationCredential(family),null);
  await new GithubBoard(family).readMarketHeatmap("US");
  assert.equal(createOwnerRefresh().start(family),null);
  assert.deepEqual(f.calls,[{p:SOURCE+"/contents/heatmap-us.json?ref=market-heatmap",method:"GET",auth:"Bearer family-fixture"}]);
});
test("dispatch errors never fall back to old Actions and no unpaired history counts as new",async()=>{
  const denied=setup({token:TOKEN,authorized:false});
  let status;
  const c=createOwnerRefresh({attempts:2,sleep:async()=>{}});
  c.subscribe(s=>status=s);
  await c.start(cfg);
  assert.ok(Object.values(status).every(s=>s.state==="failed" && !s.text.includes(TOKEN)));
  assert.deepEqual(denied.calls.filter(r=>r.method==="POST").map(r=>r.p),[WORK+"/dispatches"]);

  const invalid=setup({token:TOKEN});let calls=0;
  // The changed tree's board snapshot will not match the old history source.
  invalid.provider.docs.get((1100+Object.keys((await import("./fixtures/f-design.mjs")).fixtureFiles({expanded:true,fullRoutes:true,f3History:true}).board).indexOf("market--snapshot.json")).toString(16).padStart(40,"0")).history_source_asof="2026-12-17T00:45:00Z";
  const c2=createOwnerRefresh({attempts:2,sleep:async()=>{if(++calls===1)invalid.provider.states.board=1;}});
  c2.subscribe(s=>status=s);
  await c2.start(cfg);
  assert.equal(status.board.state,"failed");
});

test("family reuses the exact publication token, filters the pair, and dispatches only the bundled runner",async()=>{
  const {provider,calls,values}=setup({token:TOKEN,family:true});
  const cfgFamily={...cfg,share:true,token:"family-read-fixture"};
  assert.equal(publicationCredential(cfgFamily),TOKEN);
  assert.equal(ownerPublicationCredential(cfgFamily),null);
  await assert.rejects(readOwnerPublication(TOKEN,DATA+"/branches/kis-auth-state",undefined,undefined,"family"));
  await assert.rejects(readOwnerPublication(TOKEN,SOURCE+"/contents/config/accounts.json",undefined,undefined,"family"));
  await savePublicationCredential(cfgFamily,TOKEN);
  assert.equal(values.get(baseKey),TOKEN);
  assert.equal(calls.filter(r=>r.method==="POST").length,0);
  const pair=await new Repo(cfgFamily).board("networth--history.json");
  assert.deepEqual(Object.keys(pair.v),["main"]);
  assert.deepEqual(Object.keys(pair.px),["SYN-A"]);
  assert.equal(await new GithubBoard(cfgFamily).planConfig(),null);
  const w=createPublicationRefresh({kind:"family",attempts:2,sleep:async()=>Object.assign(provider.states,{board:1,KR:1,US:1})});
  let status, docs;
  w.subscribe((s,d)=>{status=s;docs=d;});
  const p=w.start(cfgFamily);
  assert.equal(p,w.start(cfgFamily));
  await p;
  assert.ok(Object.values(status).every(s=>s.state==="done"));
  assert.deepEqual(Object.keys(docs.board.worth.v),["main"]);
  assert.deepEqual(calls.filter(r=>r.method==="POST").map(r=>[r.p,r.auth]),[[WORK+"/dispatches","Bearer "+TOKEN]]);
});
test("family dispatch permission failure stays on the Runner and never tries old private Actions",async()=>{
  const {calls}=setup({token:TOKEN,family:true,authorized:false});
  const w=createPublicationRefresh({kind:"family",attempts:1,sleep:async()=>{}});
  let errors;
  w.subscribe(s=>errors=s);
  await w.start({...cfg,share:true,token:"family-read-fixture"});
  assert.ok(Object.values(errors).every(s=>s.state==="failed" && !s.text.includes(TOKEN)));
  assert.deepEqual(calls.filter(r=>r.method==="POST").map(r=>r.p),[WORK+"/dispatches"]);
});
