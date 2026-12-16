import { indexFormat, indexMember, indexNames } from "./index-heat.js";

const { zones, num, plain, day, href, dateAt, utc, zero, sign } = indexFormat;
const present = value => value !== null && value !== undefined;
const statuses = new Set(["observed_cohort", "unavailable", "insufficient_coverage"]);
const bases = new Set(["verified_previous_close", "undated_provider_reference"]);
const sessions = new Set(["regular_open", "regular_close"]);
const weights = new Set(["reference_cap", "equal_cell"]);
const keys = ["down", "flat", "up"];
// Match the v2 publisher's official industry classification label limit.
// The separate legacy schema keeps its existing sector label validation.
const industryLabel = value => plain(value, 80);
const matches = (counts, supplied) => keys.every(k => counts[k] === supplied?.[k]);
const validReturn = n => Number.isFinite(n) && n > -100 && n <= 10_000;
const blankTime = value => value === null;
const korean = new Intl.Collator("ko-KR", { numeric: true });
const bySize = (a, b) => (b.cap ?? 0) - (a.cap ?? 0) || korean.compare(a.name, b.name) || a.id.localeCompare(b.id);
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/;

function isoDate(value) {
  const t = typeof value === "string" && iso.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(t) && value.slice(0, 10) === new Date(t).toISOString().slice(0, 10) ? t : null;
}
function provenance(value, traded, taxonomy = false) {
  const provider = plain(value?.provider, 80), source = href(value?.source_url);
  const name = taxonomy && plain(value?.taxonomy, 90);
  return provider && source && (!taxonomy || name) && day(value.effective_date) && value.effective_date <= traded
    ? { provider, source, effective: value.effective_date, taxonomy: name || null } : null;
}

// Fixed, additive KR-only observation profile. Observed master receipt is
// not the effective date of its reference capitalization or a price clock.
const undatedCapBasis = "provider_reference_date_unknown";
const kisMasterSource = "https://new.real.download.dws.co.kr/common/master/";
function capProvenance(value, traded, market, weight, now) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const hasReferenceMarker = Object.hasOwn(value,"basis") || Object.hasOwn(value,"observed_at");
  if (!hasReferenceMarker) return provenance(value,traded);
  const observedAt = isoDate(value.observed_at);
  if (market !== "KR" || weight !== "reference_cap" || Object.keys(value).length !== 5 ||
      value.basis !== undatedCapBasis || value.provider !== "KIS" || value.source_url !== kisMasterSource ||
      value.effective_date !== null || observedAt === null || observedAt > now) return null;
  return { provider:value.provider, source:value.source_url, effective:null, taxonomy:null,
    dateBasis:undatedCapBasis, observedAt };
}

function readTiming(raw, market, now) {
  const c = raw.cohort, available = raw.quote_status !== "unavailable";
  if (!c || typeof c !== "object") return null;
  const from = utc(c.received_from, now, market, raw.trade_date);
  const to = utc(c.received_to, now, market, raw.trade_date);
  const until = isoDate(c.valid_until);
  const asOf = utc(c.source_as_of, now, market, raw.trade_date);
  if (until === null || until <= now
    || available && (from === null || to === null || from > to || to >= until)
    || !available && (!blankTime(c.received_from) || !blankTime(c.received_to) || !blankTime(c.source_as_of)
      || !blankTime(c.source_delay_s) || !blankTime(c.source_session))
    || !blankTime(c.source_as_of) && (asOf === null || to === null || asOf > to)
    || !blankTime(c.source_delay_s) && !num(c.source_delay_s)
    || !blankTime(c.source_session) && !sessions.has(c.source_session)) return null;
  return { from, to, sourceAt: asOf, delay: c.source_delay_s, sourceSession: c.source_session, until };
}

function safeMean(values) {
  const sum = values.reduce((a, b) => a + b.change, 0);
  const magnitude = values.reduce((a, b) => a + Math.abs(b.change), 0);
  return Math.abs(sum) <= Number.EPSILON * magnitude * values.length ? 0 : sum / values.length;
}

const UNKNOWN_ROOT = "상위 분류 미확인";
const broadKey = group => group === UNKNOWN_ROOT ? null : group;
const sortedSectors = (a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity)
  || b.cap - a.cap || korean.compare(a.name, b.name);

