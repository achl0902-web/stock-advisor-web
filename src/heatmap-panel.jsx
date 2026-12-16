import * as React from "react";
import { heatChange } from "./heatmap.js";
import { indexChart, indexNames, indexObservation, indexPoint, indexWeight } from "./index-heat.js";
import { cohortObservation, cohortPoint } from "./index-cohort.js";
import { indexArea, industriesOf, nestedLayout } from "./index-nested.js";
import { useIndexBoard } from "./use-index-board.js";
import { useKrMarketIndex } from "./use-kr-market-index.js";

const tone = v => v > 0 ? "is-up" : v < 0 ? "is-down" : "is-flat";
const order = ["kospi200", "kosdaq150", "sp500", "nasdaq100"];
const directions = [["down", "하락"], ["flat", "보합"], ["up", "상승"]];
const shareNumber = n => n.toLocaleString("ko-KR");

function tileFill(change) {
  if (!change) return "var(--raised)";
  const strength = .28 + .72 * Math.min(1, Math.abs(change) / 4);
  const color = change > 0 ? "var(--up)" : "var(--down)";
  return `color-mix(in srgb, ${color} calc(var(--heat-depth) * ${strength}), var(--panel))`;
}

function MarketSelector({ id, choose }) {
  // These are the four views of a single result, not four separately
  // mounted tab panels. Keep each native button in the focus order.
  return <div className="heat-index-picker" role="group" aria-label="지수 선택">
    {order.map(key => <button key={key} type="button" data-benchmark={key}
      aria-pressed={key === id} onClick={() => choose(key)}>{indexNames[key][0]}</button>)}
  </div>;
}

function Breadth({ label, counts, scope = false }) {
  const total = counts && counts.down + counts.flat + counts.up;
  const known = total > 0;
  return <div className={scope ? "heat-breadth heat-scope-breadth" : "heat-breadth"} role="group"
    aria-label={label + (scope ? " 섹터 종목 등락 분포" : " 전체 종목 등락 분포")} data-known={known}>
    <div className="heat-rail" aria-hidden="true">
      {known && directions.map(([id]) => <i key={id} className={"is-" + id}
        style={{ width: counts[id] * 100 / total + "%" }} />)}
    </div>
    <div className="heat-counts">{directions.map(([id, text]) =>
      <span className={known ? "is-" + id : "heat-missing"} key={id}>{text} <b>{known ? shareNumber(counts[id]) : "—"}</b></span>)}</div>
  </div>;
}

function focusAtCenter(element) {
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "center" });
}

function areaText(point, area) {
  if (area === "equal") return point.basis === "equal_cell" ? "종목별 동일" : "시총·비중 일부 미확인 · 종목별 동일";
  return indexWeight[point.basis] + (point.basis === "reference_cap" && point.capitalization?.effective === null
    ? " (기준일 미확인)" : "");
}

const times = {
  KR: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
  US: new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
};

