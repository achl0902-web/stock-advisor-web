// Only synthetic requests. No request is ever forwarded to GitHub.
import { createHash } from "node:crypto";
import { fixtureFiles, dates } from "../../test/fixtures/f-design.mjs";
export async function mockProduction(context, origin, options = {}) {
  const { raw, board } = fixtureFiles(options);
  options.configureBoard?.(board);
  Object.assign(raw, options.extraRaw || {});
  const bySha = new Map();
  const tree = (files, prefix) => Object.keys(files).map((path, i) => {
    // Data-repository blobs use real 40-hex SHAs (publication.js checks them); source blobs keep readable names.
    const sha = /^index-heatmap-(?:kr|us)\.json$/.test(path) ? createHash("sha1").update(JSON.stringify(files[path])).digest("hex")
      : prefix === "main" ? prefix + "-" + i : createHash("sha1").update(prefix + "-" + i).digest("hex");
    bySha.set(sha, files[path]);
    return { path, sha, type: "blob" };
  });
  const snap = board["market--snapshot.json"];
  snap.asof = options.fixedTime || new Date().toISOString(); // collection time, not price date
  snap.history_asof = snap.asof;
  // Runner publishes the snapshot and its valuation history together (see publication.js validateBoard).
  const paired = () => {
    snap.quality ??= "ok"; snap.errors ??= []; snap.stale_quotes ??= [];
    snap.history_source_asof = snap.asof;
    if (Date.parse(snap.history_asof) < Date.parse(snap.asof)) snap.history_asof = snap.asof;
    const worth = board["networth--history.json"];
    worth.asof = new Date(Math.floor(Date.parse(snap.asof) / 60_000) * 60_000).toISOString();
    worth.missing ??= [];
  };
  paired();
  if (options.freshQuotes) {
    const rows = [...(snap.watch || []), ...(snap.macro || [])];
    snap.required_quotes = Object.fromEntries(rows.map(r=>[r.yf || r.sym || r.code,r.date]));
    snap.quote_valid_until = Object.fromEntries(rows.map(r=>[r.yf || r.sym || r.code,"2026-12-03T07:30:00Z"]));
  }
  const mainTree = tree(raw, "main");
  const hex = text => createHash("sha1").update(text).digest("hex");
  const MAIN_HEAD = "main-head";
  let boardHead = hex("board-head"), boardTree = tree(board, "board");
  // GitHub keeps serving a replaced commit's tree, so a read that started before a publish still completes.
  const boardTrees = new Map([[boardHead, boardTree]]);
  const HEAT_HEAD = hex("heat-head");
  const heatTree = tree(Object.fromEntries(Object.entries(options.marketHeatmap || {}).map(([m, w]) => ["heatmap-" + m.toLowerCase() + ".json", w])), "heat");
  const seen = [], unexpected = [], dispatched = [];
  const feedBlobs = [...bySha.keys()].filter(sha => /^[0-9a-f]{40}$/.test(sha));
  let boardRevision = 0;
  // Runner publishes the market calendar (events.json + manifest.json) to market-calendar, built here
  // from the same synthetic events fixture. Without that fixture the branch does not exist.
  const CALENDAR_HEAD = hex("calendar-head");
  const calendarSource = raw["reports/events.json"];
  const published = options.fixedTime || new Date().toISOString();
  const calendarEvents = calendarSource && { ...calendarSource, asof: calendarSource.asof ?? published,
    errors: Array.isArray(calendarSource.errors) ? calendarSource.errors : [], sources: calendarSource.sources ?? {} };
  const calendarTree = calendarEvents && options.calendar !== false ? tree({ "events.json": calendarEvents,
    "manifest.json": { schema: 1, published_at: published, events_asof: calendarEvents.asof,
      approved_source_sha: hex("approved-source"), data_sha: hex("data-snapshot") } }, "calendar") : [];
  let fail = null;
  if (options.share) await context.addInitScript(() => { localStorage.setItem("sa:share", JSON.stringify({token:"SHARE_CANARY_TOKEN"})); });
  await context.addInitScript(({ origin, connected }) => {
    if (location.origin === origin && connected && localStorage.getItem("sa:view") !== "family" && !sessionStorage.getItem("synthetic-initialized")) {
      localStorage.setItem("sa:settings", JSON.stringify({owner:"achl0902-web",repo:"stock-advisor",token:"PRIVATE_CANARY_TOKEN"}));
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
    // 원본(stock-advisor)·데이터(stock-advisor-data)·실행(stock-advisor-runner) 경로를 같은 합성 저장소로 받는다.
    const prefix = options.repoPath ?? ["/repos/achl0902-web/stock-advisor/", "/repos/achl0902-web/stock-advisor-data/", "/repos/achl0902-web/stock-advisor-runner/"]
      .find(p => u.pathname.startsWith(p));
    const path = prefix && u.pathname.startsWith(prefix) ? u.pathname.slice(prefix.length) : u.pathname;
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
    if (path === "commits") return reply(200,[{sha:MAIN_HEAD,commit:{committer:{date:dates[1]+"T00:00:00Z"},message:"synthetic"}}]);
    if (path === "branches/board-data") return reply(200,{commit:{sha:boardHead}});
    if (path === "git/trees/"+MAIN_HEAD || path === "git/trees/HEAD") return reply(200,{sha:MAIN_HEAD,tree:mainTree}); // GitHub는 HEAD로 물어도 커밋 sha를 돌려준다
    if (path === "git/trees/board-data") return reply(200,{sha:boardHead,tree:boardTree}); // GitHub는 브랜치 이름으로 물으면 그 커밋 sha를 돌려준다
    if (path.startsWith("git/trees/") && boardTrees.has(path.slice(10))) return reply(200,{tree:boardTrees.get(path.slice(10))});
    if (path === "branches/market-heatmap") return heatTree.length ? reply(200,{commit:{sha:HEAT_HEAD}}) : reply(404,{message:"Not Found"});
    if (path === "git/trees/"+HEAT_HEAD) return reply(200,{tree:heatTree});
    if (path === "branches/market-calendar") return calendarTree.length ? reply(200,{commit:{sha:CALENDAR_HEAD}}) : reply(404,{message:"Not Found"});
    if (path === "git/trees/"+CALENDAR_HEAD) return reply(200,{tree:calendarTree});
    const marketFile = /^contents\/heatmap-(kr|us)\.json$/.exec(path);
    if (marketFile && u.searchParams.get("ref") === "market-heatmap") {
      const wire = options.marketHeatmap?.[marketFile[1].toUpperCase()];
      return wire ? route.fulfill({status:200,body:JSON.stringify(wire),headers:{...headers,"content-type":"text/plain"}})
        : reply(404,{message:"Not Found"});
    }
    if (path.startsWith("contents/") && Object.hasOwn(raw,path.slice(9))) return reply(200,raw[path.slice(9)]);
    if (path.startsWith("git/blobs/") && bySha.has(path.slice(10))) {
      const value=bySha.get(path.slice(10));
      return typeof value==="string" ? route.fulfill({status:200,body:value,headers:{...headers,"content-type":"text/plain"}}) : reply(200,value);
    }
    if (path === "actions/workflows/publish.yml/runs") return reply(200,{workflow_runs:options.activeRuns ?? []});
    if (path === "actions/workflows/publish.yml/dispatches" && route.request().method()==="POST") {
      // Simulate the runner publishing a new board (snapshot and history together).
      dispatched.push(JSON.parse(route.request().postData() || "{}"));
      snap.asof = new Date(Date.parse(snap.asof)+60_000).toISOString();
      snap.history_asof = snap.asof;
      options.onPublish?.(snap);
      paired();
      boardHead = hex("board-next-" + snap.asof);
      boardTree = tree(board, boardHead);
      boardTrees.set(boardHead, boardTree);
      return route.fulfill({status:204,headers});
    }
    unexpected.push(path);
    return reply(404,{message:"synthetic missing"});
  });
  return {seen,unexpected,feedBlobs,dispatched,failNext: value => {fail=value;},
    reviseBoard(mutate) {
      mutate(board);
      paired();
      boardHead = hex("board-revision-" + ++boardRevision);
      boardTree = tree(board, boardHead);
      boardTrees.set(boardHead, boardTree);
      for (const row of boardTree) if (/^index-heatmap-/.test(row.path) && !feedBlobs.includes(row.sha))
        feedBlobs.push(row.sha);
    },
  };
}
