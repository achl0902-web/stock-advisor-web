import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cohortObservation, cohortPoint } from "../src/index-cohort.js";
import { indexPoint } from "../src/index-heat.js";
import { INDEX_FEED_SETTING, rememberIndexObservation, stagingCohort, verifiedIndexRows } from "../src/index-board-wire.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/index-cohort-wire.json", import.meta.url)));
const fresh = () => structuredClone(fixture);
const item = wire => wire.indexes.kospi200;
const now = Date.parse("2026-12-16T03:00:00Z");

test("v2 and v1 never substitute receipt time for an official source time", () => {
  const f = fresh(), point = cohortPoint(f, "kospi200", now);
  assert.equal(indexPoint({ index_heatmap: f }, "kospi200", now), null);
  assert.deepEqual(cohortObservation(point, now), {
    receipt: "2026-12-16 11:59:00 ~ 11:59:20 KST", source: null, sourceSession: null, delay: null, prior: false,
  });
  assert.deepEqual([point.total, point.eligible, point.excluded], [4, 2, 2]);
  assert.deepEqual(point.counts, { down: 0, flat: 1, up: 1 });
  assert.equal(point.members.find(r => r.sym === "9SYN02").change, null);
  assert.equal(point.members.find(r => r.sym === "9SYN03").change, 0);
  assert.equal(point.members.find(r => r.sym === "9SYN01").chart, "9SYN01.KS");
  assert.equal(point.members.find(r => r.sym === "9SYN03").sector, "미분류");
  assert.equal(point.sectors.find(s => s.name === "손해보험").members.length, 2);
  assert.equal(point.previous, null);
  assert.ok(point.sectors.every(s => s.change === null), "the producer cannot claim the partial index view");
});

test("optional timestamps and quarter-hour provider labels never move the receipt clock", () => {
  const f = fresh(), raw = item(f);
  raw.cohort.source_as_of = "2026-12-16T02:44:00Z";
  raw.cohort.source_delay_s = 900;
  raw.cohort.source_session = "regular_open";
  raw.previous_trade_date = "2026-12-15";
  raw.return_basis = "verified_previous_close";
  const point = cohortPoint(f, "kospi200", now);
  assert.equal(point.previous, "2026-12-15");
  assert.deepEqual(cohortObservation(point, now), {
    receipt: "2026-12-16 11:59:00 ~ 11:59:20 KST", source: "2026-12-16 11:44:00 KST",
    sourceSession: "정규장 장중 구분", delay: "15분", prior: false,
  });
});

test("missing scope, cap provenance, source times, listings and mismatched totals fail closed", () => {
  for (const mutate of [
    raw => raw.rows.pop(),
    raw => raw.membership.completeness = "estimated",
    raw => raw.classification = null,
    raw => raw.classification.effective_date = "2026-12-17",
    raw => raw.classification.source_url = "javascript:alert(1)",
    raw => raw.weight_basis = "reference_cap",
    raw => raw.counts.flat++,
    raw => raw.rows[1].quote = { change_pct: 0, weight: 1 },
    raw => raw.rows[0].quote.weight = 5,
    raw => raw.rows[0].quote.change_pct = null,
    raw => raw.rows[0].listing = "XKOS",
    raw => raw.rows[1].sym = raw.rows[0].sym,
    raw => raw.rows[1].id = raw.rows[0].id,
    raw => raw.rows[2].sector = "",
    raw => raw.cohort.received_from = "2026-12-16T02:59:21Z",
    raw => raw.cohort.received_to = "2026-12-16T03:00:01Z",
    raw => raw.cohort.source_as_of = "2026-12-16T02:59:21Z",
    raw => raw.cohort.source_delay_s = "-1",
    raw => raw.cohort.source_session = "unknown",
    raw => raw.cohort.valid_until = "2026-12-16T03:00:00Z",
    raw => raw.return_basis = "verified_previous_close",
    raw => raw.previous_trade_date = "2026-12-15",
    raw => raw.sector_summary[0].change_pct = 1.25,
    raw => raw.sector_summary[1].eligible = 1,
  ]) {
    const f = fresh();
    mutate(item(f));
    assert.equal(cohortPoint(f, "kospi200", now), null, String(mutate));
  }
});

