export const dates = ["2026-12-01", "2026-12-02"];
export function fixtureFiles({ missing = false, gap = false, gift = false, expanded = false, stale = false, large = false, missingCash = false, dense = false, long = false, provenance = false, lifecycleGap = false, fullRoutes = false, negativeCash = false, rtFx = false, missingFlow = false, f3History = false, f3Records = false, f3Orders = false } = {}) {
  const holdings = symbol => [{ symbol, qty: 1, currency: "KRW", avg_price: 80 }];
  const accounts = {
    main: { label: "Synthetic A", holdings: holdings("SYN-A"), cash_krw: 0, cash_usd: 0 },
    pension: { label: "Synthetic B", holdings: holdings("SYN-B"), cash_krw: 0, cash_usd: 0 },
  };
  const worth = {
    t: dates, v: { main: [100, 120], ...(missing ? {} : { pension: [200, 210] }) },
    f: { main: [0, 0], pension: [0, 0] },
    pos: { main: [[0, { "SYN-A": 1 }, 0, 0, { "SYN-A": 80 }]],
      pension: [[0, { "SYN-B": 1 }, 0, 0, { "SYN-B": 80 }]] },
    px: { "SYN-A": [0, [100, gap ? null : 120]], "SYN-B": [0, [200, 210]] },
    cur: { "SYN-A": "KRW", "SYN-B": "KRW" }, fx: [1300, 1300],
  };
  if (gift) {
    worth.v.main = [200,120];
    worth.f.main = [0,-120];
    worth.pos.main = [[0,{"SYN-A":2},0,0,{"SYN-A":80}],[1,{"SYN-A":1},0,0,{"SYN-A":80}]];
    worth.events = {main:[{d:dates[1],label:"합성 증여",gifts:[{sym:"SYN-A",qty:1}]}]};
  }
  if (expanded) {
    accounts.bio = {label:"Synthetic C",holdings:holdings("SYN-C"),cash_krw:0,cash_usd:0};
    accounts.pension.risk_asset_max_pct = 70;
    accounts.pension.safe_assets = {};
    worth.v.bio = [50,60]; worth.f.bio = [0,0];
    worth.pos.bio = [[0,{"SYN-C":1},0,0,{"SYN-C":80}]];
    worth.px["SYN-C"] = [0,[50,60]]; worth.cur["SYN-C"]="KRW";
  }
  if (large) {
    accounts.main.holdings[0].qty = 1000000000;
    worth.v.main = [200000000000,120000000000];
    worth.pos.main = [[0,{"SYN-A":1000000000},0,0,{"SYN-A":80}]];
    worth.px["SYN-A"]=[0,[200,120]];
  }
  if (negativeCash) {
    accounts.main.cash_krw=-30;
    worth.pos.main[0][2]=-30;
    worth.v.main=[70,90];
  }
  if (missingCash) {
    delete accounts.main.cash_krw; delete accounts.main.cash_usd;
  }
  if (dense) {
    worth.px["SYN-A"]=[0,[20,40]];
    for(let i=0;i<8;i++){
      const symbol="SYN-EXTRA-"+i;
      accounts.main.holdings.push(holdings(symbol)[0]);
      worth.pos.main[0][1][symbol]=1; worth.pos.main[0][4][symbol]=8;
      worth.cur[symbol]="KRW"; worth.px[symbol]=[0,[10,10]];
    }
  }
  if (long) {
    const n=12;
    worth.t=Array.from({length:n},(_,i)=>new Date(Date.parse(dates[1])-(n-1-i)*86400000).toISOString().slice(0,10));
    for(const k of Object.keys(worth.v)){
      const [start,end]=worth.v[k], flow=worth.f[k][1];
      worth.v[k]=Array.from({length:n},(_,i)=>i===n-1?end:start);
      worth.f[k]=Array.from({length:n},(_,i)=>i===n-1?flow:0);
      for(const pos of worth.pos[k]||[]) if(pos[0]===1)pos[0]=n-1;
    }
    for(const px of Object.values(worth.px)){const [start,end]=px[1];px[1]=Array.from({length:n},(_,i)=>i===n-1?end:start);}
    worth.fx=Array(n).fill(1300);
  }
  if (provenance || lifecycleGap) {
    // Mirror source PR #123's emitted format; synthetic only.
    const t=worth.t, n=t.length;
    worth.lifecycle={version:1,accounts:Object.fromEntries(Object.keys(accounts).map(k=>[k,{
      segments:[[0,"config"]],configured_now:true,first_observed_index:0,last_observed_index:n-1,
      opening_verified:false,closure_verified:false
    }]))};
    worth.price_basis={version:1,fx:t.map(d=>d),px:Object.fromEntries(Object.entries(worth.px)
      .map(([s,[start,values]])=>[s,[start,values.map((v,j)=>v==null?null:t[start+j])]]))};
    // US-like previous trading-day source label, already carried into a non-null valuation slot.
    if (!gap) worth.price_basis.px["SYN-A"][1][0]="2026-11-30";
    worth.price_basis.fx[0]="2026-11-30";
    if (lifecycleGap) {
      const k="pension", last=n-1;
      worth.lifecycle.accounts[k]={segments:[[0,"config"],[last,"unobserved"]],
        configured_now:true,first_observed_index:0,last_observed_index:last-1,opening_verified:false,closure_verified:false};
      worth.v[k][last]=null;
    }
  }
  const raw = {
    "config/accounts.json": accounts,
    "config/price_alerts.json": { items: [] },
    "reports/alerts_state.json": { quotes: {}, fired: {} },
    "reports/events.json": {items:[]},
    "reports/scorecard.json": [],
    "config/scorecard_notes.json": {},
    "config/open_orders.json": { orders: [] },
  };
  if(fullRoutes){
    const id="20261202-1200-SYN-A", dir="runs/"+id+"/";
    raw[dir+"brief.json"]={meta:{symbol:"SYN-A",name:"Synthetic A",market:"KR",currency:"KRW",collected_at:"2026-12-02T12:00:00+09:00"},quote:{price:120}};
    raw[dir+"final_decision.json"]={decision:"buy",confidence:4,rationale:"합성 판단 근거입니다."};
    raw[dir+"plan.json"]={session:"정규장",price_now:120,currency:"KRW",planned_krw:110,notes:["합성 주문 참고사항"]};
    raw[dir+"account.json"]={id:"main",holdings:holdings("SYN-A")};
    raw[dir+"report.md"]="**결론**\n\n합성 판단 본문입니다.";
    raw[dir+"checks.json"]=[{item:"합성 점검",ok:true}];
    raw["reports/scorecard.json"]=[{run:id,symbol:"SYN-A",name:"Synthetic A",basis:"collection_next_full_open",at:dates[0],decision:"buy",h:{now:{start:dates[1],date:dates[1],days:1,ret:.2,bench:.1,excess:.1,hit:true}}}];
    raw["etfwatch/reports/426020.md"]="# 합성 ETF 구성 변경 이력\n- 데이터: 2026-12-02\n## 리밸런싱 일지\n### 2026-12-02 회전율 5.0% 종목 수 2→3 지수 노출 20→25%\n- **신규 편입** (1): 합성 종목 (SYN-A KS) 0.0% → 5.0%\n";
    raw["etfwatch/reports/426020_eval.md"]="## 기간별 결과\n- 리밸런싱 1회 합성 평가\n\n합성 사후 평가";
  }
  if (fullRoutes && f3Records) {
    const first = "runs/20261202-1200-SYN-A/";
    for (let i = 1; i <= 24; i++) {
      const day = new Date(Date.UTC(2026,11,2-i)).toISOString().slice(0,10);
      const symbol = i === 24 ? "SYN-OLD" : i % 2 ? "SYN-B" : "SYN-A";
      const dir = "runs/" + day.replaceAll("-","") + "-1200-" + symbol + "/";
      for (const key of ["brief.json","final_decision.json","plan.json","account.json","report.md","checks.json"]) raw[dir+key] = structuredClone(raw[first+key]);
      raw[dir+"brief.json"].meta = {symbol,name:symbol==="SYN-OLD"?"Synthetic old judgment":symbol==="SYN-B"?"Synthetic B":"Synthetic A",market:"KR",currency:"KRW",collected_at:day+"T12:00:00+09:00"};
      raw[dir+"account.json"] = {id:symbol==="SYN-B"?"pension":"main",holdings:holdings(symbol)};
    }
    raw["reports/scorecard.json"][0].h["5"] = {start:dates[0],date:dates[1],days:5,ret:.08,bench:.03,excess:.05,hit:true};
  }
  const board = {
    "market--snapshot.json": { asof: "2026-12-02T16:00:00+09:00",
      watch: [{ code: "SYN-A", name: "Synthetic A", last: 120, date: dates[1] },
        { code: "SYN-B", name: "Synthetic B", last: 210, date: dates[1] }],
      macro: [], errors: [], stale_quotes: [] },
    "networth--history.json": worth,
  };
  const snap = board["market--snapshot.json"];
  if (expanded) {
    raw["config/price_alerts.json"] = {items:[{code:"SYN-A",name:"Synthetic A",account:"Synthetic A",market:"KR",alerts:[{id:"synthetic-level",price:130,op:">=",msg:"합성 관심가: 확인"}]}]};
    raw["config/open_orders.json"] = {orders:[{code:"SYN-A",name:"Synthetic A",account:"Synthetic A",market:"KR",side:"buy",limit:110,qty:1}]};
    snap.watch.push({code:"SYN-C",name:"Synthetic C",last:60,date:dates[1]});
  }
  if (expanded && f3Orders) {
    for (const [code,limit] of [["SYN-B",190],["SYN-C",55],["SYN-FOUR",75]]) raw["config/open_orders.json"].orders.push({code,name:"Synthetic order "+code,account:"Synthetic A",market:"KR",side:"buy",limit,qty:1});
    raw["config/price_alerts.json"].items.push({code:"SYN-B",name:"Synthetic B",account:"Synthetic B",market:"KR",alerts:[{id:"synthetic-reached",price:200,op:">=",msg:"합성 도달 조건"}]});
    raw["config/price_alerts.json"].items.push({code:"SYN-MISSING",name:"Synthetic missing quote",account:"Synthetic A",market:"KR",alerts:[{id:"synthetic-missing",price:100,op:">=",msg:"합성 미확인 조건"}]});
  }
  if (dense) {
    snap.watch[0].last=40;
    for(let i=0;i<8;i++)snap.watch.push({code:"SYN-EXTRA-"+i,name:"Synthetic long holding "+i,last:10,date:dates[1]});
  }
  snap.heat_us=[]; snap.heat_kr=[];
  snap.macro=[{sym:"KRW=X",name:"USD/KRW",last:1300,prev:1300,chg_pct:0,date:dates[1],doc:"fx",spark:[1300,1300]}];
  if(rtFx){worth.fx=worth.t.map(()=>1000);snap.macro[0].last=2000;}
  if(missingFlow) worth.f.main[1]=null;
  snap.history_asof=snap.asof;
  for (const row of snap.watch) {
    row.yf=row.code; row.market="KR"; row.doc=row.code; row.prev=row.last-10;
    row.chg_pct=(row.last/row.prev-1)*100; row.spark=[row.prev,row.last];
    row.accounts=[]; row.orders=[]; row.fills=[]; row.levels=[]; row.lines=f3Orders&&row.code==="SYN-B"?[{price:200,label:"합성 도달 조건"}]:[];
    let bars={sym:row.yf,d:{t:dates,o:[row.prev,row.prev],h:[row.prev,row.last],l:[row.prev,row.prev],c:[row.prev,row.last],v:[100,100]}};
    if (f3History) {
      const days=[];
      for(let i=0;days.length<260;i++){
        const d=new Date(Date.parse(dates[1])-i*86400000);
        if(d.getUTCDay()!==0&&d.getUTCDay()!==6)days.unshift(d.toISOString().slice(0,10));
      }
      const c=days.map((_,i)=>Math.max(1,row.prev-10+(i%11)));
      c[c.length-2]=row.prev;c[c.length-1]=row.last;
      const o=c.map((v,i)=>i?c[i-1]:v);
      bars={sym:row.yf,d:{t:days,o,h:c.map((v,i)=>Math.max(v,o[i])+1),l:c.map((v,i)=>Math.max(.01,Math.min(v,o[i])-1)),c,v:days.map((_,i)=>100+i)}};
    }
    board["barsrecent--"+row.doc+".json"]=bars;
    board["bars--"+row.doc+".json"]=bars;
  }
  if (stale) {
    const row=snap.watch[0]; row.date=dates[0]; row.market="US";
    snap.stale_quotes=[{sym:row.code,date:dates[0],expected:dates[1]}];
    snap.required_quotes={[row.code]:dates[1]};
    snap.quote_valid_until={[row.code]:"2099-01-01T00:00:00Z"};
  }
  return { raw, board };
}