function DataBasis({ point, now, area }) {
  const info = point.measured ? cohortObservation(point, now) : indexObservation(point, now);
  const afterClose = point.receiptContext === "after_regular_close";
  return <>
    <p>각 지수의 구성증권으로만 집계합니다. 같은 회사의 다른 주식 클래스는 별도 증권이며, 여러 지수에 든 종목을 합산하지 않습니다. 누락은 보합이 아닙니다.</p>
    <dl className="heat-source-lines">
      <dt>시세 기준</dt><dd>
        {point.measured ? <>
          <span>{afterClose ? "장 마감 후 조회 시세 · 최신 시세 아님 · 확정 종가 미확인" : "조회일 " + point.date}</span>
          <span>수신 구간 {info.receipt ?? "기록 없음"} · 원천 시각 {info.source ?? "미확인"}</span>
          <span>{info.sourceSession && "제공사 " + info.sourceSession + " · "}
            {info.delay === "지연 없음" ? "제공 지연 없음" : "제공 지연 " + (info.delay ?? "미확인")}</span>
        </> : <span>{info.session} · {info.timestamp} · 제공 {info.delay}</span>}
        <span>{point.previous ? `비교 기준 ${point.previous} 종가` : point.returnBasis
          ? "제공사 기준 대비 · 비교 거래일 미확인" : "비교 기준 미확인"}
          {point.source && <>{" · "}<BasisLink value={point.source}>{point.provider}</BasisLink></>}</span>
      </dd>
      <dt>구성증권</dt><dd><span>구성 효력일 {point.effective} · <BasisLink value={point.rosterSource}>{point.rosterProvider}</BasisLink></span>
        <span>구성증권 {shareNumber(point.total)}개 · 시세 집계 {shareNumber(point.eligible)}개 · 시세 누락 {shareNumber(point.excluded)}개</span></dd>
      <dt>면적과 색</dt><dd><span>면적: {areaText(point, area)} · 색: 개별 등락률 · 섹터: 단순평균</span>
        {point.capitalization && <span>참고 시총: <BasisLink value={point.capitalization.source}>{point.capitalization.provider}</BasisLink>
          {" · "}{point.capitalization.effective ?? "기준일 미확인"}</span>}
        <span>누락 종목은 사선으로 표시합니다. 확인되지 않은 섹터 평균은 표시하지 않습니다.</span></dd>
      <dt>업종 분류</dt><dd>
        {point.investmentTaxonomy && <span>투자 분류: <BasisLink value={point.investmentTaxonomy.source}>{point.investmentTaxonomy.provider}</BasisLink>
          {" · "}{point.investmentTaxonomy.taxonomy} · {point.investmentTaxonomy.effective}. 공식 업종과는 별개입니다. 공식 원명·코드·제공처는 종목 목록에서 확인할 수 있습니다.</span>}
        {point.grouping && <span>{point.investmentTaxonomy ? "공식 기준 상위 분류" : "상위 분류"}: <BasisLink value={point.grouping.source}>{point.grouping.provider}</BasisLink>
          {" · "}{point.grouping.taxonomy} · {point.grouping.effective}. 종목 목록에는 원래 세부 업종을 표시합니다.</span>}
        <span>{point.investmentTaxonomy ? "공식 업종 분류" : "섹터 분류"}: {point.classification
          ? <><BasisLink value={point.classification.source}>{point.classification.provider}</BasisLink> · {point.classification.taxonomy} · {point.classification.effective}</>
          : "검증된 분류 없음"}. 분류를 확인하지 못한 종목은 미분류입니다.</span>
        {point.investmentUnverified && <span className="heat-warning">투자 분류 근거가 불완전해 기존 분류를 표시합니다.</span>}</dd>
    </dl>
    {point.measured && <p>수신 구간은 앱에서 조회한 시간이지 제공사가 거래 가격을 관측한 시각이 아닙니다.</p>}
  </>;
}

