import * as React from "react";
import { heatChange } from "./heatmap.js";
import { indexChart, indexNames } from "./index-heat.js";
import { indexArea, industriesOf, nestedLayout } from "./index-nested.js";
import { freshness, marketPoint, stamp } from "./market-heatmap.js";
import { useMarketHeatmap } from "./use-market-heatmap.js";

const tone = v => v > 0 ? "is-up" : v < 0 ? "is-down" : "is-flat";
const order = ["kospi200", "kosdaq150", "sp500", "nasdaq100"];
const directions = [["down", "하락"], ["flat", "보합"], ["up", "상승"]];
const shareNumber = n => n.toLocaleString("ko-KR");
const capCoverage = rows => `참고 시총 확인 ${shareNumber(rows.filter(row => row.capKnown).length)}/${shareNumber(rows.length)}종목`;

// Sector coordinates are local to the map, so scrolling/focusing the new
// back button cannot make the portal jump. Read layout, not an active transform.
function portalBox(map, name) {
  const tile = [...(map?.children ?? [])].find(node => node.dataset.group === name);
  if (!tile || !tile.offsetWidth || !tile.offsetHeight || !map.clientWidth || !map.clientHeight) return null;
  return {
    tile,
    x: tile.offsetLeft / map.clientWidth,
    y: tile.offsetTop / map.clientHeight,
    w: tile.offsetWidth / map.clientWidth,
    h: tile.offsetHeight / map.clientHeight,
  };
}

function animatePortal(map, saved, returning) {
  const reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  if (!map?.animate || !saved || !reduce || reduce.matches || document.visibilityState !== "visible") return;
  const { x, y, w, h, tile } = saved;
  // Very narrow groups can be opened from the list. Do not project labels
  // through a near-zero rectangle; the list continues to work without motion.
  if (w < .06 || h < .06) return;
  const target = returning ? tile : map;
  const start = returning
    ? { transform: `translate(${-x * map.clientWidth}px, ${-y * map.clientHeight}px) scale(${1 / w}, ${1 / h})`, zIndex: 4 }
    : { transform: `translate(${x * 100}%, ${y * 100}%) scale(${w}, ${h})` };
  const finish = returning ? { transform: "none", zIndex: 4 } : { transform: "none" };
  const frames = [start, finish].map(frame => ({ ...frame, transformOrigin: "0 0" }));
  const motion = target.animate(frames, {
    duration: 370,
    easing: "cubic-bezier(.22,.74,.28,1)",
  });
  const cancel = () => motion.cancel();
  reduce.addEventListener("change", cancel, { once: true });
  motion.finished.finally(() => reduce.removeEventListener("change", cancel)).catch(() => {});
  return cancel;
}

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

const money = (value, market) => {
  if (market === "KR") return value >= 1e12 ? (value / 1e12).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "조원"
    : Math.round(value / 1e8).toLocaleString("ko-KR") + "억원";
  return value >= 1e12 ? "$" + (value / 1e12).toFixed(2) + "T" : "$" + (value / 1e9).toFixed(1) + "B";
};

function TileMeaning({ point, area }) {
  const hasCap = point.members.some(row => row.capKnown);
  const isCap = area === "cap" && hasCap;
  const hasMissingCap = point.members.some(row => !row.capKnown);
  return <div className="heat-tile-meaning">
    <div className="heat-meaning-item" data-meaning="area">
      <span className={"heat-meaning-area " + (isCap ? "is-cap" : "is-equal")} aria-hidden="true"><i /><i /></span>
      <span><b>면적</b> · {isCap ? "시가총액 비례" : "동일 면적"}</span>
      <small>{isCap ? (point.capBasis || "시가총액 기준 미기록") +
        (hasMissingCap ? " · 시총을 모르는 종목은 지수 내 가장 작은 시총과 같은 크기로 표시합니다." : "")
        : "시총 비중 없이 종목별 면적을 같게 표시합니다."}</small>
      <small>{capCoverage(point.members)}</small>
    </div>
    <div className="heat-meaning-item" data-meaning="color">
      <span className="heat-meaning-color" aria-hidden="true"><i /><i /><i /></span>
      <span><b>색</b> · 종목 등락률</span>
      <small>하락 · 보합 · 상승. ±4%에서 가장 진합니다.</small>
    </div>
  </div>;
}