test("observed cohorts preserve actual sector breadth, zero, suppression and the unpriced group", () => {
  const f = fresh(), raw = item(f);
  raw.quote_status = "observed_cohort";
  raw.sector_summary[0].change_pct = 1.25;
  let point = cohortPoint(f, "kospi200", now);
  assert.equal(point.sectors.find(s => s.name === "반도체 장비").change, 1.25);
  assert.equal(point.sectors.find(s => s.name === "손해보험").change, null);
  assert.equal(point.sectors.find(s => s.name === "미분류").change, null, "published suppression cannot be overridden");
  delete raw.sector_summary;
  point = cohortPoint(f, "kospi200", now);
  assert.equal(point.sectors.find(s => s.name === "미분류").change, 0);
  raw.rows[1].sector = raw.rows[0].sector;
  raw.rows[1].sector_group = raw.rows[0].sector_group;
  point = cohortPoint(f, "kospi200", now);
  assert.equal(point.sectors.find(s => s.name === "반도체 장비").change, null, "partial sector without policy proof is not colored");
});

test("network v2 requires a separate scoped opt-in, retains roster-only states and expires at the rights deadline", () => {
  const f = fresh(), raw = item(f), opts = { owner:"test-owner", repo:"private", enabled:true, cohort:true };
  const cfg = { ...opts, token:"test-token" };
  const setting = v => ({ getItem: key => key === INDEX_FEED_SETTING ? JSON.stringify(v) : null });
  assert.equal(stagingCohort(cfg, setting(opts)), true);
  assert.equal(stagingCohort(cfg, setting({ ...opts, cohort: "true" })), false);
  assert.equal(stagingCohort({ ...cfg, share: true }, setting(opts)), false);
  assert.equal(stagingCohort(cfg, setting({ ...opts, repo: "another" })), false);
  assert.equal(verifiedIndexRows(f, "KR", now).length, 0);
  assert.equal(verifiedIndexRows(f, "US", now, new Map(), true).length, 0);
  const samples = verifiedIndexRows(f, "KR", now, new Map(), true);
  assert.equal(samples.length, 1);
  const prior = new Map(samples.map(s => [s.id, s]));
  const candidate = fresh();
  item(candidate).cohort.valid_until = "2026-12-16T03:15:00Z";
  assert.equal(verifiedIndexRows(candidate, "KR", now, prior, true).length, 0, "same receipt cannot extend TTL");
  assert.equal(verifiedIndexRows(f, "KR", samples[0].until, prior, true).length, 0);

  for (const row of raw.rows) row.quote = null;
  delete raw.sector_summary;
  Object.assign(raw, { quote_status:"unavailable", return_basis:null, provider:null, source_url:null,
    eligible:0, excluded:4, counts:{ down:0, flat:0, up:0 } });
  Object.assign(raw.cohort, { received_from:null, received_to:null });
  const empty = verifiedIndexRows(f, "KR", now, prior, true)[0];
  assert.equal(empty.point.members.length, 4);
  assert.equal(empty.point.rows.length, 0);
  assert.equal(cohortObservation(empty.point, now).receipt, null);
});

test("같은 미분류를 합치되 제공자 하위 그룹 분모와 실제 가격은 보존한다", () => {
  const f = fresh(), raw = item(f);
  raw.rows.push({ ...raw.rows[2], id:"TEST-BROAD", sym:"9SYN05", name:"합성 넓은 분류만 확인",
    sector_group:"정보기술", quote:{ change_pct:-0.001, weight:1 } });
  raw.membership.instrument_count++;
  raw.eligible++;
  raw.counts.down++;
  raw.sector_summary.push({ sector:null, sector_group:"정보기술", eligible:1, excluded:0,
    counts:{ down:1, flat:0, up:0 }, change_pct:null });
  const point = cohortPoint(f, "kospi200", now);
  assert.equal(point.sectors.length, 3);
  const unknown = point.sectors.find(s => s.name === "미분류");
  assert.equal(unknown.total, 2);
  assert.deepEqual(unknown.counts, { down:1, flat:1, up:0 });
  assert.equal(unknown.change, null);
  raw.sector_summary[3].eligible++;
  assert.equal(cohortPoint(f, "kospi200", now), null);
});

