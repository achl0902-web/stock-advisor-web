// Synthetic only. 1×KR + (1×US + $5 cash) × FX. Other account unchanged.
export const now = Date.parse("2026-12-16T02:55:00Z");
export const symbols = ["000001.KS","000002.KS","KRW=X","TST"];
export const beforeTotal = 120 + (10 + 5) * 1300;
export const afterTotal = 171 + (12 + 5) * 1321;
export const iso = ms => new Date(ms).toISOString();

export function setup({raw,board}, stamp = now) {
  const snap = board["market--snapshot.json"], w = board["networth--history.json"];
  const accounts = raw["config/accounts.json"];
  const base = iso(stamp-90000);
  snap.asof = snap.history_asof = snap.history_source_asof = base;
  const rows = snap.watch;
  Object.assign(rows[0], {yf:"000001.KS",date:"2026-12-16",in_progress:true});
  Object.assign(rows[1], {yf:"000002.KS",date:"2026-12-16",in_progress:true});
  Object.assign(rows[2], {yf:"TST",market:"US",date:"2026-12-14",last:10,prev:10,chg_pct:0});
  Object.assign(snap.macro[0], {date:"2026-12-15"});
  accounts.bio.holdings[0].currency = "USD";
  accounts.bio.holdings[0].avg_price = 10;
  accounts.bio.cash_usd = 5;
  const n = w.t.length;
  w.t = w.t.map((_,i)=>iso(Date.UTC(2026,11,16)-(n-1-i)*86400000).slice(0,10));
  w.pos.bio[0][3] = 5;
  w.cur["SYN-C"] = "USD";
  w.px["SYN-A"][1].fill(120);
  w.px["SYN-C"][1].fill(10);
  w.v.main.fill(120);
  w.v.bio.fill(19500);
  snap.required_quotes = Object.fromEntries([...rows,...snap.macro].map(r=>[r.yf || r.sym,r.date]));
  snap.required_quotes["000001.KS"] = snap.required_quotes["000002.KS"] = "2026-12-15";
  snap.quote_valid_until = Object.fromEntries(symbols.map(k=>[k,iso(stamp + 900000)]));
  return snap;
}
export function published(snapshot, stamp = now + 4000) {
  snapshot.asof = iso(stamp);
  snapshot.watch[0].last = 171;
  snapshot.watch[0].prev = 120;
  snapshot.watch[0].chg_pct = 42.5;
  Object.assign(snapshot.watch[2],{last:12,prev:10,chg_pct:20,date:"2026-12-15"});
  Object.assign(snapshot.macro[0],{last:1321,prev:1300,chg_pct:1.62,date:"2026-12-16"});
  snapshot.required_quotes.TST = "2026-12-15";
  snapshot.required_quotes["KRW=X"] = "2026-12-15";
}
export function response(id, stamp = now) {
  const quote = (market,last,prev) => {
    const active = market !== "US";
    const close = market === "FX" ? null : market === "US" ? "2026-12-15T21:00:00Z":"2026-12-16T06:30:00Z";
    return {
      market, last, prev, chg_pct: Math.round(10000*(last/prev-1))/100,
      date:active ? "2026-12-16":"2026-12-15",
      expected:"2026-12-15", currency: market === "US" ? "USD":"KRW",
      in_progress:active, source:"Yahoo", market_asof:active ? iso(stamp-2000) : close,
      session_open: market === "FX" ? null : market === "US" ? "2026-12-15T14:30:00Z":"2026-12-16T00:00:00Z",
      session_close:close, received_at:iso(stamp),valid_until:iso(stamp+58000)
    };
  };
  return {schema:1,request_id:id,quality:"ok",started_at:iso(stamp),fetched_at:iso(stamp),
    quotes: {"000001.KS":quote("KR",171,120),"000002.KS":quote("KR",210,210),
      TST:quote("US",12,10),"KRW=X":quote("FX",1321,1300)},errors:{}};
}
