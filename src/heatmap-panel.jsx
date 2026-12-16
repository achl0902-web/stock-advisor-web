import * as React from "react";
import { TreemapChart } from "@funnest/charts-react";
import { treemap } from "@funnest/charts-viz";
import { heatChange, heatSample, heatStocks } from "./heatmap.js";
import { indexNames, indexObservation, indexPoint, indexWeight } from "./index-heat.js";
import { cohortObservation, cohortPoint } from "./index-cohort.js";
import { indexArea, industriesOf, nestedLayout } from "./index-nested.js";
import { SAMPLE_US, useIndexBoard } from "./use-index-board.js";
import { useKrMarketIndex } from "./use-kr-market-index.js";

const tone = v => v > 0 ? "is-up" : v < 0 ? "is-down" : "is-flat";
const markets = [["us", "미국 주요 종목"], ["kr", "코스피 주요 종목"]];
const marketChoices = [...markets, ["kr-index", "국내 지수"]];
const modes = [["sector", "섹터별"], ["stock", "종목별"]];
const directions = [["down", "하락"], ["flat", "보합"], ["up", "상승"]];

function capText(value, market) {
  const kr = market === "kr";
  const v = value / (kr ? 1e12 : 1e9);
  const n = v.toLocaleString("ko-KR", { maximumFractionDigits: v < 10 ? 2 : 0 });
  return kr ? n + "조원" : "$" + n + "B";
}

// Funnest's default RGB interpolation only accepts hex literals. CSS mixing
// keeps our theme tokens live; opacity is not applied to the text itself.
function tileFill(change) {
  if (!change) return "var(--raised)";
  const strength = .28 + .72 * Math.min(1, Math.abs(change) / 4);
  const color = change > 0 ? "var(--up)" : "var(--down)";
  return `color-mix(in srgb, ${color} calc(var(--heat-depth) * ${strength}), var(--panel))`;
}

function Switch({ label, options, current, choose, className }) {
  return <div className={className} role="group" aria-label={label}>
    {options.map(([id, text]) => <button key={id} type="button"
      aria-pressed={id === current} onClick={() => choose(id)}>{text}</button>)}
  </div>;
}

function Breadth({ label, counts, localized, coverage }) {
  const total = counts.down + counts.flat + counts.up;
  if (!total) return null;
  return <div className="heat-breadth" role="group" aria-label={label + " 종목 등락 분포"}>
    {coverage && <p className="heat-guide">유효 {shareNumber(total)}/{shareNumber(coverage)} · 시세 누락 {shareNumber(coverage - total)}</p>}
    <div className="heat-rail" aria-hidden="true">
      {directions.map(([id]) => <i key={id} className={"is-" + id}
        style={{ width: counts[id] * 100 / total + "%" }} />)}
    </div>
    <div className="heat-counts">{directions.map(([id, text]) =>
      <span className={"is-" + id} key={id}>{text} <b>{localized ? counts[id].toLocaleString("ko-KR") : counts[id]}</b></span>)}</div>
  </div>;
}

function focusAtCenter(element) {
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "center" });
}