test("수신 시각이 전진해도 알고 있던 원천 시각과 수신 시계는 역행시키지 않는다", () => {
  const f = fresh(), raw = item(f), memory = new Map();
  raw.cohort.source_as_of = "2026-12-16T02:59:00Z";
  const accept = () => verifiedIndexRows(f, "KR", now, memory, true);
  rememberIndexObservation(memory, accept()[0]);
  raw.cohort.source_as_of = null;
  raw.cohort.received_to = "2026-12-16T02:59:30Z";
  rememberIndexObservation(memory, accept()[0]);
  raw.cohort.source_as_of = "2026-12-16T02:58:59Z";
  raw.cohort.received_to = "2026-12-16T02:59:40Z";
  assert.deepEqual(accept(), []);
  raw.cohort.source_as_of = null;
  raw.cohort.received_to = "2026-12-16T02:59:29Z";
  assert.deepEqual(accept(), []);
});

test("v2 공식 업종·그룹의 긴 명칭은 80자까지 허용하며 시세·누락 분모는 그대로 유지한다", () => {
  const industry = "Industrial Instruments for Measurement, Display, and Control";
  const broad = "Electrical Equipment, Components, Instruments, and Related Manufacturing";
  assert.ok(industry.length > 50 && broad.length > 50);
  const f = fresh(), raw = item(f), row = raw.rows[0], summary = raw.sector_summary[0];
  const assign = (sector, group) => {
    row.sector = summary.sector = sector;
    row.sector_group = summary.sector_group = group;
  };
  assign(industry, broad);
  let point = cohortPoint(f, "kospi200", now);
  assert.equal(point.members.find(r => r.id === row.id).sector, industry);
  assert.equal(point.members.find(r => r.id === row.id).broad, broad);
  assert.deepEqual(point.sectors.find(s => s.name === industry).counts, { down:0, flat:0, up:1 });
  assert.deepEqual([point.total, point.eligible, point.excluded], [4,2,2]);
  const atLimit = industry.padEnd(80, "X"), groupAtLimit = broad.padEnd(80, "X");
  assign(atLimit, groupAtLimit);
  assert.ok(cohortPoint(f, "kospi200", now), "exactly 80 ASCII characters are supported");
  assign(atLimit + "X", groupAtLimit);
  assert.equal(cohortPoint(f, "kospi200", now), null, "industry at 81 characters");
  assign(atLimit, groupAtLimit + "X");
  assert.equal(cohortPoint(f, "kospi200", now), null, "broad group at 81 characters");

  const old = JSON.parse(readFileSync(new URL("./fixtures/index-heat-wire.json", import.meta.url)));
  old.indexes.kospi200.rows[0].sector = industry;
  assert.equal(indexPoint({ index_heatmap:old }, "kospi200", now).rows.find(r => r.sym === old.indexes.kospi200.rows[0].sym).sector, "미분류");
});

function applyGroupPolicy(raw) {
  raw.quote_status = "observed_cohort";
  raw.grouping = {
    provider:"합성 상위 분류",
    source_url:"https://example.invalid/grouping",
    taxonomy:"합성 상위 산업 + 검증된 하위 분리",
    effective_date:"2026-12-10",
  };
  raw.rows[2].sector = raw.sector_summary[2].sector = "정밀 계측";
  raw.rows[2].sector_group = raw.sector_summary[2].sector_group = "정보기술";
  raw.sector_summary[0].change_pct = 1.25;
  raw.sector_summary[2].change_pct = 0;
  raw.group_summary = [
    {sector_group:"정보기술",eligible:2,excluded:0,counts:{down:0,flat:1,up:1},change_pct:0.625},
    {sector_group:"금융",eligible:0,excluded:2,counts:{down:0,flat:0,up:0},change_pct:null},
  ];
  return raw;
}

