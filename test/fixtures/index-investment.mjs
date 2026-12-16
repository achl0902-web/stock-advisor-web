// Fictional labels and sources. Never a copy of an official classification.
export function addInvestmentExample(point) {
  point.investment_taxonomy = {
    provider: "합성 투자 분류 검증",
    source_url: "https://example.invalid/investment-taxonomy",
    taxonomy: "합성 투자산업 분류",
    effective_date: "2026-12-10",
  };
  const spec = [
    ["첨단 제조", "광학 장비", "Fictional Official Instruments and Industrial Optical Equipment", "X041"],
    ["보험 서비스", "손해보험 서비스", "Fictional Official Property Insurance", null],
    ["첨단 제조", "컴퓨터 플랫폼", "Fictional Official Computers and Peripheral Components", "X099"],
    ["보험 서비스", "재보험 서비스", "Fictional Official Reinsurance Services", "X105"],
  ];
  const grouped = new Map(), industries = new Map();
  for (const [i,row] of point.rows.entries()) {
    const [group,industry,name,code] = spec[i];
    row.official_sector = { name,code,provider:"합성 공식 출처",source_url:"https://example.invalid/official" };
    row.investment_sector = { group,industry };
    const count = (m, key, extra) => {
      if (!m.has(key)) m.set(key, { ...extra,eligible:0,excluded:0,counts:{ down:0,flat:0,up:0 },sum:0 });
      const stat = m.get(key);
      if (!row.quote) return stat.excluded++;
      const n = row.quote.change_pct;
      stat.eligible++;
      stat.counts[n > 0 ? "up" : n < 0 ? "down" : "flat"]++;
      stat.sum += n;
    };
    count(grouped,group,{sector_group:group});
    count(industries,group + "/" + industry,{industry,group});
  }
  const report = ({ sum,...s }) => ({ ...s,
    change_pct:point.quote_status === "observed_cohort" && s.eligible && !s.excluded ? sum / s.eligible : null });
  point.investment_group_summary = [...grouped.values()].map(report);
  point.investment_industry_summary = [...industries.values()].map(report);
  return point;
}

export function commonSectors(raw) {
  raw.investment_taxonomy.taxonomy = "공통 주식 섹터 v1";
  for (const r of raw.rows) {
    r.investment_sector = r.quote
      ? { group:"미분류", industry:"미분류" }
      : { group:"전자 기술", industry:"합성 부품" };
  }
  const [unknown, known] = raw.investment_group_summary;
  unknown.sector_group = "미분류";
  unknown.change_pct = null;
  known.sector_group = "전자 기술";
  raw.investment_industry_summary = raw.investment_group_summary.map(({sector_group:group,...rest}) =>
    ({...rest, group, industry:group === "미분류" ? group : "합성 부품"}));
}