function DataBasis({ point, area }) {
  const zone = point.market === "KR" ? "KST" : "ET";
  const c = point.classification;
  const hasCap = point.members.some(row => row.capKnown);
  const hasImputedWeights = hasCap && point.rows.some(row => !row.capKnown);
  return <>
    <TileMeaning point={point} area={area} />
    <dl className="heat-source-lines">
      <dt>시세 기준</dt><dd>
        <span>{point.provider} · {point.priceBasis}</span>
        <span>수집 {stamp(point.from, point.market)} ~ {stamp(point.at, point.market, false).replace(" " + zone, "")} {zone}
          {point.duration !== null && ` · ${point.duration}초`}{point.calls !== null && ` · 호출 ${shareNumber(point.calls)}회`}</span>
        <span>거래일 {point.date} · {point.session === "open" ? "정규장 중 수집" : "장 마감 뒤 수집(종가)"}</span>
      </dd>
      <dt>구성종목</dt><dd>
        <span>{point.roster.source ?? "출처 미기록"}{point.roster.effective && " · 확인 " + point.roster.effective}</span>
        <span>구성 {shareNumber(point.total)}종목 · 시세 수집 {shareNumber(point.eligible)} · 시세 없음 {shareNumber(point.excluded)}</span>
      </dd>
      <dt>집계 방법</dt><dd>
        <span>섹터·지수 등락률: {hasCap ? "시가총액 가중 평균" : "동일가중 평균"}
          {hasImputedWeights ? " (시총 미확인은 지수 내 최소 시총 적용)" : ""}</span>
        <span>등락률 집계 대상 {capCoverage(point.rows)}</span>
        <span>시세가 없는 종목은 사선으로 표시합니다.</span>
      </dd>
      <dt>업종 분류</dt><dd>
        {c ? <span><BasisLink value={c.source_url}>{c.provider}</BasisLink> · {c.taxonomy}</span> : <span>분류 출처 미기록</span>}
        {point.market === "US" && <span>S&P 500에 없는 나스닥 100 종목은 ICB 산업을 같은 이름의 섹터로 대응합니다.</span>}
      </dd>
    </dl>
  </>;
}