test("명시적인 검증 상위 요약이 있을 때만 서로 겹치지 않는 상위 지도에 원 업종을 연결한다", () => {
  const f = fresh(), raw = applyGroupPolicy(item(f));
  let point = cohortPoint(f, "kospi200", now);
  assert.equal(point.grouping.taxonomy, raw.grouping.taxonomy);
  assert.deepEqual(point.sectors.map(s => [s.name,s.rows.length,s.total,s.change]), [
    ["정보기술",2,2,0.625],["금융",0,2,null],
  ]);
  assert.deepEqual(new Set(point.sectors.flatMap(s => s.members.map(r => r.id))), new Set(raw.rows.map(r=>r.id)));
  assert.equal(point.sectors.flatMap(s => s.members).length, raw.membership.instrument_count);
  assert.deepEqual(point.sectors[0].members.map(r=>r.sector).sort(), ["반도체 장비","정밀 계측"]);
  assert.deepEqual(point.counts, {down:0,flat:1,up:1});
  delete raw.group_summary;
  assert.equal(cohortPoint(f, "kospi200", now), null, "an incomplete upper-policy response cannot claim a grouped map");
  delete raw.grouping;
  point = cohortPoint(f, "kospi200", now);
  assert.equal(point.grouping, null);
  assert.deepEqual(point.sectors.map(s=>s.name).sort(), ["반도체 장비","손해보험","정밀 계측"]);
});

test("상위 분류 출처·중복·분모·누락·수익률을 검산하고 미확인 상위 분류는 색칠하지 않는다", () => {
  for (const mutate of [
    raw => raw.grouping = null,
    raw => raw.grouping.source_url = "http://example.invalid/",
    raw => raw.grouping.effective_date = "2026-12-17",
    raw => raw.group_summary[0].change_pct = 1.25,
    raw => raw.group_summary[0].eligible = 1,
    raw => raw.group_summary[0].counts.up = 2,
    raw => raw.group_summary[1].sector_group = raw.group_summary[0].sector_group,
    raw => raw.group_summary.push({ ...raw.group_summary[0] }),
    raw => raw.group_summary[1].change_pct = 0,
    raw => { raw.rows[0].sector_group = null; raw.sector_summary[0].sector_group = null; },
    raw => raw.group_summary[1].sector_group = null,
    raw => { raw.quote_status = "insufficient_coverage"; raw.sector_summary[0].change_pct = raw.sector_summary[2].change_pct = null; },
    raw => {
      raw.rows[2].quote = null; raw.eligible--; raw.excluded++; raw.counts.flat--;
      Object.assign(raw.sector_summary[2], {eligible:0,excluded:1,counts:{down:0,flat:0,up:0},change_pct:null});
      Object.assign(raw.group_summary[0], {eligible:1,excluded:1,counts:{down:0,flat:0,up:1},change_pct:1.25});
    },
  ]) {
    const f=fresh();
    mutate(applyGroupPolicy(item(f)));
    assert.equal(cohortPoint(f, "kospi200", now), null, String(mutate));
  }
  const f = fresh(), raw = applyGroupPolicy(item(f));
  raw.rows[1].sector_group = raw.rows[3].sector_group = "상위 분류 미확인";
  raw.group_summary[1].sector_group = raw.sector_summary[1].sector_group = "상위 분류 미확인";
  const ungrouped = cohortPoint(f, "kospi200", now).sectors.find(s=>s.name==="상위 분류 미확인");
  assert.equal(ungrouped.members.length, 2);
  assert.equal(ungrouped.change, null);
});
