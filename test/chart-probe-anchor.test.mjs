import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {observeDeployedChart} from "../test-browser/helpers/chart-oracle.mjs";

const method=(parameter,storeArgument=parameter)=>`setData(${parameter}){this.endReplay(!1),this.store.set(${storeArgument}),this.timeScale.barCount=this.store.length,this.timeScale.rightOffset=this.timeScale.options.rightOffset,this.mainScale.autoScale=!0,this.volumeScale.autoScale=!0,this.invalidate()}`;
const decoy="setData(t){this.endReplay(!1),this.store.set(t),this.invalidate()}";

test("deployed chart probe tolerates identifier renaming and must target exactly the semantic chart method",()=>{
  for (const name of ["t","e","$candles","aa"]) {
    const source=`class Other{${decoy}}class TradingEngine{${method(name)}}`;
    const once=observeDeployedChart(source);
    assert.equal(once.split("window.__f3Chart=").length,2);
    assert.ok(once.includes(`class Other{${decoy}}`),"decoy engine method must not be touched");
    assert.ok(once.includes(`class TradingEngine{setData(${name}){window.__f3Chart=`));
    assert.ok(once.endsWith(`${method(name).slice(method(name).indexOf("{")+1)}}`),"real mutation-free method body is preserved");
  }
  assert.throws(()=>observeDeployedChart(decoy), /must occur once/);
  assert.throws(()=>observeDeployedChart(method("q","other")), /must occur once/);
  assert.throws(()=>observeDeployedChart(method("t")+method("e")), /must occur once/);
});
test("probe finds one engine in the checked-in production asset",()=>{
  const raw=readFileSync(new URL("../assets/sise.js",import.meta.url),"utf8");
  const observed=observeDeployedChart(raw);
  assert.equal(observed.split("window.__f3Chart=").length,2);
});
