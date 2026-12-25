import test from "node:test";
import assert from "node:assert/strict";
import { indexChart } from "../src/index-heat.js";
test("국내 원본에 차트가 없을 때 동일 코드·시장·허용된 기존 문서만 선택한다", () => {
  const item = {kind:"heat",country:"KR",sym:"000123.KS",col:"heatbars",doc:"kr-2"};
  const parsed = {chart:null,localChart:"000123.KS"};
  const files = new Map([["heatbars--kr-2.json","blob"]]);
  const resolve = (r=parsed,v=item,f=files,country="KR") => indexChart(r,country,new Map([["000123.KS",v]]),f);
  assert.equal(resolve(),"000123.KS");
  assert.equal(resolve(parsed,item,null),null,"the staging candidate cannot infer charts");
  assert.equal(resolve(parsed,item,new Map()),null,"no published archive");
  assert.equal(resolve(parsed,item,files,"US"),null);
  for(const bad of [
    {...item,sym:"000125.KS"},{...item,sym:"000123.KQ"},{...item,country:"US"},{...item,kind:"macro"},
    {...item,col:"bars"},{...item,doc:123},{...item,doc:"../kr-2"},
  ]) assert.equal(resolve(parsed,bad),null);
  const q={chart:null,localChart:"000123.KQ"};
  assert.equal(resolve(q),null,"an existing KOSPI chart cannot satisfy a KOSDAQ constituent");
  const qWatch = {...item,sym:"000123.KQ",kind:"watch",col:"bars",doc:"kq-1"};
  const recent = new Map([["barsrecent--kq-1.json","actual-archive-on-tree"]]);
  assert.equal(indexChart(q,"KR",new Map([[qWatch.sym,qWatch]]),recent),"000123.KQ");
});
