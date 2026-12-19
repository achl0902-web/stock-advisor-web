import test from "node:test";
import assert from "node:assert/strict";
import { fxPriceLayers } from "../assets/fx-layers.js";

const t = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
const period = { from:t[0], to:t[3] };
const sample = () => ({
  t, cur:{ SYN:"USD" }, px:{ SYN:[0,[99,100,101,102]] }, fx:[1000,1005,990,1040],
  price_basis:{ version:1, px:{ SYN:[0,["2026-11-30",...t.slice(0,-1)]] }, fx:[...t] },
  // A genuine USD-market price return does not depend on how much was bought,
  // sold or deposited in either account, nor on position/average cost.
  f:{ main:[0,199000,0,0], bio:[0,0,-9000,0] }, pos:{ main:[[0,{SYN:5}],[1,{SYN:8}]] },
});
test("selected USD price is paired on its source date and translated multiplicatively", () => {
  const { from,to,a,b,local,currency,translated,interaction } = fxPriceLayers(sample(),"SYN",period);
  assert.deepEqual({from,to,a,b}, {from:t[0],to:t[2],a:{price:100,fx:1000},b:{price:102,fx:990}});
  const round = v => Math.round(v * 100) / 100;
  assert.deepEqual([local,currency,translated,interaction].map(round), [2,-1,0.98,-0.02]);
});
test("withholds incomplete, unmatched and synthetic history instead of substituting prices", () => {
  for (const requested of [null,{from:t[1],to:t[1]},{from:"2026-11-30",to:t[3]},
      {from:t[0],to:"2026-12-05"},{from:t[0],to:"지금"},{from:"2026-02-30",to:t[3]}]) {
    assert.equal(fxPriceLayers(sample(),"SYN",requested),null);
  }
  for (const mutate of [
    s=>delete s.price_basis,
    s=>{s.cur.SYN="KRW";},
    s=>{s.price_basis.fx=[t[0],t[0],t[0],t[0]];},
    s=>{s.price_basis.px.SYN[1]=["2026-11-30",t[0],t[0],t[0]];},
    s=>{s.price_basis.px.SYN[0]=1;},
    s=>{s.fx[1]=s.fx[2]=null;},
    s=>{s.px.SYN[1][2]=s.px.SYN[1][3]=Infinity;},
    s=>{s.px.SYN[1][1]=s.px.SYN[1][2]=0;},
  ]) {
    const s=sample(); mutate(s);
    assert.equal(fxPriceLayers(s,"SYN",period),null);
  }
});
test("as of Dec 2 KST, ignores a genuine later slot and rejects a same-slot future US close", () => {
  const s=sample(), asOf={from:t[0],to:t[1]};
  assert.equal(fxPriceLayers(s,"SYN",asOf),null);
  s.px.SYN[1]=[100,102,103,104];
  s.price_basis.px.SYN[1]=[...t]; // US closes published before the actual KST day
  assert.equal(fxPriceLayers(s,"SYN",asOf),null);
  assert.equal(fxPriceLayers(s,"SYN",period),null);
});
test("rejects discrepant copies and never relabels repeats or stale observations as fresh", () => {
  const s=sample();
  s.px.SYN[1]=[99,100,102,103]; // Dec 2 price for Dec 3/4 KST does not agree
  s.price_basis.px.SYN[1]=["2026-11-30",t[0],t[1],t[1]];
  assert.equal(fxPriceLayers(s,"SYN",period),null);
  s.px.SYN[1][3]=102; // identically repeated, doesn't create an extra observation
  assert.equal(fxPriceLayers(s,"SYN",period).to,t[1]);
  s.price_basis.fx=[t[0],t[0],t[1],t[1]]; // missing Dec 2 close; later carried copy not eligible
  assert.equal(fxPriceLayers(s,"SYN",period),null);
});