function BasisLink({ value, children }) {
  return <a href={value} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function MarketBasis({ point, area, note }) {
  const infoId = React.useId();
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef(null);
  return <div className="heat-basis" onKeyDown={event => {
    if (event.key === "Escape" && open) {
      event.preventDefault(); event.stopPropagation(); setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
  }}>
    <div className="market-heat-summary">
      <div>
        <span>조회 {point ? <time dateTime={new Date(point.at).toISOString()}>{stamp(point.at, point.market)}</time> : "—"}</span>
        <span>수집 {point ? `${shareNumber(point.eligible)}/${shareNumber(point.total)}종목` : "—"}</span>
      </div>
      <button className="market-heat-info" type="button" ref={trigger} aria-label="히트맵 정보"
        aria-expanded={open} aria-controls={infoId} onClick={() => setOpen(v => !v)}>
        <span aria-hidden="true">i</span>
      </button>
    </div>
    <section id={infoId} className="heat-index-basis" aria-label="히트맵 데이터 기준과 출처" hidden={!open}>
      {point && open ? <DataBasis point={point} area={area} />
        : open && <p>수집된 지수 자료가 있을 때 출처와 기준을 표시합니다. 대표 종목으로 대체하지 않습니다.</p>}
    </section>
    {note && <p className={note.state === "delayed" ? "heat-caption heat-warning" : "heat-caption"} role="status">{note.text}</p>}
  </div>;
}

function SectorList({ sectors, open, roster, grouping = false, investment = false }) {
  return <div className="heat-list">
    <h3 className="heat-columns"><span>{investment ? "투자 분류" : grouping ? "상위 분류" : "섹터"}</span><span>{roster ? "유효/구성" : "집계 종목"}</span><span>등락률</span></h3>
    <ol aria-label={investment ? "전체 투자 분류, 평균이 확인된 그룹 먼저" : grouping ? "전체 상위 분류, 평균이 확인된 그룹 먼저" : roster ? "전체 섹터, 평균이 확인된 섹터 먼저" : "전체 섹터 등락률 순"}>
      {sectors.map((s, i) => <li key={s.name}>
        <button type="button" data-sector={s.name} title={s.members ? capCoverage(s.members) : undefined}
          onClick={event => open(s, event.currentTarget)}>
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
                : row.change === null ? " · 기존 차트" : ""}{row.capKnown === false && " · 시총 미확인"}</small>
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

function NestedMap({ label, groups, area, level, open, country, registry, chartFiles, pick, active, hasCap }) {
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
      const title = group.name + " " + value + (industry ? "" : " · " + group.total + "종목") +
        " · " + capCoverage(group.members ?? group.rows);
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
          const desc = row.name + " · " + row.sym + " · " + (missing ? "시세 없음" : heatChange(row.change)) +
            (row.capKnown === false ? (hasCap ? " · 시총 미확인(지수 최소 시총 면적)" : " · 시총 미확인(동일 면적)") : "");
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
  const portal = React.useRef(null);
  const sector = point?.sectors.find(s => s.name === path[0]?.name);
  const industries = React.useMemo(() => sector ? industriesOf(sector) : [], [sector]);
  const industry = industries.find(s => s.name === path[1]?.name);
  const scope = industry ?? sector ?? point;
  const level = !sector ? "sector" : !industry && industries.length > 1 ? "industry" : "stock";
  const groups = React.useMemo(() => !point ? [] : level === "sector" ? point.sectors
    : level === "industry" ? industries : [scope], [level, point?.sectors, industries, scope]);
  const grouping = "섹터";
  const label = indexNames[id][0];
  const scopeLabel = label + (sector ? " " + scope.name : "");

  function open(group, target) {
    const box = portalBox(host.current.querySelector(".heat-nested"), group.name);
    portal.current = box && { x: box.x, y: box.y, w: box.w, h: box.h };
    navigate(prev => [...prev, { name: group.name, map: !!target.closest(".heat-nested") }]);
  }
  function pop() {
    restore.current = path.at(-1);
    navigate(path.slice(0, -1));
  }
  React.useLayoutEffect(() => {
    const origin = restore.current;
    const previous = portal.current;
    restore.current = null;
    portal.current = null;
    const map = host.current.querySelector(".heat-nested");
    if (origin) {
      const buttons = [...host.current.querySelectorAll("button[data-sector]")].filter(el => el.dataset.sector === origin.name);
      const same = buttons.find(el => !!el.closest(".heat-nested") === origin.map);
      focusAtCenter(same ?? buttons[0] ?? host.current);
    } else if (back.current) focusAtCenter(back.current);
    return animatePortal(map, origin ? portalBox(map, origin.name) : previous, !!origin);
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
    {sector && <>
      <Breadth label={scopeLabel} counts={showMap ? scope.counts : null} scope />
      <p className="heat-guide heat-scope-cap">{capCoverage(scope.members ?? scope.rows)}{
        !industry && sector.change !== null && scope.rows.length !== scope.members.length &&
        " · 등락률 집계 " + capCoverage(scope.rows)}</p>
    </>}
    <div className="heat-body nested-body">
      <div className="heat-index-canvas" data-state={phase}>
        {showMap
          ? <NestedMap groups={groups} area={area} level={level} open={open} country={point.market} {...stock}
              hasCap={point.members.some(row => row.capKnown)} label={scopeLabel + " 구성종목 지도"} />
          : <MapUnavailable label={label} phase={phase} />}
      </div>
      {scope && <IndexMemberList key={JSON.stringify(path.map(item => item.name))} {...stock}
        rows={scope.members ?? scope.rows} country={point.market} roster>
        {!sector && <SectorList sectors={point.sectors} open={open} roster />}
        {level === "industry" && <IndustryChoices items={industries} open={open} />}
      </IndexMemberList>}
    </div>
  </div>;
}

function MapUnavailable({ label, phase }) {
  const message = {
    loading: ["시세를 불러오고 있어요", "수집된 지수 자료를 읽는 중입니다."],
    unavailable: ["시세 자료를 읽지 못했어요", "연결을 확인한 뒤 다시 열어 주세요. 수집되면 이 화면에 표시합니다."],
  }[phase] ?? ["시세 자료를 읽지 못했어요", "수집되면 이 화면에 표시합니다."];
  return <div className="heat-map heat-nested heat-map-empty" role="status">
    <span className="heat-empty-symbol" aria-hidden="true"><i /><i /> <i /></span>
    <strong>{label} {message[0]}</strong>
    <p>{message[1]}</p>
  </div>;
}

export function HeatmapPanel({ indexBoard, snap: _snap, ownerDocs, ...stock }) {
  // 네 지수 탭은 항상 같다. 자료 상태에 따라 화면 구조를 바꾸거나 표본 히트맵으로 대체하지 않는다.
  const [id, choose] = React.useState(order[0]);
  const [, tick] = React.useReducer(n => n + 1, 0);
  const { wires, phase: phases } = useMarketHeatmap(indexBoard?.readMarketHeatmap ? indexBoard : null, ownerDocs);
  React.useEffect(() => {
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  const market = indexNames[id][1], wire = wires[market];
  const point = React.useMemo(() => marketPoint(wire, id), [wire, id]);
  const phase = point ? "ready" : phases[market] ?? "loading";
  const note = point ? freshness(wire, Date.now()) : null;
  const chartFiles = indexBoard?.files instanceof Map ? indexBoard.files : null;
  const area = React.useMemo(() => point ? indexArea(point.sectors, "reference_cap") : "equal", [point]);
  return <section className="heat heat-benchmarks" aria-labelledby="heat-h">
    <header className="heat-head">
      <h2 id="heat-h" className="panel-h heat-title">시장 히트맵</h2>
    </header>
    <MarketSelector id={id} choose={choose} />
    <Breadth label={indexNames[id][0]} counts={point ? point.counts : null} />
    <MarketBasis point={point} area={area} note={note} />
    <IndexViewport key={id} point={point} id={id} area={area} showMap={!!point} phase={phase} chartFiles={chartFiles} {...stock} />
  </section>;
}
