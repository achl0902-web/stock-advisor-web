import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cohortPoint } from "../src/index-cohort.js";
import { addInvestmentExample, commonSectors } from "./fixtures/index-investment.mjs";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/index-cohort-wire.json", import.meta.url)));
const rawPoint = f => f.indexes.kospi200;
const now = Date.parse("2026-12-16T03:00:00Z");
const parse = f => cohortPoint(f, "kospi200", now);
function base() {
  const f = structuredClone(fixture);
  rawPoint(f).quote_status = "observed_cohort";
  return f;
}
const forTest = () => {
  const f = base();
  addInvestmentExample(rawPoint(f));
  return f;
};
const original = raw => {
  const { investment_taxonomy, investment_group_summary, investment_industry_summary, rows, ...other } = raw;
  return { ...other, rows:rows.map(({ official_sector, investment_sector, ...r })=>r) };
};
const px = p => p.members.map(({id,name,sector,broad,sym,listing,chart,cap,change}) =>
  ({id,name,sector,broad,sym,listing,chart,cap,change}));
const totals = p => [p.total,p.eligible,p.excluded,p.counts];

test("입증된 별도 투자 분류는 전체를 정확히 한번 나누고 공식 원문/코드/시세/차트를 덮어쓰지 않는다", () => {
  const f = forTest(), row = rawPoint(f).rows[0], untouched = JSON.stringify(f), before = parse(base()), point = parse(f);
  assert.deepEqual(original(rawPoint(f)), rawPoint(base()));
  assert.equal(JSON.stringify(f), untouched);
  assert.deepEqual(px(point), px(before));
  assert.deepEqual(totals(point), totals(before));
  assert.equal(point.investmentTaxonomy.taxonomy, "합성 투자산업 분류");
  assert.equal(point.investmentUnverified, false);
  assert.deepEqual(point.sectors.map(s=>[s.name,s.total,s.rows.length,s.change]), [
    ["첨단 제조",2,2,0.625],["보험 서비스",2,0,null],
  ]);
  assert.equal(point.sectors.flatMap(s=>s.members).length, before.total);
  assert.deepEqual(new Set(point.sectors.flatMap(s=>s.members.map(r=>r.id))),new Set(before.members.map(r=>r.id)));
  const instrument = point.members.find(r => r.id === row.id);
  assert.equal(instrument.official.name,row.official_sector.name);
  assert.equal(instrument.official.code,"X041");
  assert.equal(instrument.official.source,"https://example.invalid/official");
  assert.equal(instrument.investment.industry,"광학 장비");
  assert.equal(instrument.sector,"반도체 장비");
  assert.equal(instrument.chart,"9SYN01.KS");
  const missing = point.members.find(r=>r.sym==="9SYN02");
  assert.equal(missing.change,null);
  assert.equal(missing.official.code,null,"label-only source has no guessed industry code");
  assert.equal(missing.official.name,"Fictional Official Property Insurance");
});

test("불완전하거나 조작된 선택 분류는 모두 기존 공식 화면으로 원자적 폴백한다", () => {
  const baseline = parse(base());
  for (const mutate of [
    r => delete r.investment_taxonomy,
    r => r.investment_taxonomy.source_url = "javascript:example",
    r => r.investment_taxonomy.effective_date = "2026-12-17",
    r => delete r.rows[1].official_sector,
    r => r.rows[1].official_sector.name = "",
    r => r.rows[1].official_sector.source_url = "http://example.invalid",
    r => r.rows[1].official_sector.provider = "",
    r => delete r.rows[1].official_sector.code,
    r => r.rows[0].official_sector.code = 41,
    r => r.rows[0].official_sector.name = "X".repeat(241),
    r => delete r.rows[2].investment_sector,
    r => r.rows[2].investment_sector.group = "못 찾는 그룹",
    r => r.rows[2].investment_sector.industry = "X".repeat(81),
    r => delete r.investment_group_summary,
    r => delete r.investment_industry_summary,
    r => r.investment_group_summary.splice(1),
    r => r.investment_group_summary[1].change_pct = 0,
    r => r.investment_group_summary[0].change_pct = 3,
    r => r.investment_group_summary[0].counts.flat = 2,
    r => r.investment_industry_summary[1].excluded = 0,
    r => r.investment_industry_summary[0].change_pct = 0,
    r => r.investment_industry_summary.push(r.investment_industry_summary[0]),
  ]) {
    const f = forTest();
    mutate(rawPoint(f));
    const point = parse(f);
    assert.ok(point, String(mutate));
    assert.equal(point.investmentTaxonomy, null, String(mutate));
    assert.equal(point.investmentUnverified, true);
    assert.deepEqual(px(point),px(baseline));
    assert.deepEqual(totals(point),totals(baseline));
    assert.deepEqual(point.sectors,baseline.sectors);
    assert.ok(point.members.every(r=>!r.investment&&!r.official),"no selective new labels");
  }
  const f = forTest();
  delete rawPoint(f).investment_taxonomy;
  delete rawPoint(f).investment_group_summary;
  delete rawPoint(f).investment_industry_summary;
  assert.equal(parse(f).investmentTaxonomy,null,"row hints never opt in by themselves");
  assert.equal(parse(f).investmentUnverified,false);
});

test("투자 분류가 있어도 지수 미확인·누락은 가격이나 평균의 새로운 증거가 아니다", () => {
  const f = structuredClone(fixture), raw = rawPoint(f);
  addInvestmentExample(raw);
  let p = parse(f);
  assert.equal(p.quoteStatus,"insufficient_coverage");
  assert.ok(p.investmentTaxonomy);
  assert.ok(p.sectors.every(s=>s.change===null));
  raw.investment_group_summary[0].change_pct = 0.625;
  p = parse(f);
  assert.equal(p.investmentTaxonomy,null);
  raw.rows[0].quote.change_pct = "1.25";
  assert.equal(parse(f),null,"investment data cannot relax the original price gate");
});

test("가격이 전부 없어도 공식 원명과 구성은 보존하고 투자 평균을 만들지 않는다", () => {
  const f = base(), p = rawPoint(f);
  for (const r of p.rows) r.quote = null;
  Object.assign(p, { quote_status:"unavailable", return_basis:null, provider:null, source_url:null,
    eligible:0, excluded:p.rows.length, counts:{ down:0,flat:0,up:0 } });
  Object.assign(p.cohort, { received_from:null, received_to:null });
  delete p.sector_summary;
  addInvestmentExample(p);
  const value = parse(f);
  assert.equal(value.quoteStatus,"unavailable");
  assert.ok(value.investmentTaxonomy);
  assert.equal(value.rows.length,0);
  assert.equal(value.members.length,4);
  assert.equal(value.members.filter(r=>r.official?.name).length,4);
  assert.equal(value.members.find(r=>r.sym==="9SYN01").chart,"9SYN01.KS");
  assert.ok(value.sectors.every(g=>g.change===null&&g.rows.length===0));
});

test("공통 섹터에서 미분류도 면적·전체 등락에 포함하고 임의 평균은 거부한다", () => {
  const f = forTest(), raw = rawPoint(f), before = parse(f);
  commonSectors(raw);
  const point = parse(f);
  assert.equal(point.investmentTaxonomy.unclassified, 2);
  assert.deepEqual(px(point), px(before));
  assert.deepEqual(totals(point), totals(before));
  assert.equal(point.sectors.find(s => s.name === "미분류").change, null);
  raw.investment_group_summary[0].change_pct = 0.625;
  assert.equal(parse(f).investmentUnverified, true);
});
