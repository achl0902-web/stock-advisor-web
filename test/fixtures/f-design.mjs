export const dates = ["2026-12-01", "2026-12-02"];
export function fixtureFiles({ missing = false, gap = false, gift = false, expanded = false, stale = false, large = false } = {}) {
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
  const raw = {
    "config/accounts.json": accounts,
    "config/price_alerts.json": { items: [] },
    "reports/alerts_state.json": { quotes: {}, fired: {} },
    "reports/events.json": {items:[]},
    "reports/scorecard.json": [],
    "config/scorecard_notes.json": {},
    "config/open_orders.json": { orders: [] },
  };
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
  snap.heat_us=[]; snap.heat_kr=[];
  snap.macro=[{sym:"KRW=X",name:"USD/KRW",last:1300,prev:1300,chg_pct:0,date:dates[1],doc:"fx"}];
  snap.history_asof=snap.asof;
  for (const row of snap.watch) {
    row.yf=row.code; row.market="KR"; row.doc=row.code; row.prev=row.last-10;
    row.chg_pct=(row.last/row.prev-1)*100; row.spark=[row.prev,row.last];
    row.accounts=[]; row.orders=[]; row.fills=[]; row.levels=[];
    const bars={sym:row.yf,d:{t:dates,o:[row.prev,row.prev],h:[row.prev,row.last],l:[row.prev,row.prev],c:[row.prev,row.last],v:[100,100]}};
    board["barsrecent--"+row.doc+".json"]=bars;
    board["bars--"+row.doc+".json"]=bars;
  }
  if (stale) {
    const row=snap.watch[0]; row.date=dates[0];
    snap.stale_quotes=[{sym:row.code,date:dates[0],expected:dates[1]}];
    snap.required_quotes={[row.code]:dates[1]};
    snap.quote_valid_until={[row.code]:"2099-01-01T00:00:00Z"};
  }
  return { raw, board };
}
