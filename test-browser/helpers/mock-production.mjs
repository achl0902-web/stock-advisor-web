// Only synthetic requests. No request is ever forwarded to GitHub.
import { createHash } from "node:crypto";
import { fixtureFiles, dates } from "../../test/fixtures/f-design.mjs";
export async function mockProduction(context, origin, options = {}) {
  const { raw, board } = fixtureFiles(options);
  options.configureBoard?.(board);
  Object.assign(raw, options.extraRaw || {});
  const bySha = new Map();
  const tree = (files, prefix) => Object.keys(files).map((path, i) => {
    const sha = /^index-heatmap-(?:kr|us)\.json$/.test(path)
      ? createHash("sha1").update(JSON.stringify(files[path])).digest("hex") : prefix + "-" + i;
    bySha.set(sha, files[path]);
    return { path, sha, type: "blob" };
  });
  const snap = board["market--snapshot.json"];
  snap.asof = options.fixedTime || new Date().toISOString(); // collection time, not price date
  snap.history_asof = snap.asof;
  if (options.freshQuotes) {
    const rows = [...(snap.watch || []), ...(snap.macro || [])];
    snap.required_quotes = Object.fromEntries(rows.map(r=>[r.yf || r.sym || r.code,r.date]));
    snap.quote_valid_until = Object.fromEntries(rows.map(r=>[r.yf || r.sym || r.code,"2026-12-03T07:30:00Z"]));
  }
  const mainTree = tree(raw, "main");
  let boardHead = "board-head", boardTree = tree(board, "board");
  const seen = [], unexpected = [], dispatched = [];
  const feedBlobs = [...bySha.keys()].filter(sha => /^[0-9a-f]{40}$/.test(sha));
  let boardRevision = 0;
  let fail = null;
  if (options.share) await context.addInitScript(() => { localStorage.setItem("sa:share", JSON.stringify({token:"SHARE_CANARY_TOKEN"})); });
  await context.addInitScript(({ origin, connected }) => {
    if (location.origin === origin && connected && localStorage.getItem("sa:view") !== "family" && !sessionStorage.getItem("synthetic-initialized")) {
      localStorage.setItem("sa:settings", JSON.stringify({owner:"synthetic",repo:"synthetic",token:"PRIVATE_CANARY_TOKEN"}));
      sessionStorage.setItem("synthetic-initialized","1");
    }
  }, { origin, connected: options.connected !== false });
  await context.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.origin === origin) return route.continue();
    if (u.origin === "https://raw.githubusercontent.com") {
      return route.fulfill({status:200,json:{date:dates[1],regime:"out",next:"out",axes:[true,false,true,true],votes:3,fresh:{valid_until:"2099-01-01",data_last:dates[1]},forecast:{v:2,date:dates[1],H:60,ck:[5,10,20,40,60],items:[{k:"regime",now:0,date:"2026-12-10",q1:"2026-12-08",q3:"2026-12-24",p:5,cdf:[.51,.59,.82,.93,.96]}]}},headers:{"access-control-allow-origin":"*"}});
    }
    if (u.origin !== "https://api.github.com") return route.abort();
    // share: 가족용 토큰은 고정된 저장소 이름으로 읽는다. 응답은 역시 합성 데이터다.
    const prefix = options.repoPath ?? (options.share ? "/repos/achl0902-web/stock-advisor/" : "/repos/synthetic/synthetic/");
    const path = u.pathname.startsWith(prefix) ? u.pathname.slice(prefix.length) : u.pathname;
    seen.push({path, method:route.request().method()});
    const headers = {"access-control-allow-origin":origin,"access-control-allow-headers":"Authorization, Accept, Content-Type, X-GitHub-Api-Version","access-control-allow-methods":"GET, POST, OPTIONS","vary":"Origin"};
    if (route.request().method() === "OPTIONS") return route.fulfill({status:204,headers});
    const reply = (status, json) => route.fulfill({status,json,headers});
    if (fail && path.startsWith(fail.path)) {
      const x = fail; fail = null;
      if (x.delay) await new Promise(resolve=>setTimeout(resolve,x.delay));
      if (x.abort) return route.abort();
      if (x.status) return reply(x.status,{message:"synthetic fault"});
    }
    if (path === "/repos/synthetic/synthetic") {
      return reply(200, { full_name: "synthetic/synthetic", private: options.repoPrivate !== false,
        visibility: options.repoPrivate === false ? "public" : "private" });
    }
    if (path === "commits") return reply(200,[{sha:"main-head",commit:{committer:{date:dates[1]+"T00:00:00Z"},message:"synthetic"}}]);
    if (path === "branches/board-data") return reply(200,{commit:{sha:boardHead}});
    if (path === "git/trees/main-head") return reply(200,{tree:mainTree});
    if (path === "git/trees/"+boardHead) return reply(200,{tree:boardTree});
    const marketFile = /^contents\/heatmap-(kr|us)\.json$/.exec(path);
    if (marketFile && u.searchParams.get("ref") === "market-heatmap") {
      const wire = options.marketHeatmap?.[marketFile[1].toUpperCase()];
      return wire ? route.fulfill({status:200,body:JSON.stringify(wire),headers:{...headers,"content-type":"text/plain"}})
        : reply(404,{message:"Not Found"});
    }
    if (path === "actions/workflows/market-heatmap.yml/dispatches" && route.request().method()==="POST") {
      dispatched.push(JSON.parse(route.request().postData() || "{}"));
      return route.fulfill({status:204,headers});
    }
    if (path.startsWith("contents/") && Object.hasOwn(raw,path.slice(9))) return reply(200,raw[path.slice(9)]);
    if (path.startsWith("git/blobs/") && bySha.has(path.slice(10))) {
      const value=bySha.get(path.slice(10));
      return typeof value==="string" ? route.fulfill({status:200,body:value,headers:{...headers,"content-type":"text/plain"}}) : reply(200,value);
    }
    if (path === "actions/workflows/board.yml/runs") return reply(200,{total_count:0});
    if (path === "actions/workflows/board.yml/dispatches" && route.request().method()==="POST") {
      // Simulate the producer publishing a new collection timestamp but no repaired
      // closing price. The stale warning must remain after collection.
      boardHead = "board-next";
      snap.asof = new Date(Date.parse(snap.asof)+1000).toISOString();
      options.onPublish?.(snap);
      boardTree = tree(board,"board-next");
      return route.fulfill({status:204,headers});
    }
    unexpected.push(path);
    return reply(404,{message:"synthetic missing"});
  });
  return {seen,unexpected,feedBlobs,dispatched,failNext: value => {fail=value;},
    reviseBoard(mutate) {
      mutate(board);
      boardHead = "board-revision-" + ++boardRevision;
      boardTree = tree(board, boardHead);
      for (const row of boardTree) if (/^index-heatmap-/.test(row.path) && !feedBlobs.includes(row.sha))
        feedBlobs.push(row.sha);
    },
  };
}