// The producer must explicitly attest a separately published broad
// partition. Partial sector_group tags alone never change the current UI.
function upperSectors(raw, grouping, members, observed, groupName = row => row.broad) {
  if (!grouping || !Array.isArray(raw.group_summary)) return null;
  const groups = new Map(), checked = new Set();
  for (const row of members) {
    const key = broadKey(groupName(row));
    if (!groups.has(key)) groups.set(key, { name: key ?? UNKNOWN_ROOT,
      rows: [], members: [], cap: 0, total: 0, counts: zero(), change: null });
    const group = groups.get(key);
    group.members.push(row);
    group.total++;
    if (row.change === null) continue;
    group.rows.push(row);
    group.cap += row.cap;
    sign(group.counts, row.change);
  }
  if (raw.group_summary.length !== groups.size) return null;
  for (const summary of raw.group_summary) {
    const label = industryLabel(summary?.sector_group);
    if (!summary || !label) return null;
    const key = broadKey(label), group = groups.get(key);
    if (!group || checked.has(key) || summary.eligible !== group.rows.length
      || summary.excluded !== group.total - group.rows.length || !matches(group.counts, summary.counts)) return null;
    checked.add(key);
    if (summary.change_pct !== null) {
      if (!key || !observed || !group.total || group.rows.length !== group.total || !validReturn(summary.change_pct)
        || Math.abs(summary.change_pct - safeMean(group.rows)) > 1e-9) return null;
      group.change = safeMean(group.rows);
    }
    group.rows.sort(bySize);
    group.members.sort(bySize);
  }
  return [...groups.values()].sort(sortedSectors);
}

function officialSector(raw) {
  const name = plain(raw?.name, 240), provider = plain(raw?.provider, 80), source = href(raw?.source_url);
  const code = raw?.code === null ? null : plain(raw?.code, 40);
  if (!name || !provider || !source || raw.code !== null && !code) return null;
  return { name, code, provider, source };
}

function verifyInvestmentIndustries(summary, members, observed) {
  if (!Array.isArray(summary)) return false;
  const groups = new Map(), keyFor = (industry, group) => JSON.stringify([industry, group]);
  for (const row of members) {
    const key = keyFor(row.investment.industry, row.investment.group);
    if (!groups.has(key)) groups.set(key, { total:0, rows:[], counts:zero() });
    const sector = groups.get(key);
    sector.total++;
    if (row.change === null) continue;
    sector.rows.push(row);
    sign(sector.counts, row.change);
  }
  if (summary.length !== groups.size) return false;
  for (const entry of summary) {
    const industry = industryLabel(entry?.industry), group = industryLabel(entry?.group);
    const id = keyFor(industry, group), sector = groups.get(id);
    if (!industry || !group || !sector || entry.eligible !== sector.rows.length
      || entry.excluded !== sector.total - sector.rows.length || !matches(sector.counts, entry.counts)) return false;
    if (entry.change_pct !== null && (!observed || !broadKey(group) || industry === "미분류" || !sector.total
      || sector.rows.length !== sector.total || !validReturn(entry.change_pct)
      || Math.abs(entry.change_pct - safeMean(sector.rows)) > 1e-9)) return false;
    groups.delete(id);
  }
  return groups.size === 0;
}

// Investment sectors are optional annotations, never replacements for the
// wire's original industries, source records, chart identities or quotes.
function investmentView(raw, classification, members, observed) {
  const taxonomy = provenance(raw.investment_taxonomy, raw.trade_date, true);
  if (!taxonomy || !classification) return null;
  const annotations = new Map(raw.rows.map(r => [r.id, r]));
  const common = taxonomy.taxonomy === "공통 주식 섹터 v1";
  const parents = new Map();
  const annotated = [];
  for (const row of members) {
    const meta = annotations.get(row.id);
    const official = officialSector(meta?.official_sector);
    const industry = industryLabel(meta?.investment_sector?.industry);
    const group = industryLabel(meta?.investment_sector?.group);
    if (!official || !industry || !group) return null;
    if (common) {
      if ((industry === "미분류") !== (group === "미분류") || group === UNKNOWN_ROOT
        || parents.has(industry) && parents.get(industry) !== group) return null;
      parents.set(industry, group);
    }
    annotated.push({ ...row, official, investment: { industry, group } });
  }
  const sectors = upperSectors({ group_summary: raw.investment_group_summary }, taxonomy,
    annotated, observed, r => r.investment.group);
  if (!sectors || !verifyInvestmentIndustries(raw.investment_industry_summary, annotated, observed)) return null;
  if (common) {
    const unknown = sectors.find(s => s.name === "미분류");
    if (unknown && unknown.change !== null) return null;
    taxonomy.unclassified = unknown?.total ?? 0;
  }
  return { taxonomy, sectors, members: annotated, rows: annotated.filter(row => row.change !== null) };
}

