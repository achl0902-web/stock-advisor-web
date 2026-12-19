import test from "node:test";
import assert from "node:assert/strict";
import {giftComparison} from "../assets/asset-basis-motion.js";
const to="2026-12-08",from="2026-12-04",sum={from,to};
const points=[["2026-12-04",100],["2026-12-05",110],["2026-12-06",125],["2026-12-07",null],["2026-12-08",199]].map(([t,v])=>({t,v}));
test("실제 증여 비교선은 같은 평가일로 조인하고 다른 기간·결측·중복 일자를 꾸며 잇지 않는다",()=>{
  const real=[...points].reverse().filter(p=>p.t!=="2026-12-06").map(p=>({...p,v:p.v??150}));
  assert.deepEqual(giftComparison(points,real,sum,sum),[100,110,null,null,199]);
  assert.equal(giftComparison(points,real,sum,{from,to:"2026-12-09"}),null);
  assert.equal(giftComparison(points,real.concat(real[0]),sum,sum),null);
  assert.equal(giftComparison(points.slice(3),real,sum,sum),null);
  assert.equal(giftComparison(points,real,null,sum),null);
});