function BasisLink({ value, children }) {
  return <a href={value} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function MarketBasis({ point, now, area, phase, message }) {
  const infoId = React.useId();
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef(null);
  const availableTime = Number.isFinite(point?.at);
  const stamp = availableTime
    ? point.date.slice(5).replace("-", ".") + " " + times[point.market].format(point.at) + (point.market === "KR" ? " KST" : " ET")
    : null;
  return <div className="heat-basis" onKeyDown={event => {
    if (event.key === "Escape" && open) {
      event.preventDefault(); event.stopPropagation(); setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
  }}>
    <div className="market-heat-summary">
      <div>
        <span>{point && !point.measured ? "관측 " : "조회 "}{stamp
          ? <time dateTime={new Date(point.at).toISOString()}>{stamp}</time> : "—"}</span>
        <span>수집 {point ? `${shareNumber(point.eligible)}/${shareNumber(point.total)}종목` : "—"}</span>
      </div>
      <button className="market-heat-info" type="button" ref={trigger} aria-label="히트맵 정보"
        aria-expanded={open} aria-controls={infoId} onClick={() => setOpen(v => !v)}>
        <span aria-hidden="true">i</span>
      </button>
    </div>
    <section id={infoId} className="heat-index-basis" aria-label="히트맵 데이터 기준과 출처" hidden={!open}>
      {point && open ? <DataBasis point={point} now={now} area={area} />
        : open && <p>지수의 검증된 구성·시세 자료가 있을 때 출처와 기준을 표시합니다. 대표 종목으로 대체하지 않습니다.</p>}
    </section>
    {message && <p className={phase === "retained" || phase === "expired" || point?.receiptContext === "after_regular_close"
      ? "heat-caption heat-warning" : "heat-caption"} role="status">{message}</p>}
  </div>;
}

function SectorList({ sectors, open, roster, grouping = false, investment = false }) {
  return <div className="heat-list">
    <h3 className="heat-columns"><span>{investment ? "투자 분류" : grouping ? "상위 분류" : "섹터"}</span><span>{roster ? "유효/구성" : "집계 종목"}</span><span>등락률</span></h3>
    <ol aria-label={investment ? "전체 투자 분류, 평균이 확인된 그룹 먼저" : grouping ? "전체 상위 분류, 평균이 확인된 그룹 먼저" : roster ? "전체 섹터, 평균이 확인된 섹터 먼저" : "전체 섹터 등락률 순"}>
      {sectors.map((s, i) => <li key={s.name}>
        <button type="button" data-sector={s.name} onClick={event => open(s, event.currentTarget)}>
          <span className="heat-name"><small>{s.change === null ? "·" : i + 1}</small>{s.name}</span>
          <span className="heat-sub">{roster ? `${s.rows.length}/${s.total}` : s.total}</span>
          <b className={roster && s.change === null ? "heat-missing" : tone(s.change)}>{heatChange(s.change)}</b>
          <span className="heat-arrow" aria-hidden="true">›</span>
        </button>
      </li>)}
    </ol>
  </div>;
}

function IndexMemberList({ rows, country, registry, chartFiles, pick, active, roster = false, children }) {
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
          const chart = indexChart(row, country, registry, chartFiles);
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

function NestedMap({ label, groups, area, level, open, country, registry, chartFiles, pick, active }) {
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
      const pane = host.current.closest(".heat-viewport");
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
          const chart = indexChart(row, country, registry, chartFiles);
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


function IndexViewport({ point, id, area, showMap, phase, ...stock }) {
  const [path, navigate] = React.useState([]);
  const host = React.useRef(null), back = React.useRef(null), restore = React.useRef(null);
  const sector = point?.sectors.find(s => s.name === path[0]?.name);
  const industries = React.useMemo(() => sector ? industriesOf(sector) : [], [sector]);
  const industry = industries.find(s => s.name === path[1]?.name);
  const scope = industry ?? sector ?? point;
  const level = !sector ? "sector" : !industry && industries.length > 1 ? "industry" : "stock";
  const groups = React.useMemo(() => !point ? [] : level === "sector" ? point.sectors
    : level === "industry" ? industries : [scope], [level, point?.sectors, industries, scope]);
  const grouping = point?.investmentTaxonomy ? "투자 분류" : point?.grouping ? "상위 분류" : "섹터";
  const label = indexNames[id][0];
  const scopeLabel = label + (sector ? " " + scope.name : "");

  function open(group, target) {
    navigate(prev => [...prev, { name: group.name, map: !!target.closest(".heat-nested") }]);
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
  React.useLayoutEffect(() => {
    if (point && path.length && !sector) navigate([]);
    else if (sector && path.length > 1 && !industry) navigate(path.slice(0, 1));
  }, [point, path, sector, industry]);

  return <div className="heat-viewport" ref={host} tabIndex={-1} onKeyDown={event => {
    if (!event.defaultPrevented && sector && event.key === "Escape") { event.preventDefault(); pop(); }
  }}>
    {sector && <div className="heat-detail">
      <button ref={back} type="button" onClick={pop}>‹ {industry ? sector.name : "전체 " + grouping}</button>
      <h3>{scope.name} {!industry && <b className={sector.change === null ? "heat-missing" : tone(sector.change)}>{heatChange(sector.change)}</b>}</h3>
    </div>}
    {sector && <Breadth label={scopeLabel} counts={showMap ? scope.counts : null} scope />}
    <div className="heat-body nested-body">
      <div className="heat-index-canvas" data-state={phase}>
        {showMap
          ? <NestedMap groups={groups} area={area} level={level} open={open} country={point.market} {...stock}
              label={scopeLabel + " 구성종목 지도"} />
          : <MapUnavailable label={label} phase={phase} />}
      </div>
      {scope && <IndexMemberList key={JSON.stringify(path.map(item => item.name))} {...stock}
        rows={scope.members ?? scope.rows} country={point.market} roster={point.measured}>
        {!sector && <SectorList sectors={point.sectors} open={open} roster={point.measured}
          grouping={!!point.grouping} investment={!!point.investmentTaxonomy} />}
        {level === "industry" && <IndustryChoices items={industries} open={open} />}
      </IndexMemberList>}
    </div>
  </div>;
}

function MapUnavailable({ label, phase }) {
  const message = {
    loading: ["시세를 확인하고 있어요", "검증된 지수 자료를 불러오는 중입니다."],
    pending_verification: ["시세 자료 준비 중", "검증을 마치면 이 화면에 표시합니다."],
    expired: ["이전 조회의 유효 기간이 지났어요", "새로 검증된 시세를 받으면 지도를 표시합니다."],
    insufficient: ["집계에 필요한 시세가 부족해요", "확인된 구성증권은 아래 목록에서 볼 수 있습니다."],
    unavailable: ["확인된 시세가 없어요", "검증된 시세를 받으면 이 화면에 표시합니다."],
  }[phase] ?? ["확인된 시세가 없어요", "검증된 시세를 받으면 이 화면에 표시합니다."];
  return <div className="heat-map heat-nested heat-map-empty" role="status">
    <span className="heat-empty-symbol" aria-hidden="true"><i /><i /> <i /></span>
    <strong>{label} {message[0]}</strong>
    <p>{message[1]}</p>
  </div>;
}

function pricePhase(point, input) {
  if (point?.measured && point.quoteStatus === "insufficient_coverage") return "insufficient";
  if (point) {
    if (point.eligible === 0 || point.quoteStatus === "unavailable") return "unavailable";
    return input === "retained" ? "retained" : "ready";
  }
  return input ?? "unavailable";
}

function marketNote(point, now, phase) {
  if (!point) return null;
  if (point.receiptContext === "after_regular_close") return "장 마감 후 조회 시세 · 최신 시세 아님 · 확정 종가 미확인";
  if (phase === "retained") return "갱신 확인 지연 · 마지막으로 확인한 시세입니다.";
  const info = point.measured ? cohortObservation(point, now) : indexObservation(point, now);
  if (point.measured && point.at !== null && info.prior) return "이전 조회 시세 · 최신 여부 미확인";
  if (info.session === "이전 장중 관측") return "이전 장중 관측 · 최신 시세 아님";
  return null;
}

export function HeatmapPanel({ indexBoard, snap, ...stock }) {
  // The visible choice belongs to the market shell alone. The two data
  // adapters cannot replace that choice or silently substitute a sample.
  const [id, choose] = React.useState(order[0]);
  const [, tick] = React.useReducer(n => n + 1, 0);
  const live = typeof indexBoard?.readIndexHeatmap === "function";
  const krMarket = useKrMarketIndex(live ? indexBoard : null);
  const usMarket = useKrMarketIndex(live ? indexBoard : null, "US");
  const staged = useIndexBoard(live && !window.saFamily && !krMarket.supported && !usMarket.supported ? indexBoard : null, id);
  const isKr = indexNames[id][1] === "KR";
  const readKr = React.useRef(null);
  readKr.current = () => !krMarket.result && krMarket.open();
  React.useEffect(() => {
    if (!krMarket.supported || !isKr) return;
    const get = () => readKr.current();
    get();
    window.addEventListener("sa:market-shown", get);
    document.addEventListener("visibilitychange", get);
    return () => {
      window.removeEventListener("sa:market-shown", get);
      document.removeEventListener("visibilitychange", get);
    };
  }, [krMarket.supported, isKr]);
  const readUs = React.useRef(null);
  readUs.current = () => !usMarket.result && usMarket.open();
  React.useEffect(() => {
    if (!usMarket.supported || isKr) return;
    const get = () => readUs.current();
    get();
    window.addEventListener("sa:market-shown", get);
    document.addEventListener("visibilitychange", get);
    return () => {
      window.removeEventListener("sa:market-shown", get);
      document.removeEventListener("visibilitychange", get);
    };
  }, [usMarket.supported, isKr]);
  const select = next => {
    if (next === id && isKr && krMarket.supported) readKr.current();
    if (next === id && !isKr && usMarket.supported) readUs.current();
    choose(next);
  };
  React.useEffect(() => {
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  const now = Date.now();
  const inline = !window.saFamily && !live ? snap?.index_heatmap : null;
  const demo = React.useMemo(() => inline?.schema === 2 ? cohortPoint(inline, id)
    : inline?.schema === 1 ? indexPoint({ index_heatmap: inline }, id) : null, [inline, id, Math.floor(now/60_000)]);
  const market = isKr ? krMarket : usMarket;
  const point = market.supported ? (market.result?.points[id] ?? null)
    : krMarket.supported ? null : (staged.points?.[id] ?? demo);
  const input = market.supported ? market.phase : staged.expired.includes(id) ? "expired" : staged.loading ? "loading" : null;
  const phase = pricePhase(point, input ?? (isKr ? "unavailable" : "pending_verification"));
  const showMap = (phase === "ready" || phase === "retained") && !!point;
  // A staging wire cannot opt itself into these production chart links.
  const chartFiles = market.supported && market.result?.points[id] === point && indexBoard?.files instanceof Map
    ? indexBoard.files : null;
  const area = React.useMemo(() => point ? indexArea(point.sectors, point.basis) : "equal", [point]);
  return <section className="heat heat-benchmarks" aria-labelledby="heat-h">
    <header className="heat-head">
      <h2 id="heat-h" className="panel-h heat-title">시장 히트맵</h2>
    </header>
    <MarketSelector id={id} choose={select} />
    <Breadth label={indexNames[id][0]} counts={showMap ? point.counts : null} />
    <MarketBasis point={point} now={now} area={area} phase={phase} message={marketNote(point, now, phase)} />
    <IndexViewport key={id} point={point} id={id} area={area} showMap={showMap} phase={phase} chartFiles={chartFiles} {...stock} />
  </section>;
}