// Receipt cohorts never run through indexPoint() or the verified v1
// price calendar. Receipt time and provider market time have different meanings.
export function cohortPoint(wire, id, now = Date.now()) {
  if (wire?.schema !== 2 || !Object.hasOwn(indexNames, id)) return null;
  const [label, market] = indexNames[id], raw = wire.indexes?.[id], m = raw?.membership;
  const status = raw?.quote_status, available = status !== "unavailable";
  const roster = provenance(m, raw?.trade_date);
  const classification = provenance(raw?.classification, raw?.trade_date, true);
  const capitalization = capProvenance(raw?.capitalization, raw?.trade_date, market, raw?.weight_basis, now);
  const hasUpper = present(raw?.group_summary) || present(raw?.grouping);
  const grouping = provenance(raw?.grouping, raw?.trade_date, true);
  const provider = plain(raw?.provider, 80), source = href(raw?.source_url);
  if (!raw || raw.id !== id || raw.market !== market || !statuses.has(status)
    || !day(raw.trade_date) || raw.trade_date > dateAt(now, market)
    || !roster || m.completeness !== "verified" || !num(m.instrument_count) || m.instrument_count < 1
    || !Array.isArray(raw.rows) || raw.rows.length !== m.instrument_count
    || !num(raw.eligible) || !num(raw.excluded) || raw.eligible + raw.excluded !== m.instrument_count
    || available && (!bases.has(raw.return_basis) || !provider || !source || !weights.has(raw.weight_basis) || raw.eligible < 1)
    || !available && (raw.eligible !== 0 || raw.return_basis !== null || raw.provider !== null || raw.source_url !== null)
    || raw.return_basis === "verified_previous_close" && (!day(raw.previous_trade_date) || raw.previous_trade_date >= raw.trade_date)
    || raw.return_basis !== "verified_previous_close" && raw.previous_trade_date !== null
    || raw.classification !== null && !classification || raw.capitalization !== null && !capitalization
    || hasUpper && (!classification || !grouping)
    || raw.weight_basis === "reference_cap" && !capitalization) return null;
  const timing = readTiming(raw, market, now);
  if (!timing) return null;

  const members = [], rows = [], ids = new Set(), listings = new Set(), groups = new Map(), counts = zero();
  const policyGroups = new Map(), policyKey = (sector, broad) => JSON.stringify([sector, broad]);
  for (const input of raw.rows) {
    const row = indexMember(input, id), q = input?.quote;
    const granular = industryLabel(input?.sector), broad = industryLabel(input?.sector_group);
    if (!row || ids.has(row.id) || listings.has(row.listing + ":" + row.sym)
      || input.sector !== null && (!classification || !granular)
      || present(input.sector_group) && (!classification || !broad) || hasUpper && !broad
      || q !== null && (!q || !available || !validReturn(q.change_pct)
        || !Number.isFinite(q.weight) || q.weight <= 0 || raw.weight_basis === "equal_cell" && q.weight !== 1)) return null;
    ids.add(row.id);
    listings.add(row.listing + ":" + row.sym);
    const sector = granular || "미분류";
    Object.assign(row, { sector, broad, change: q === null ? null : q.change_pct, cap: q === null ? null : q.weight });
    if (!groups.has(sector)) groups.set(sector, { name: sector, policyKeys: new Set(),
      rows: [], members: [], cap: 0, total: 0, counts: zero(), change: null });
    const group = groups.get(sector);
    const key = policyKey(granular, broad);
    if (!policyGroups.has(key)) policyGroups.set(key, { rows: [], total: 0, counts: zero() });
    const sub = policyGroups.get(key);
    members.push(row);
    group.members.push(row);
    group.policyKeys.add(key);
    group.total++;
    sub.total++;
    if (q !== null) {
      rows.push(row);
      group.rows.push(row);
      group.cap += row.cap;
      sub.rows.push(row);
      sign(sub.counts, row.change);
      sign(group.counts, row.change);
      sign(counts, row.change);
    }
  }
  if (rows.length !== raw.eligible || !matches(counts, raw.counts)
    || !Number.isFinite(rows.reduce((cap, r) => cap + r.cap, 0))) return null;

  // Verify publisher coverage at its original (industry, broad group)
  // granularity, then combine unknown industries into one “미분류” UI section.
  const published = raw.sector_summary;
  if (present(published) && (!Array.isArray(published) || published.length !== policyGroups.size)) return null;
  const summaries = new Map();
  for (const s of published ?? []) {
    if (!s || s.sector !== null && !industryLabel(s.sector)
      || present(s.sector_group) && !industryLabel(s.sector_group)) return null;
    const key = policyKey(s.sector, s.sector_group ?? null);
    const known = policyGroups.get(key);
    if (!known || summaries.has(key)
      || s.eligible !== known.rows.length || s.excluded !== known.total - known.rows.length || !matches(known.counts, s.counts)
      || s.change_pct !== null && (status !== "observed_cohort" || !known.rows.length || !validReturn(s.change_pct)
        || Math.abs(s.change_pct - safeMean(known.rows)) > 1e-9)) return null;
    summaries.set(key, s);
  }
  const industries = [...groups.values()].map(({ policyKeys, ...s }) => {
    const reliable = status === "observed_cohort" && s.rows.length > 0 && (present(published)
      ? [...policyKeys].every(key => summaries.get(key)?.change_pct !== null)
      : s.rows.length === s.total);
    return { ...s, rows: s.rows.sort(bySize), members: s.members.sort(bySize), change: reliable ? safeMean(s.rows) : null };
  }).sort(sortedSectors);
  const originalSectors = hasUpper ? upperSectors(raw, grouping, members, status === "observed_cohort") : industries;
  if (!originalSectors) return null;
  const wantsInvestment = present(raw.investment_taxonomy) || present(raw.investment_group_summary)
    || present(raw.investment_industry_summary);
  const investment = wantsInvestment ? investmentView(raw, classification, members, status === "observed_cohort") : null;

  return { label, id, market, measured: true, at: timing.to, ...timing,
    date: raw.trade_date, previous: raw.previous_trade_date, session: "cohort", quoteStatus: status,
    returnBasis: raw.return_basis, basis: raw.weight_basis, provider, source, classification, capitalization, grouping,
    investmentTaxonomy: investment?.taxonomy ?? null, investmentUnverified: wantsInvestment && !investment,
    rosterProvider: roster.provider, rosterSource: roster.source, effective: roster.effective,
    total: m.instrument_count, eligible: raw.eligible, excluded: raw.excluded, counts,
    rows: (investment?.rows ?? rows).sort(bySize), members: (investment?.members ?? members).sort(bySize),
    sectors: investment?.sectors ?? originalSectors };
}

function stamp(at, market, full = true) {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: zones[market],
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(at);
  return full ? dateAt(at, market) + " " + time : time;
}

export function cohortObservation(point, now = Date.now()) {
  const zone = point.market === "KR" ? "KST" : "ET";
  const duration = point.delay;
  const receipt = point.to === null ? null : stamp(point.from, point.market) + " ~ " + stamp(point.to, point.market, false) + " " + zone;
  return { receipt, source: point.sourceAt === null ? null : stamp(point.sourceAt, point.market) + " " + zone,
    sourceSession: point.sourceSession === "regular_close" ? "정규장 마감 구분" : point.sourceSession === "regular_open" ? "정규장 장중 구분" : null,
    delay: duration === null ? null : duration === 0 ? "지연 없음" : duration % 60 === 0 ? duration / 60 + "분" : duration + "초",
    prior: point.date < dateAt(now, point.market) || (point.to !== null && now - point.to > 120_000) };
}