function SectorMap({ sectors, open, label = "섹터별 시가총액과 등락률" }) {
  const host = React.useRef(null), focusedTile = React.useRef(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  React.useLayoutEffect(() => {
    const measure = () => {
      const { width, height } = host.current.getBoundingClientRect();
      if (!width || !height) return;
      const active = document.activeElement;
      if (host.current.contains(active)) focusedTile.current = active;
      setSize({ width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  // Font zoom and a late font load can change the label even if the tile
  // itself does not resize. Keep only whole lines that fit; all values are
  // also available on the button's accessible name and in the list below.
  React.useLayoutEffect(() => {
    // A rotated phone can shrink the focused tile below the tap threshold.
    // Preserve the sector via its full-size list button instead of losing focus.
    const old = focusedTile.current;
    focusedTile.current = null;
    if (old && !old.isConnected && document.activeElement === document.body) {
      const list = host.current.closest(".heat-body").querySelectorAll(".heat-list button");
      const next = [...list].find(el => el.dataset.sector === old.dataset.sector);
      if (next && !next.disabled) focusAtCenter(next);
    }
    const labels = host.current.querySelectorAll(".heat-tile-text");
    const fit = () => {
      for (const label of labels) {
        const box = label.parentElement;
        if (!box.clientWidth) continue;
        let room = box.clientHeight - 2;
        for (const line of label.children) {
          const fits = line.offsetWidth <= box.clientWidth - 2 && line.offsetHeight <= room;
          line.toggleAttribute("data-overflow", !fits);
          if (fits) room -= line.offsetHeight + 2;
        }
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    for (const label of labels) for (const line of label.children) observer.observe(line);
    return () => observer.disconnect();
  }, [sectors, size]);
  const rectangles = treemap(sectors.map((s, id) => ({ id: String(id), value: s.cap })),
    size.width, size.height, 3);
  return <div ref={host} className="heat-map" role="group" aria-label={label}>
    {rectangles.map(({ id, x, y, width, height }) => {
      const index = Number(id), item = sectors[index], value = heatChange(item.change);
      const style = { left: x, top: y, width, height, background: tileFill(item.change) };
      // Do not enlarge small sectors and distort cap proportions. The full list
      // has a 44px button for every sector, including the tiniest fragments.
      if (width < 44 || height < 44) return <span className="heat-tile" key={item.name}
        style={style} aria-hidden="true" />;
      const compact = item.name.length * 12 > width - 6;
      const label = compact ? `${index + 1}위` : item.name;
      const description = `${item.name} ${value} · ${item.rows.length}종목`;
      return <button key={item.name} type="button" style={style} className="heat-tile" data-sector={item.name}
        onClick={event => open(item, event.currentTarget)}
        aria-label={description + " 보기"} title={description}>
        <span aria-hidden="true" className="heat-tile-text">
          <b>{label}</b>
          {width >= 52 && width >= value.length * 8 && <strong>{value}</strong>}
          {width >= 116 && height >= 112 && <small>{item.rows.length}종목</small>}
        </span>
      </button>;
    })}
  </div>;
}

function SectorList({ sectors, open, roster = false, grouping = false, investment = false }) {
  return <div className="heat-list">
    <h3 className="heat-columns"><span>{investment ? "투자 분류" : grouping ? "상위 분류" : "섹터"}</span><span>{roster ? "유효/구성" : "집계 종목"}</span><span>등락률</span></h3>
    <ol aria-label={investment ? "전체 투자 분류, 평균이 확인된 그룹 먼저" : grouping ? "전체 상위 분류, 평균이 확인된 그룹 먼저" : roster ? "전체 섹터, 평균이 확인된 섹터 먼저" : "전체 섹터 등락률 순"}>
      {sectors.map((s, i) => <li key={s.name}>
        <button type="button" data-sector={s.name} disabled={!roster && !s.rows.length} onClick={event => open(s, event.currentTarget)}>
          <span className="heat-name"><small>{roster ? (s.change === null ? "·" : i + 1) : s.rows.length ? i + 1 : "·"}</small>{s.name}</span>
          <span className="heat-sub">{roster ? `${s.rows.length}/${s.total}` : s.rows.length === s.total ? s.total : `${s.rows.length}/${s.total}`}</span>
          <b className={roster && s.change === null ? "heat-missing" : tone(s.change)}>{heatChange(s.change)}</b>
          {(roster || s.rows.length > 0) && <span className="heat-arrow" aria-hidden="true">›</span>}
        </button>
      </li>)}
    </ol>
  </div>;
}

function StockList({ rows, registry, market, pick, active, closed }) {
  return <div className="heat-list">
    <h3 className="heat-columns"><span>종목</span><span>참고 시총</span><span>등락률</span></h3>
    <ol aria-label="종목별 등락률">
      {rows.map(row => {
        const change = closed ? row.chg_raw : row.chg;
        const available = registry.has(row.sym);
        return <li key={row.sym}>
          <button type="button" disabled={!available} aria-current={active === row.sym ? "true" : undefined}
            onClick={event => pick(row.sym, event.currentTarget)}>
            <span>{row.name}<small className="heat-code">{row.sym}{!available && " · 차트 미확인"}</small></span>
            <span className="heat-sub">{capText(row.cap, market)}</span>
            <b className={tone(change)}>{heatChange(change)}</b>
            {available && <span className="heat-arrow" aria-hidden="true">›</span>}
          </button>
        </li>;
      })}
    </ol>
  </div>;
}

const reasons = { missing: "시세 누락", no_cap: "시총 미확인", no_volume: "거래량 미확인",
  invalid: "가격 미확인", duplicate: "중복", calendar: "거래일 미확인", wrong_market: "시장 불일치" };

function Basis({ sample, selected, stockView }) {
  const omitted = selected?.excluded ?? sample.excluded;
  const valid = selected?.rows.length ?? sample.valid;
  const total = selected?.total ?? sample.total;
  return <div className="heat-basis">
    <details>
      <summary>
        <span className="heat-status">
          <span>{sample.date} 종가</span>
          <span>표본 {valid}/{total}종목</span>
          {omitted.length > 0 && <span className="heat-warning">{omitted.length}개 제외</span>}
        </span>
        <span className="heat-method">집계 기준</span>
      </summary>
      <p>시장 전체가 아닌 선정 종목 기준입니다. 현지 {sample.previous} → {sample.date} 정규장 수정종가(Yahoo Finance)를 비교합니다.</p>
      {stockView
        ? <p>종목 지도와 목록은 장중 시세를 포함할 수 있지만, 이 분포는 정규장 종가만 비교합니다.</p>
        : <p>섹터는 자체 분류이며 등락률은 유효 종목의 단순평균입니다. 면적은 참고 시총 합계로, 종가 시점의 시총과 다를 수 있습니다. 등락률의 절댓값이 4% 이상이면 가장 진합니다.</p>}
      <p>한 종목을 한 번만 세며 반올림 전 등락률이 정확히 0일 때만 보합입니다.{!stockView && " 미분류는 별도 묶음입니다."}</p>
      {omitted.length > 0 && <p>제외: {omitted.map(r =>
        (typeof r.name === "string" && r.name || r.sym) + " (" + (reasons[r.reason] || "미확인") + ")").join(", ")}</p>}
    </details>
    {sample.stale && <p className="heat-warning" role="status">이전 종가 · {sample.expected > sample.date
      ? sample.expected + " 종가 미확인" : "최신 종가 미확인"}</p>}
  </div>;
}

function SectorPane({ sample, ...stock }) {
  const [name, setName] = React.useState(null);
  const back = React.useRef(null), origin = React.useRef(null), container = React.useRef(null);
  const selected = sample?.sectors.find(s => s.name === name && s.rows.length);
  React.useLayoutEffect(() => {
    if (selected) {
      focusAtCenter(back.current);
    } else if (origin.current) {
      const target = origin.current.isConnected ? origin.current : container.current;
      focusAtCenter(target);
      origin.current = null;
      setName(null);
    }
  }, [selected?.name]);
  function open(sector, target) {
    origin.current = target;
    setName(sector.name);
  }
  return <div ref={container} className="heat-sample" tabIndex={-1}
    onKeyDown={event => {
      if (selected && event.key === "Escape") { event.preventDefault(); setName(null); }
    }}>
    {!sample ? <p className="heat-empty" role="status">같은 거래일의 종가를 확인할 수 없어 섹터 등락과 종목 수 집계를 보류했어요. 종목별 보기에서 개별 시세를 확인하세요.</p> : <>
      {selected && <div className="heat-detail">
        <button ref={back} type="button" onClick={() => setName(null)}>‹ 전체 섹터</button>
        <h3>{selected.name} <b className={tone(selected.change)}>{heatChange(selected.change)}</b></h3>
      </div>}
      <Basis sample={sample} selected={selected} />
      <div hidden={!!selected}>
        <p className="heat-guide">면적은 참고 시총 · 색은 동일가중 등락률</p>
        <div className="heat-body">
          <div>
            <SectorMap sectors={sample.sectors} open={open} />
            <Breadth label="전체 표본" counts={sample.counts} />
          </div>
          <SectorList sectors={sample.sectors} open={open} />
        </div>
      </div>
      {selected && <>
        <Breadth label={selected.name} counts={selected.counts} />
        <p className="heat-guide">종목을 누르면 차트가 열립니다. 차트에는 장중 시세가 반영될 수 있어요.</p>
        <StockList {...stock} rows={selected.rows} closed />
      </>}
    </>}
  </div>;
}

function StockBreadth({ sample, mapDates }) {
  const different = sample && [...mapDates].find(date => date && date !== sample.date);
  const mapBasis = different && (mapDates.size === 1
    ? `지도 ${different.slice(5).replace("-", "/")} 시세와 다른 기준`
    : "지도에는 다른 거래일 시세도 포함");
  return <section className="heat-stock-breadth" aria-labelledby="heat-close-breadth">
    <h3 id="heat-close-breadth">정규장 종가 등락 분포</h3>
    {sample ? <>
      <Basis sample={sample} stockView />
      {mapBasis && <p className="heat-guide">{mapBasis}</p>}
      <Breadth label="전체 표본" counts={sample.counts} />
    </> : <p className="heat-guide" role="status">같은 거래일의 종가를 확인할 수 없어 집계를 보류했어요.</p>}
  </section>;
}

function StockPane({ rows, sample, ...stock }) {
  const host = React.useRef(null);
  if (!rows.length) return <p className="heat-empty" role="status">표시할 종목 시세가 없어요.</p>;
  const dates = new Set(rows.map(r => r.date));
  const date = dates.size > 1 ? "종목별 가격일 다름" : rows[0].date || "가격일 미확인";
  return <div>
    <p className="heat-guide">{date} · 선정 {rows.length}종목 · 장중 포함 가능 · 선택 시 차트</p>
    <div className="heat-body heat-stock-body">
      <div ref={host}>
        <TreemapChart
          data={rows.map(r => ({ id: r.sym, label: r.name, value: r.cap, change: r.chg }))}
          height={420} gap={2} radius={4} upColor="var(--up-ink)" downColor="var(--down-ink)"
          getColor={item => tileFill(item.change)}
          valueFormatter={value => capText(value, stock.market)}
          changeFormatter={heatChange}
          onItemClick={item => stock.pick(item.id, host.current.querySelector("svg"))}
          aria-label="시가총액과 등락률 히트맵 · 방향키로 종목 선택, Enter로 차트 열기"
        />
        <StockBreadth sample={sample} mapDates={dates} />
      </div>
      <StockList {...stock} rows={rows} />
    </div>
  </div>;
}

function SampleHeatmapPanel({ snap, indexExpired, krMarket, ...stock }) {
  const [market, chooseMarket] = React.useState("us");
  const [mode, chooseMode] = React.useState(() => snap.heat_meta ? "sector" : "stock");
  return <section className="heat" aria-labelledby="heat-h">
    <div className="heat-toolbar">
      <header className="heat-head">
        <h2 id="heat-h" className="panel-h">시장 히트맵</h2>
        <Switch label="히트맵 보기" className="heat-mode" current={mode} choose={chooseMode} options={modes} />
      </header>
      <Switch label="히트맵 시장" className={krMarket ? "heat-market heat-index-picker heat-kr-picker" : "heat-market"}
        current={market} choose={next=>{ if(next==="kr-index") krMarket.open(); else { krMarket?.clear(); chooseMarket(next); } }}
        options={krMarket ? marketChoices : markets} />
    </div>
    {indexExpired && <p className="heat-warning heat-guide" role="status">지수 시세의 유효 기간이 지나 기존 표본을 표시합니다.</p>}
    {krMarket?.notice && <p className="heat-guide" role="status">{krMarket.notice}</p>}
    <SampleHeatmapContent {...stock} snap={snap} market={market} mode={mode} />
  </section>;
}

function SampleHeatmapContent({ snap, market, mode, ...stock }) {
  const [, refreshClock] = React.useReducer(n => n + 1, 0);
  const sample = heatSample(snap, market);
  const rows = heatStocks(snap, market);
  React.useEffect(() => {
    const due = sample?.deadline - Date.now();
    if (due > 0 && due < 2147483647) {
      const id = setTimeout(refreshClock, due);
      return () => clearTimeout(id);
    }
  }, [sample?.deadline]);
  return mode === "sector" ? <SectorPane key={market} {...stock} market={market} sample={sample} />
    : <StockPane key={market} {...stock} market={market} rows={rows} sample={sample} />;
}

const indexOptions = Object.entries(indexNames).map(([id, [label]]) => [id, label]);
const koreaOptions = [...indexOptions.filter(([id]) => indexNames[id][1] === "KR"), [SAMPLE_US, markets[0][1]]];
const shareNumber = n => n.toLocaleString("ko-KR");

function indexAreaLabel(point) {
  return indexWeight[point.basis] + (point.basis === "reference_cap" && point.capitalization?.effective === null
    ? " (기준일 미확인)" : "");
}

function IndexBasis({ point, now }) {
  const time = indexObservation(point, now);
  return <div className="heat-index-basis">
    <p><strong>구성증권 {shareNumber(point.total)}개</strong><span>시세 집계 {shareNumber(point.eligible)}개</span><span>제외 {shareNumber(point.excluded)}개</span></p>
    <p><span>{time.session}</span><time dateTime={new Date(point.at).toISOString()}>{time.timestamp}</time>
      <span>{time.age}</span><span className={point.delay ? "heat-warning" : undefined}>제공 {time.delay}</span></p>
    <p><span>구성 효력일 {point.effective}</span><span>비교 기준 {point.previous} 종가</span></p>
    <details>
      <summary>구성·시세 출처</summary>
      <p>거래일에 적용되는 검증된 구성증권을 기준으로 합니다. 같은 회사의 다른 주식 클래스는 별도의 증권이며, 지수 간 같은 종목을 합산하지 않습니다. 누락은 보합이 아닙니다.</p>
      <p>구성증권: <a href={point.rosterSource} target="_blank" rel="noopener noreferrer">{point.rosterProvider}</a>
        {" · "}시세: <a href={point.source} target="_blank" rel="noopener noreferrer">{point.provider}</a></p>
    </details>
  </div>;
}

function CohortBasis({ point, now }) {
  const info = cohortObservation(point, now);
  const afterClose = point.receiptContext === "after_regular_close";
  const dataNote = point.quoteStatus === "unavailable" ? "시세를 확인할 수 없습니다."
    : point.quoteStatus === "insufficient_coverage" ? "시세가 충분하지 않아 지도·분포를 표시하지 않습니다." : null;
  return <div className="heat-index-basis">
    <p><strong>구성증권 {shareNumber(point.total)}개</strong><span>시세 집계 {shareNumber(point.eligible)}개</span>
      <span className={point.excluded ? "heat-warning" : undefined}>시세 누락 {shareNumber(point.excluded)}개</span></p>
    {afterClose && <p><strong>장 마감 후 조회 시세</strong><span>최신 시세 아님 · 확정 종가 미확인</span></p>}
    <p><span>{afterClose ? "조회 시각" : info.prior ? "이전 수신" : "수신 구간"}</span>
      {info.receipt ? <span>{info.receipt}</span> : <span>기록 없음</span>}</p>
    <p><span>원천 시각 {info.source ?? "미확인"}</span>
      {info.sourceSession && <span>제공사 {info.sourceSession}</span>}
      <span>{info.delay === "지연 없음" ? "제공 지연 없음" : "제공 지연 " + (info.delay ?? "미확인")}</span></p>
    <p><span>{afterClose ? "조회일" : "조회 거래일"} {point.date}</span><span>{point.previous ? `비교 기준 ${point.previous} 종가`
      : point.returnBasis ? "제공사 기준 대비 · 비교 거래일 미확인" : "비교 기준 미확인"}</span></p>
    {dataNote && <p role="status" className="heat-warning">{dataNote}</p>}
    {point.investmentTaxonomy && <p><strong>투자 분류</strong><span>{point.investmentTaxonomy.taxonomy}</span></p>}
    {point.investmentUnverified && <p role="status" className="heat-warning">투자 분류 근거가 불완전해 기존 분류를 표시합니다.</p>}
    <details>
      <summary>구성·분류·시세 출처</summary>
      <p>수신 구간은 앱의 수집 시간으로, 제공사가 거래 가격을 관측한 시각이 아닙니다. 누락 종목은 사선으로 표시하고 보합·등락 분포에 넣지 않습니다. 확인되지 않은 평균은 미확인으로 표시합니다.</p>
      <p>구성 효력일 {point.effective} · <a href={point.rosterSource} target="_blank" rel="noopener noreferrer">{point.rosterProvider}</a>
        {point.source && <>{" · "}시세: <a href={point.source} target="_blank" rel="noopener noreferrer">{point.provider}</a></>}</p>
      {point.investmentTaxonomy && <p>투자 분류: <a href={point.investmentTaxonomy.source}
        target="_blank" rel="noopener noreferrer">{point.investmentTaxonomy.provider}</a>
        {" · "}{point.investmentTaxonomy.effective}. 공식 업종과는 별개입니다. 공식 원명·코드·제공처는 종목 목록에서 확인할 수 있습니다.</p>}
      {point.grouping && <p>{point.investmentTaxonomy ? "공식 기준 상위 분류" : "상위 분류"}: <a href={point.grouping.source} target="_blank" rel="noopener noreferrer">{point.grouping.provider}</a>
        {" · "}{point.grouping.taxonomy} · {point.grouping.effective}. 종목 목록에는 원래 세부 업종을 표시합니다.</p>}
      <p>{point.investmentTaxonomy ? "공식 업종 분류" : "섹터 분류"}: {point.classification
        ? <><a href={point.classification.source} target="_blank" rel="noopener noreferrer">{point.classification.provider}</a> · {point.classification.taxonomy} · {point.classification.effective}</>
        : "검증된 분류 없음"}. 개별 업종을 확인하지 못한 종목은 미분류입니다.</p>
      {point.capitalization && point.basis === "reference_cap" && <p>참고 시총: <a href={point.capitalization.source}
        target="_blank" rel="noopener noreferrer">{point.capitalization.provider}</a> · {point.capitalization.effective ?? "기준일 미확인"}</p>}
    </details>
  </div>;
}

function indexChart(row, country, registry) {
  const item = row?.chart && registry.get(row.chart);
  return item?.country === country && item.sym === row.chart ? item.sym : null;
}

function IndexMemberList({ rows, country, registry, pick, active, roster = false, children }) {
  const [query, changeQuery] = React.useState("");
  const [limit, extend] = React.useState(24);
  const key = query.trim().toLowerCase();
  const matches = key ? rows.filter(row => [row.name, row.sym, ...(roster ? [row.sector, row.broad, row.investment?.industry, row.investment?.group,
    row.official?.name, row.official?.code, row.official?.provider] : [])]
    .some(value => value?.toLowerCase().includes(key))) : rows;
  return <div className="heat-members">
    <label className="heat-index-search">
      <span>구성증권 {shareNumber(rows.length)}개</span>
      <input type="search" value={query} placeholder={roster ? "이름·심볼·섹터 검색" : "이름·심볼 검색"} aria-label="구성증권 검색"
        onChange={e => { changeQuery(e.target.value); extend(24); }} />
    </label>
    {!key && children}
    <div className="heat-list heat-index-list">
      <h3 className="heat-columns"><span>종목</span><span>등락률</span></h3>
      {matches.length ? <ol aria-label={roster ? "전체 구성증권" : "시세가 확인된 구성증권"}>
        {matches.slice(0, limit).map(row => {
          const chart = indexChart(row, country, registry);
          return <li key={row.id}>
            <button type="button" disabled={!chart} data-chart={chart} aria-current={active === chart ? "true" : undefined}
              onClick={event => pick(chart, event.currentTarget)}>
              <span>{row.name}<small className="heat-code">{row.sym}{roster && " · " + (row.investment?.industry ?? row.sector)}{!chart ? " · 차트 미확인"
                : row.change === null ? " · 기존 차트" : ""}</small>
                {row.official && <small className="heat-code">공식 업종: {row.official.name}
                  {row.official.code && " (" + row.official.code + ")"} · {row.official.provider}</small>}</span>
              <b className={row.change === null ? "heat-missing" : tone(row.change)}>{row.change === null ? "시세 없음" : heatChange(row.change)}</b>
              {chart && <span className="heat-arrow" aria-hidden="true">›</span>}
            </button>
          </li>;
        })}
      </ol> : <p className="heat-guide" role="status">{roster ? "검색과 일치하는 구성증권이 없습니다." : "검색과 일치하는 집계 종목이 없습니다."}</p>}
      {matches.length > 24 && <button className="heat-index-more" type="button"
        aria-disabled={limit >= matches.length} onClick={() => extend(n => Math.min(n + 24, matches.length))}>
        {limit < matches.length ? `더 보기 · ${shareNumber(limit)} / ${shareNumber(matches.length)}` : "모두 표시"}
      </button>}
    </div>
  </div>;
}

// The reference weight belongs to the rectangle, never to the return.
// All displayed means, including deliberately withheld means, come from
// indexPoint/cohortPoint. Do not infer a zero from a missing observation.
const rectStyle = rect => ({ left: rect.x, top: rect.y, width: rect.w, height: rect.h });

function NestedMap({ label, groups, area, level, open, country, registry, pick, active }) {
  const host = React.useRef(null), lastFocus = React.useRef(null);
  const [notice, setNotice] = React.useState(null);
  const [size, measure] = React.useState({ width: 0, height: 0 });
  React.useLayoutEffect(() => {
    const root = host.current;
    const readSize = () => {
      const { width, height } = root.getBoundingClientRect();
      if (!width || !height) return;
      if (root.contains(document.activeElement)) lastFocus.current = document.activeElement;
      measure(old => old.width === width && old.height === height ? old : { width, height });
    };
    readSize();
    const observer = new ResizeObserver(readSize);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const boxes = React.useMemo(() => nestedLayout(groups, size.width, size.height, area).boxes,
    [groups, size, area]);

  React.useLayoutEffect(() => {
    const old = lastFocus.current;
    lastFocus.current = null;
    if (old && !old.isConnected && document.activeElement === document.body) {
      const pane = host.current.closest(".heat-sample");
      const next = [...pane.querySelectorAll(".heat-members button:enabled")].find(b =>
        old.dataset.chart ? b.dataset.chart === old.dataset.chart : b.dataset.sector === old.dataset.sector);
      focusAtCenter(next ?? pane.querySelector("input") ?? pane);
    }
    // Show complete financial values or none. Size changes caused by text
    // zoom, font loading or a theme change need not resize the outer tile.
    const readouts = [...host.current.querySelectorAll(".nested-label, .nested-title")];
    const fit = () => {
      const decisions = readouts.map(label => {
        const [name, value] = label.children;
        const w = label.clientWidth, h = label.clientHeight;
        const shown = name.offsetWidth <= w && name.offsetHeight <= h;
        const stacked = label.classList.contains("nested-label") || label.classList.contains("is-stacked");
        const space = stacked ? name.offsetHeight + value.offsetHeight + 1 <= h && value.offsetWidth <= w
          : name.offsetWidth + value.offsetWidth + 5 <= w && value.offsetHeight <= h;
        return [label, !shown ? "none" : space ? "both" : "name"];
      });
      for (const [label, fit] of decisions) label.dataset.fit = fit;
    };
    fit();
    const observer = new ResizeObserver(fit);
    for (const label of readouts) for (const child of label.children) observer.observe(child);
    return () => observer.disconnect();
  }, [boxes, level]);

  return <><div ref={host} className="heat-map heat-nested" role="group" aria-label={label} data-area={area}>
    {boxes.map(box => {
      const { group } = box, industry = level === "industry";
      const value = industry ? group.total + "종목" : heatChange(group.change);
      const title = group.name + " " + value + (industry ? "" : " · " + group.total + "종목");
      const heading = level !== "stock" && box.w >= 44 && box.h >= 44;
      const stack = box.w < group.name.length * 12 + value.length * 8 + 12 && box.h >= 54;
      return <div className="nested-box" key={group.name} style={rectStyle(box)} data-group={group.name}>
        {heading && <button type="button" className="nested-sector" data-sector={group.name}
          aria-label={title + " 확대"} title={title} onClick={event => open(group, event.currentTarget)}>
          <span aria-hidden="true" className={"nested-title" + (stack ? " is-stacked" : "")}>
            <b>{group.name}</b>
            <strong className={industry || group.change === null ? "heat-missing" : tone(group.change)}>{value}</strong>
          </span>
        </button>}
        {box.tiles.map(tile => {
          const { row } = tile;
          const chart = indexChart(row, country, registry);
          const missing = row.change === null;
          const desc = row.name + " · " + row.sym + " · " + (missing ? "시세 없음" : heatChange(row.change));
          // Never let the chart target overlap the sector target. A tiny
          // cell stays at its true weight and has a 44px alternative below.
          const inset = heading ? Math.max(0, 44 - tile.y) : 0;
          const actionable = tile.w >= 44 && tile.h - inset >= 44;
          const tag = country === "US" ? row.sym : row.name;
          const labelTop = actionable ? inset : heading ? Math.max(0, (stack ? 38 : 24) - tile.y) : 0;
          return <div key={row.id} className={"nested-stock" + (missing ? " is-missing" : "")}
            data-symbol={row.sym} title={desc}
            style={{ ...rectStyle(tile), backgroundColor: missing ? "var(--panel)" : tileFill(row.change) }}>
            {tile.w >= (country === "US" ? 28 : 44) && tile.h - labelTop >= 21 &&
              <span className="nested-label" aria-hidden="true" style={{ top: labelTop + 2 }}>
                <b className={country === "KR" ? "nested-name" : undefined}>{tag}</b>
                <strong>{missing ? "시세 없음" : heatChange(row.change)}</strong>
              </span>}
            {actionable && <button type="button" style={{ top: inset }} data-chart={chart}
              aria-label={desc + (chart ? " · 차트" : " · 종목 정보, 차트 없음")}
              aria-current={chart && active === chart ? "true" : undefined} onClick={event => {
                setNotice(chart ? null : { groups, desc });
                if (chart) pick(chart, event.currentTarget);
              }} />}
          </div>;
        })}
      </div>;
    })}
  </div>
    {notice?.groups === groups && <p role="status" className="heat-guide">{notice.desc} · 연결된 차트가 없습니다.</p>}
  </>;
}

function IndustryChoices({ items, open }) {
  return <div className="nested-industries" role="group" aria-label="세부 업종 확대">
    {items.map((item, i) => <button type="button" key={item.name} data-sector={item.name}
      onClick={event => open(item, event.currentTarget)}>
      <small>{i + 1}</small> {item.name} <b>{item.total}종목</b>
    </button>)}
  </div>;
}

function IndexNestedPane({ point, ...stock }) {
  const [path, navigate] = React.useState([]);
  const host = React.useRef(null), back = React.useRef(null), restore = React.useRef(null);
  const sector = point.sectors.find(s => s.name === path[0]?.name);
  const industries = React.useMemo(() => sector ? industriesOf(sector) : [], [sector]);
  const industry = industries.find(s => s.name === path[1]?.name);
  const scope = industry ?? sector ?? point;
  const level = !sector ? "sector" : !industry && industries.length > 1 ? "industry" : "stock";
  const groups = React.useMemo(() => level === "sector" ? point.sectors : level === "industry" ? industries : [scope],
    [level, point.sectors, industries, scope]);
  const area = React.useMemo(() => indexArea(point.sectors, point.basis), [point.sectors, point.basis]);
  const showMap = !point.measured || point.quoteStatus === "observed_cohort";
  const grouping = point.investmentTaxonomy ? "투자 분류" : point.grouping ? "상위 분류" : "섹터";
  const label = point.label + (sector ? " " + scope.name : "");
  function open(group, target) {
    navigate([...path, { name: group.name, map: !!target.closest(".heat-nested") }]);
  }
  function pop() {
    restore.current = path.at(-1);
    navigate(path.slice(0, -1));
  }
  React.useLayoutEffect(() => {
    const origin = restore.current;
    restore.current = null;
    if (origin) {
      const buttons = [...host.current.querySelectorAll("button[data-sector]")].filter(el => el.dataset.sector === origin.name);
      const same = buttons.find(el => !!el.closest(".heat-nested") === origin.map);
      focusAtCenter(same ?? buttons[0] ?? host.current);
    } else if (back.current) focusAtCenter(back.current);
  }, [path]);
  return <div className="heat-sample" ref={host} tabIndex={-1} onKeyDown={event => {
    if (sector && event.key === "Escape") { event.preventDefault(); pop(); }
  }}>
    {sector && <div className="heat-detail">
      <button ref={back} type="button" onClick={pop}>‹ {industry ? sector.name : "전체 " + grouping}</button>
      <h3>{scope.name} {!industry && <b className={sector.change === null ? "heat-missing" : tone(sector.change)}>{heatChange(sector.change)}</b>}</h3>
    </div>}
    {showMap && <p className="heat-guide">
      면적: {area === "equal" ? point.basis === "equal_cell" ? "종목별 동일" : "시총 일부 미확인 · 종목별 동일" : indexAreaLabel(point)}
      {" · "}색: 개별 등락률{!sector && " · 섹터: 단순평균"}{point.measured && point.excluded > 0 ? " · 사선: 시세 없음" : ""}
    </p>}
    <div className={showMap ? "heat-body nested-body" : undefined}>
      {showMap && <div>
        <NestedMap groups={groups} area={area} level={level} open={open} country={point.market} {...stock}
          label={sector ? label + " 구성종목 지도" : point.label + " 구성종목의 " + grouping + " 지도"} />
        {point.measured && !scope.rows.length && <p className="heat-guide">유효 0/{scope.total} · 시세 누락 {scope.total}</p>}
        <Breadth label={label} counts={scope.counts} localized coverage={point.measured ? scope.total : undefined} />
      </div>}
      <IndexMemberList key={JSON.stringify(path)} {...stock} rows={scope.members ?? scope.rows}
        country={point.market} roster={point.measured}>
        {!sector && <SectorList sectors={point.sectors} open={open} roster={point.measured}
          grouping={!!point.grouping} investment={!!point.investmentTaxonomy} />}
        {level === "industry" && <IndustryChoices items={industries} open={open} />}
      </IndexMemberList>
    </div>
  </div>;
}

function IndexHeatmapPanel({ snap, boardPoints, boardChoice, boardChoose, boardExpired, koreaOnly, familyMarket, ...stock }) {
  const [localId, localChoose] = React.useState("nasdaq100");
  const id = boardChoice ?? localId;
  const chooseIndex = boardChoose ?? localChoose;
  const [sampleMode, chooseSampleMode] = React.useState(() => snap.heat_meta ? "sector" : "stock");
  const showSample = koreaOnly && id === SAMPLE_US;
  const [, tick] = React.useReducer(n => n + 1, 0);
  const now = Date.now();
  const inline = snap?.index_heatmap;
  const demoPoint = React.useMemo(() => boardPoints ? null : inline?.schema === 2 ? cohortPoint(inline, id) : indexPoint(snap, id),
    [boardPoints, inline, snap, id]);
  const point = boardPoints ? boardPoints[id] : demoPoint;
  React.useEffect(() => {
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  return <section className="heat heat-benchmarks" aria-labelledby="heat-h">
    <header className="heat-head">
      <h2 id="heat-h" className="panel-h">{showSample ? "시장 히트맵" : "지수 히트맵"}</h2>
      {showSample && <Switch label="히트맵 보기" className="heat-mode" current={sampleMode}
        choose={chooseSampleMode} options={modes} />}
    </header>
    <Switch label={koreaOnly ? "히트맵 시장" : "지수 선택"} className={"heat-market heat-index-picker" + (familyMarket ? " heat-kr-picker" : "")}
      current={id} choose={chooseIndex} options={koreaOnly ? koreaOptions : indexOptions} />
    {showSample ? <SampleHeatmapContent {...stock} snap={snap} market="us" mode={sampleMode} /> : point ? <>
      {point.measured ? <CohortBasis point={point} now={now} /> : <IndexBasis point={point} now={now} />}
      {!point.measured && !point.eligible ? <p className="heat-empty" role="status">이 거래일의 지수 구성증권 중 비교할 수 있는 시세가 없습니다.</p>
        : <IndexNestedPane key={id + (point.investmentTaxonomy ? ":investment" : "")} point={point} {...stock} />}
    </> : <p className="heat-empty" role="status">{boardExpired?.includes(id)
      ? indexNames[id][0] + " 시세의 유효 기간이 지났습니다."
      : indexNames[id][0] + " 구성증권과 시세를 확인할 수 없어 지도를 표시하지 않아요."}</p>}
  </section>;
}

export function HeatmapPanel({ indexBoard, ...props }) {
  const live = typeof indexBoard?.readIndexHeatmap === "function";
  const krMarket=useKrMarketIndex(live ? indexBoard : null);
  const indexFeed = useIndexBoard(live && !window.saFamily && !krMarket.supported ? indexBoard : null);
  const [chosen,choose]=React.useState("kospi200");
  const source=React.useRef(null), panel=React.useRef(null);
  React.useLayoutEffect(()=>{
    if (krMarket.result && source.current && !source.current.isConnected && document.activeElement===document.body)
      panel.current?.querySelector(".heat-index-picker [aria-pressed='true']")?.focus({preventScroll:true});
    if (krMarket.result) source.current=null;
  },[krMarket.result]);
  if (krMarket.supported) return <div ref={panel}>
    {krMarket.result
      ? <IndexHeatmapPanel {...props} boardPoints={krMarket.result.points} boardChoice={chosen} koreaOnly familyMarket
        boardChoose={id=>{ if(id===SAMPLE_US) { krMarket.clear(); choose("kospi200"); } else choose(id); }} />
      : <SampleHeatmapPanel {...props} krMarket={{...krMarket,open:()=>{
        source.current=document.activeElement;
        choose("kospi200");
        krMarket.open();
      }}} />}
  </div>;
  if (!window.saFamily && live && indexFeed.points)
    return <IndexHeatmapPanel {...props} boardPoints={indexFeed.points}
      boardChoice={indexFeed.choice} boardChoose={indexFeed.choose} boardExpired={indexFeed.expired} koreaOnly={indexFeed.koreaOnly} />;
  // The synthetic comparison provides the inline wire without a live board.
  if (!window.saFamily && !live && [1, 2].includes(props.snap.index_heatmap?.schema))
    return <IndexHeatmapPanel {...props} />;
  return <SampleHeatmapPanel {...props} indexExpired={indexFeed.expired.length > 0} />;
}
