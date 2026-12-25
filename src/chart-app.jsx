import { trustedQuote, spreadPriceLabels } from "./quote-detail.js";
import { priceGap, isNewGapObservation } from "./price-gap.js";
/**
 * 시세판 React 앱의 복구 소스. 최초 작성자의 JSX는 Git 이력에 없었습니다.
 * 2026-11-27 배포본에서 앱 로직만 분리하고 라이브러리는 npm 패키지로 교체했습니다.
 * 이 파일을 변경한 후 npm run build:chart로 배포 번들을 재생성합니다.
 */
import * as React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import { createTradingChart } from "@funnest/charts-ui";
import { LineChart } from "@funnest/charts-react";
import { HeatmapPanel } from "./heatmap-panel.jsx";
import { cachedMarketHeatmap } from "./use-market-heatmap.js";
import { createPublicationRefresh } from "../assets/publication.js";
import { attachCloseMorph } from "./market-chart-morph.js";
import { collectedRows, createTop, stampText } from "../assets/top-status.js";

// 시세 공급자와 GitHub 저장소 통신은 화면 컴포넌트와 분리한다.
import { BoardDatafeed, buildRegistry, pricePrecision } from "./board-datafeed.js";
import { GithubBoard, readGithubConfig } from "./github-board.js";
import { staleQuoteNotice } from "../assets/freshness.js";
import { shouldAutoCollect } from "./board-refresh-policy.js";
import { boardWithoutCrypto } from "../assets/crypto-visibility.js";
import { activePlanLines } from "../assets/plan-lines.js";
import { flyText, slideFrom, swipeable, textSpot } from "../assets/flow-motion.js";

const JOURNAL = window.saShell ? "" : "log.html"; // 같은 문서 안에서는 주소의 해시만 바꾼다
var UP_COLOR = "var(--up)",
  DOWN_COLOR = "var(--down)",
  formatNumber = (t, e) =>
    t.toLocaleString("ko-KR", {
      minimumFractionDigits: e,
      maximumFractionDigits: e,
    }),
  formatQuotePrice = (t, e) =>
    formatNumber(e, t.country === "KR" && t.kind !== "macro" ? 0 : pricePrecision(t)),
  // 미국 연장장 구분: 2026-12-07부터 밤 세션(증권사 '주간거래')도 온다
  sessionLabel = (s) => (s === "pre" ? "장전" : s === "overnight" ? "주간거래" : "장후"),
  $n = (t) => `${t > 0 ? "+" : t < 0 ? "−" : ""}${Math.abs(t).toFixed(2)}%`, // 다른 탭과 같은 빼기 기호
  changeClass = (t) => (t > 0 ? "is-up" : t < 0 ? "is-down" : "is-flat"),
  quoteUnit = (t) =>
    (t.country === "KR" && t.kind !== "macro") || t.country === "CRYPTO"
      ? "원"
      : t.country === "US" && t.kind !== "macro"
        ? "$"
        : "";
function formatUpdateTime(t) {
  let e = new Date(t),
    n = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: !1,
    }).formatToParts(e),
    i = (a) => n.find((o) => o.type === a)?.value ?? "";
  return `${i("month")}/${i("day")} ${i("hour")}:${i("minute")}`;
}
var isDarkMode = () => !0;
function chartTheme() {
  let t = getComputedStyle(document.documentElement),
    e = (n) => t.getPropertyValue(n).trim();
  return {
    background: e("--panel"),
    surface: e("--raised"),
    text: e("--ink"),
    textSecondary: e("--sub"),
    grid: e("--grid"),
    border: e("--line"),
    crosshair: e("--sub"),
    up: e("--up"),
    down: e("--down"),
    accent: e("--accent"),
    fontFamily: e("--font-ui"),
  };
}
function usePaletteSync(t) {
  React.useEffect(() => {
    let e = window.matchMedia("(prefers-color-scheme: dark)"),
      n = new MutationObserver(t);
    return (
      n.observe(document.documentElement, {
        attributes: !0,
        attributeFilter: ["data-palette"],
      }),
      e.addEventListener?.("change", t),
      () => {
        (n.disconnect(), e.removeEventListener?.("change", t));
      }
    );
  }, [t]);
}
function useBoardData() {
  const owner = React.useMemo(() => window.saShell?.ownerRefresh ?? createPublicationRefresh(), []);
  const [ownerResult, setOwnerResult] = React.useState(null);
  let [t, e] = React.useState(null),
    [n, i] = React.useState("loading"),
    [a, o] = React.useState(""),
    [r, l] = React.useState(""),
    [s, c] = React.useState(null),
    d = React.useRef(null),
    h = React.useRef(null),
    u = React.useRef(null),
    p = React.useRef(!1),
    y = async (S, known) => {
      const head = S.head;
      let g = boardWithoutCrypto(await S.json("market", "snapshot"));
      if (!g) {
        i("empty");
        return;
      }
      // Inline experimental data must not enter asset publication via the shared snapshot.
      if (Object.hasOwn(g, "index_heatmap")) {
        const { index_heatmap, ...ordinary } = g;
        g = ordinary;
      }
      // Read current source when projections exist; deletion is reflected on
      // refresh even if board-data is still on the preceding snapshot.
      const source = !window.saFamily && Object.keys(g.plan_lines || {}).length ? known || await S.planConfig() : null;
      if (head !== S.head) return;
      g = {...g, plan_lines: activePlanLines(source, g.plan_lines)};
      if (!h.current) h.current = new BoardDatafeed((m, b) => S.json(m, b));
      (h.current.update(g), (u.current = g), c(h.current), e(g), i("ready"));
    },
    shown = () => ({
      board: u.current ? { snapshot: u.current } : null,
      KR: cachedMarketHeatmap("KR"), US: cachedMarketHeatmap("US"),
    }),
    // 새 수집 요청(Runner). 같은 문서 안에서는 진행 중인 요청 하나에 합류한다.
    collect = () => d.current && owner.start(d.current.cfg, shown())?.catch(() => {}),
    // 게시된 최신 데이터를 다시 읽기만 한다. 오래됐으면(정규장 10분·코인 1시간) 개인 보기에서 새 수집을 요청한다.
    x = async () => {
      let g = d.current;
      if (!g || p.current) return;
      ((p.current = !0), o(""));
      try {
        l("불러오는 중");
        if (await g.refresh()) await y(g);
        if (!window.saFamily && shouldAutoCollect(u.current)) collect();
      } catch (m) {
        const message = m?.message || "시세를 갱신하지 못했어요.";
        if (u.current) o(message + " 기존 데이터를 유지합니다.");
        else { o(message); i("offline"); }
      } finally {
        ((p.current = !1), l(""));
      }
    };
  return (
    React.useEffect(() => {
      let S = readGithubConfig();
      if (!S) {
        i("setup");
        return;
      }
      d.current = new GithubBoard(S);
      d.current.requestRefresh = () => !window.saFamily && collect();
      const unlisten = owner.subscribe((status, docs, phase) => {
        const board = d.current, pair = status.board?.state === "done" ? docs.board : null;
        if (pair && board?.seed(pair)) y(board).catch(() => {});
        setOwnerResult({ status, docs, phase });
      });
      // 판단 일지 안의 시장 탭: 방금 읽은 수집분을 먼저 그리고 새 게시는 그 위에서 확인한다.
      const seed = window.saShell?.seed();
      if (seed) d.current.seed(seed.board);
      (seed ? y(d.current, seed.alerts).catch(() => {}) : Promise.resolve()).then(() => x());
      let g = () =>
        document.visibilityState === "visible" &&
        !window.saShell?.hidden && // 다른 탭을 보는 동안에는 읽지 않는다
        shouldAutoCollect(u.current) &&
        x();
      const back = () => u.current && x(); // 탭으로 돌아오면 보던 화면을 둔 채 새 게시만 확인
      return (
        document.addEventListener("visibilitychange", g),
        window.addEventListener("sa:market-shown", back),
        () => {
          document.removeEventListener("visibilitychange", g);
          window.removeEventListener("sa:market-shown", back);
          unlisten();
        }
      );
    }, []),
    { snap: t, status: n, feed: s, indexBoard: d.current, error: a, busy: r, ownerResult, pull: collect }
  );
}
// 캔버스 차트를 앱 상태와 연결한다. 종목 변경 시 체결/가격선을 동기화한다.
function ChartStage({ feed: t, symbol: e, onSymbol: n, compact: i, lineRevision }) {
  let a = React.useRef(null),
    o = React.useRef(null),
    r = React.useRef([]),
    l = React.useRef(n);
  l.current = n;
  let s = (c) => {
    (r.current.forEach((h) => h.remove()), (r.current = []));
    const lines = t.registry.get(c)?.lines || [];
    if (!o.current) return;
    for (let h of lines)
      r.current.push(
        o.current.chart.addAlertLine({ price: h.price, label: h.label }),
      );
  };
  // 모바일에서는 차트 위의 작은 내비게이션 대신 손가락 크기의 별도 버튼을 제공한다.
  // scrollBars는 엔진의 과거 페이지 로딩 경로를 그대로 사용한다.
  const navigate = (direction) => {
    const chart = o.current?.chart;
    if (!chart) return;
    if (direction === "latest") { chart.scrollToRealtime(); return; }
    if (direction === "zoom-in") { chart.zoom(1.5); return; }
    if (direction === "zoom-out") { chart.zoom(1 / 1.5); return; }
    const range = chart.timeScale.visibleRange();
    const page = range.to >= range.from ? Math.max(8, Math.round((range.to - range.from + 1) * 0.6)) : 30;
    chart.scrollBars(direction === "past" ? -page : page);
  };
  return (
    React.useEffect(() => {
      if (!a.current) return;
      let c = createTradingChart(a.current, {
        datafeed: t,
        symbol: e,
        resolution: "1D",
        locale: "ko",
        colorScheme: isDarkMode() ? "dark" : "light",
        theme: chartTheme(),
        trading: t.trading(),
        favoriteIntervals: ["60", "1D", "1W", "1M"],
        drawingToolbar: !i,
        legendValues: i ? "crosshair" : "always",
        settings: { navigationButtons: !i },
        storageKey: "board-terminal",
        attribution: !0,
      });
      o.current = c;
      const detachCloseMorph = attachCloseMorph(c.chart, a.current);
      let d = !0,
        h = c.chart.on("symbolChange", (u) => {
          if (d) {
            d = !1;
            try {
              if (!c.chart.indicatorLegend?.().length)
                c.chart.addIndicator("ma");
            } catch {}
          }
          (s(u.symbol), l.current(u.symbol));
        });
      return () => {
        (h(), detachCloseMorph(), c.destroy(), (o.current = null));
      };
    }, [t, i]),
    React.useEffect(() => {
      let c = o.current;
      if (c && c.chart.symbol?.symbol !== e) c.setSymbol(e).catch(() => {});
    }, [e]),
    React.useEffect(() => {
      if (o.current?.chart.symbol?.symbol === e) s(e);
    }, [e, t, lineRevision]),
    usePaletteSync(
      React.useMemo(
        () => () => {
          let c = o.current;
          if (!c) return;
          (c.setColorScheme(isDarkMode() ? "dark" : "light"), c.setTheme(chartTheme()));
        },
        [],
      ),
    ),
    jsxs(Fragment, {
      children: [
        jsx("div", { className: "chart-host", ref: a }),
        i && jsxs("div", {
          className: "chart-mobile-nav",
          role: "group",
          "aria-label": "차트 가로축 이동과 확대",
          children: [
            jsx("button", { type: "button", onClick: () => navigate("past"), "aria-label": "차트를 과거로 이동", children: "과거" }),
            jsx("button", { type: "button", onClick: () => navigate("future"), "aria-label": "차트를 최근 쪽으로 이동", children: "다음" }),
            jsx("button", { type: "button", onClick: () => navigate("zoom-out"), "aria-label": "차트 가로축 축소", children: "축소" }),
            jsx("button", { type: "button", onClick: () => navigate("zoom-in"), "aria-label": "차트 가로축 확대", children: "확대" }),
            jsx("button", { type: "button", onClick: () => navigate("latest"), "aria-label": "최신 시세 위치로 이동", children: "최근" }),
          ],
        }),
      ],
    })
  );
}
// 차트를 펴도 첫 화면에 남도록 휴대폰에서는 종목 바로 보기 제목 줄, 넓은 화면에서는 옆 칸 맨 위에 둔다.
function MarketLinks() {
  if (window.saFamily) return null;
  return jsxs("nav", {
    className: "market-links",
    "aria-label": "시장 추가 분석",
    children: [
      jsx("a", { href: JOURNAL + "#/market/levels", children: "관심가 전체" }),
      jsx("a", { href: JOURNAL + "#/market/etf", children: "ETF 구성 감시" }),
    ],
  });
}
function QuickSymbols({ reg, active, pick }) {
  const items = [...reg.values()].filter(item => item.kind === "watch");
  if (!items.length) return null;
  return jsxs("nav", {
    className: "quick-symbols",
    "aria-label": "관심종목 빠른 선택",
    children: [
      jsxs("div", { className: "quick-head", children: [jsx("span", { className: "quick-title", children: "종목 바로 보기" }), jsx(MarketLinks, {})] }),
      jsx("div", {
        className: "quick-track",
        children: items.map(item => jsx("button", {
          type: "button",
          className: `quick-pick ${active === item.sym ? "is-active" : ""}`,
          "aria-pressed": active === item.sym,
          onClick: () => pick(item.sym),
          title: `${item.name} (${item.sym})`,
          children: item.name,
        }, item.sym)),
      }),
    ],
  });
}
function MacroTicker({ snap: t, reg: e, active: n, pick: i }) {
  return jsx("nav", {
    className: "tape",
    "aria-label": "지수와 매크로",
    children: jsx("div", {
      className: "tape-track",
      children: t.macro.map((a) => {
        let o = e.get(a.sym);
        return jsxs(
          "button",
          {
            className: `tick ${n === a.sym ? "is-active" : ""}`,
            "aria-pressed": n === a.sym,
            onClick: () => i(a.sym),
            type: "button",
            children: [
              jsx("span", { className: "tick-name", children: a.name }),
              jsxs("span", {
                className: "tick-row",
                children: [
                  jsxs("span", {
                    className: "tick-last",
                    children: [formatQuotePrice(o, a.last), a.unit ?? ""],
                  }),
                  jsx("span", {
                    className: `tick-chg ${changeClass(a.chg_pct)}`,
                    children: a.change_unavailable ? "전일비 없음" : $n(a.chg_pct),
                  }),
                ],
              }),
              jsx("span", {
                className: "tick-spark",
                "aria-hidden": "true",
                children: jsx(LineChart, {
                  series: [{ id: "s", data: a.spark.slice(-30) }],
                  height: 22,
                  inset: 2,
                  strokeWidth: 1.5,
                  animate: !1,
                  baseline: a.spark[a.spark.length - 31] ?? a.spark[0],
                  splitColors: SPARK_INK,
                }),
              }),
            ],
          },
          a.sym,
        );
      }),
    }),
  });
}
// 작은 추이는 모양만 알린다. 오르내림의 색은 바로 옆 등락률 하나가 맡아 서로 어긋나 보이지 않는다.
const SPARK_INK = { above: "var(--sub)", below: "var(--sub)" };
var WATCH_GROUPS = [
  {
    id: "main",
    label: "주 계좌",
    test: (t) => !!t.watch?.accounts.some((e) => e.account === "main"),
  },
  {
    id: "crypto",
    label: "코인",
    test: (t) => !!t.watch?.accounts.some((e) => e.account === "crypto"),
  },
  ...(window.saFamily
    ? []
    : [
        {
          id: "bio",
          label: "바이오 계좌",
          test: (t) => !!t.watch?.accounts.some((e) => e.account === "bio"),
        },
        {
          id: "pension",
          label: "퇴직연금",
          test: (t) => !!t.watch?.accounts.some((e) => e.account === "pension"),
        },
      ]),
  {
    id: "watch",
    label: "관심가 대기",
    test: (t) => !!t.watch && t.watch.accounts.length === 0,
  },
];
function CompactExtendedQuote({item, layer, unit=""}) {
  if (!layer) return null;
  const comparison=layer.change===null?"기준 시세와 비교하지 않음":layer.closeDate+" 정규장 종가 대비";
  return jsx("small",{
    className:"extended-note",
    title:comparison+" · "+layer.at,
    children:`${sessionLabel(layer.session)} ${unit}${formatQuotePrice(item,layer.last)}${layer.change===null?"":" ("+$n(layer.change)+")"}`,
  });
}
function Watchlist({ reg: t, active: e, pick: n, quoteFor }) {
  let i = [...t.values()].filter((a) => a.kind === "watch");
  return jsx("div", {
    className: "watch",
    children: WATCH_GROUPS.map((a) => {
      let o = i.filter(a.test);
      if (!o.length) return null;
      return jsxs(
        "section",
        {
          className: "w-group",
          "aria-label": a.label,
          children: [
            jsxs("h3", {
              className: "w-head",
              children: [a.label, jsx("span", { children: o.length })],
            }),
            o.map((r) => {
              const detail=quoteFor(r);
              let l = r.watch.accounts[0],
                s = detail.trusted && l?.avg ? (detail.last / l.avg - 1) * 100 : null;
              return jsxs(
                "button",
                {
                  "aria-current": e === r.sym ? "true" : undefined,
                  type: "button",
                  className: `w-row ${e === r.sym ? "is-active" : ""}`,
                  "data-sym": r.sym,
                  onClick: (event) => n(r.sym, null, event.currentTarget),
                  children: [
                    jsxs("span", {
                      className: "w-name",
                      children: [
                        jsx("b", { children: r.name }),
                        jsxs("small", {
                          children: [
                            r.watch.code,
                            s !== null &&
                              jsxs(Fragment, {
                                children: [
                                  " · 평단 대비 ",
                                  jsx("i", {
                                    className: changeClass(s),
                                    children: $n(s),
                                  }),
                                ],
                              }),
                          ],
                        }),
                      ],
                    }),
                    jsx("span", {
                      className: "w-spark",
                      "aria-hidden": "true",
                      children:
                        r.spark &&
                        jsx(LineChart, {
                          series: [{ id: "s", data: r.spark.slice(-40) }],
                          height: 26,
                          inset: 2,
                          strokeWidth: 1.5,
                          animate: !1,
                          baseline: r.spark[Math.max(0, r.spark.length - 41)],
                          splitColors: SPARK_INK,
                        }),
                    }),
                    jsxs("span", {
                      className: "w-quote",
                      children: [
                        jsx("b", { children: detail.last===null?"가격 미확인":(quoteUnit(r)==="$"?"$":"")+formatQuotePrice(r,detail.last) }),
                        jsx("i", {
                          className:`chip ${changeClass(detail.change)}`,
                          children: detail.change===null?"전일비 없음":$n(detail.change),
                        }),
                        !detail.trusted && jsx("small",{className:"sub",children:detail.label}),
                        jsx(CompactExtendedQuote,{item:r,layer:detail.layer}),
                      ],
                    }),
                  ],
                },
                r.sym,
              );
            }),
          ],
        },
        a.id,
      );
    }),
  });
}
function PriceLadder({ e: t, feed: e, crypto: n, detail }) {
  const gap=priceGap(t,detail);
  const railId = React.useId();
  const [openGroups,setOpenGroups] = React.useState(() => new Set());
  React.useEffect(() => setOpenGroups(new Set()), [t.sym]);
  const observed = React.useRef(null), gapMarker = React.useRef(null);
  const gapFlight = React.useRef(null);
  let [i, a] = React.useState(null);
  React.useEffect(() => {
    let x = !0;
    return (
      e.bars(t, "1D").then((S) => {
        if (!x || !S.length) return;
        let g = S.slice(-252);
        a({
          sym: t.sym,
          hi: Math.max(...g.map((m) => m.high)),
          lo: Math.min(...g.map((m) => m.low)),
        });
      }),
      () => {
        x = !1;
      }
    );
  }, [t.sym, e]);
  let o = detail.trusted ? [{price:detail.last,label:detail.label==="정규장 종가"?detail.label:"기준 시세",kind:"now"}] : [];
  for (let x of t.watch?.accounts ?? [])
    if (x.avg) o.push({ price: x.avg, label: "내 평단", kind: "avg" });
  for (let x of t.lines ?? [])
    o.push({ price: x.price, label: x.label, kind: "line", op: x.op, reference: x.reference_only });
  if (i?.sym === t.sym && Number.isFinite(i.hi) && Number.isFinite(i.lo))
    (o.push({ price: i.hi, label: "52주 최고", kind: "hi" }),
      o.push({ price: i.lo, label: "52주 최저", kind: "lo" }));
  const seen=new Set();
  o=o.flatMap(x=>{
    const key=JSON.stringify([x.kind,x.price,x.label,x.op,!!x.reference]);
    if(!Number.isFinite(x.price)||seen.has(key)) return [];
    seen.add(key);
    return [{...x,key}];
  });
  const r=Math.min(...o.map(x=>x.price)), l=Math.max(...o.map(x=>x.price));
  const s=Math.max(200,Math.min(300,o.length*26),(o.length-1)*26);
  const c=price=>l===r?s/2:((l-price)/(l-r))*s;
  const d=spreadPriceLabels(o.map(x=>({...x,y:c(x.price)})),s)
    .map(x=>({...x,y:x.y+14,labelY:x.labelY+14}));
  const groups=new Map();
  for(const row of d){
    if(!groups.has(row.group)) groups.set(row.group,[]);
    groups.get(row.group).push(row);
  }
  const collisions=[...groups.values()].filter(group=>group.length>1).map((group,index)=>({
    key:JSON.stringify([t.sym,group.map(x=>x.key).sort()]),group,detailId:`${railId}-levels-${index}`,
    // Keep an actionable interest level readable when folded. The quote
    // remains above the rail and every tick retains its original coordinate.
    display:group.find(x=>x.kind==="line"&&!x.reference)??
      group.find(x=>x.kind==="now")??group[Math.floor(group.length/2)],
  }));
  const shown=new Map(d.map(x=>[x.key,x.labelY])), detailed=new Set();
  for(const {key,group,display} of collisions){
    if(openGroups.has(key)){
      for(const row of group) detailed.add(row.key);
      continue;
    }
    for(const row of group) shown.delete(row.key);
    shown.set(display.key,display.y);
  }
  let u=s+28,
    p = t.watch?.accounts[0],
    y = detail.trusted && p?.avg ? (detail.last / p.avg - 1) * 100 : null;
  const nowY = d.find(x => x.kind === "now")?.y;
  const lineY = gap && d.find(x => x.kind === "line" && !x.reference &&
    x.price === gap.price && x.label === gap.label && x.op === gap.op)?.y;
  const span = Number.isFinite(nowY) && Number.isFinite(lineY);
  const { sym, date, last, label, price, op } = gap ?? {};
  React.useLayoutEffect(() => {
    const before = observed.current;
    const next = date && span ? {sym, date, last, label, price, op, nowY} : null;
    observed.current = next;
    if (before?.sym !== sym || before?.date !== date || !span) {
      gapFlight.current?.cancel();
      gapFlight.current = null;
    }
    const marker = gapMarker.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!isNewGapObservation(before, next) || motion.matches || document.hidden ||
        typeof marker?.animate !== "function") return;
    const offset = before.nowY - nowY;
    if (!offset) return; // identical layout: no fabricated direction or distance
    gapFlight.current = marker.animate(
      [{transform: `translateY(${offset}px)`, opacity: .7}, {transform: "none", opacity: 1}],
      {duration: 270, easing: "ease-out"},
    );
  }, [sym, date, last, label, price, op, span, nowY]);
  React.useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => gapFlight.current?.cancel();
    motion.addEventListener("change", stop);
    return () => { stop(); motion.removeEventListener("change", stop); };
  }, []);
  return jsxs("div", {
    className: "ladder",
    children: [
      jsxs("div", {
        className: "ladder-top",
        children: [
          jsxs("div", {
            children: [
              jsx("h3", { className: "panel-h", children: t.name }),
              jsxs("p", {
                className: "sub",
                children: [
                  [t.watch?.code ?? t.sym, t.kind === "macro" ? t.macro.group : t.kind === "heat" ? t.heat.sector : "내 종목"]
                    .filter(Boolean).join(" · "),
                ],
              }),
            ],
          }),
          jsxs("div", {
            className: "ladder-price",
            children: [
              jsxs("b", {
                children: detail.last===null?"가격 미확인":[
                  quoteUnit(t) === "$" ? "$" : "",
                  formatQuotePrice(t,detail.last),
                  quoteUnit(t) === "원" ? "원" : "",
                ],
              }),
              jsx("span", {className:changeClass(detail.change),children:detail.change===null?"전일비 없음":$n(detail.change)}),
              !detail.trusted && jsx("small",{className:"sub",children:detail.label}),
              jsx(CompactExtendedQuote,{item:t,layer:detail.layer,unit:quoteUnit(t)==="$"?"$":""}),
            ],
          }),
        ],
      }),
      t.country === "CRYPTO" &&
        n &&
        jsxs("div", {
          className: "goal",
          children: [
            jsxs("div", {
              className: "goal-top",
              children: [
                jsxs("span", { children: ["목표 ", n.goal, " ", n.symbol] }),
                jsxs("b", {
                  children: [
                    n.qty.toFixed(4),
                    " ",
                    jsxs("small", { children: ["/ ", n.goal] }),
                  ],
                }),
              ],
            }),
            jsx("div", {
              className: "goal-bar",
              role: "img",
              "aria-label": `목표의 ${((n.qty / n.goal) * 100).toFixed(1)}%`,
              children: jsx("i", {
                style: { width: `${Math.min(100, (n.qty / n.goal) * 100)}%` },
              }),
            }),
            jsxs("p", {
              className: "sub",
              children: [
                ((n.qty / n.goal) * 100).toFixed(1),
                "% · 남은 ",
                (n.goal - n.qty).toFixed(5),
                " ",
                n.symbol,
                " ≈ ",
                detail.trusted ? formatNumber((n.goal - n.qty) * detail.last, 0)+"원" : "가격 미확인",
              ],
            }),
          ],
        }),
      p &&
        jsxs("dl", {
          className: "pos",
          children: [
            jsxs("div", {
              children: [
                jsx("dt", { children: "보유" }),
                jsxs("dd", {
                  children:
                    t.country === "CRYPTO"
                      ? [Number(p.qty.toFixed(8)), " ", t.watch?.code ?? ""]
                      : [formatNumber(p.qty, 0), "주"],
                }),
              ],
            }),
            jsxs("div", {
              children: [
                jsx("dt", { children: "평단" }),
                jsxs("dd", {
                  children: [quoteUnit(t) === "$" ? "$" : "", formatQuotePrice(t, p.avg)],
                }),
              ],
            }),
            jsxs("div", {
              children: [
                jsx("dt", { children: "평가손익" }),
                jsx("dd", { className: changeClass(y), children: y===null?"시세 비교 불가":$n(y) }),
              ],
            }),
          ],
        }),
      gap && jsxs("div", {
        className: "price-gap",
        children: [
          jsxs("span", {children: ["관심가 간격 · ", gap.label, " ", jsx("b", {children: $n(gap.distance)})]}),
          jsx("small", {children: `${gap.date} 관측가 대비 · 체결 여부와 별개`}),
        ],
      }),
      collisions.length>0 && jsx("div",{
        className:"rung-controls",
        children:collisions.map(({key,group,detailId})=>{
          const open=openGroups.has(key);
          const hi=formatQuotePrice(t,group[0].price), lo=formatQuotePrice(t,group.at(-1).price);
          return jsxs("button",{
            type:"button","aria-controls":`${railId} ${detailId}`,"aria-expanded":open,
            onClick:()=>setOpenGroups(previous=>{
              const next=new Set(previous);
              if(next.has(key)) next.delete(key); else next.add(key);
              return next;
            }),
            children:[open ? "가까운 선 접기" : "가까운 선 "+group.length+"개 펼치기",
              jsx("small",{children:hi===lo?hi:lo+"–"+hi})],
          },key);
        }),
      }),
      jsxs("div", {
        id:railId,
        className: "rail",
        style: { height: u },
        role: "list",
        "aria-label": "내 가격선",
        children: [
          jsx("span", { className: "rail-bar", "aria-hidden": "true" }),
          span && jsx("span", {
            className: "price-gap-bracket", "aria-hidden": "true",
            style: { top: Math.min(nowY, lineY), height: Math.abs(nowY - lineY) },
          }),
          span && jsx("span", {
            className: "price-gap-marker", ref: gapMarker, "aria-hidden": "true", style: { top: nowY },
          }),
          jsx("svg",{
            className:"rung-leaders",viewBox:"0 0 34 "+u,"aria-hidden":"true",
            children:d.filter(x=>shown.has(x.key)&&Math.abs(x.y-shown.get(x.key))>.25).map(x=>
              jsx("path",{d:"M 8 "+x.y+" H 15 L 32 "+shown.get(x.key)},x.key)),
          }),
          d.map(x=>{
            const g=detail.trusted?(x.price/detail.last-1)*100:NaN, labelY=shown.get(x.key), visible=labelY!=null;
            const readable=visible&&!detailed.has(x.key);
            return jsxs("div",{
              role:readable?"listitem":"presentation","aria-hidden":readable?undefined:"true",
              className:"rung rung-"+x.kind,"data-price-label":x.label,
              style:{top:x.y,"--rung-offset":((labelY??x.y)-x.y)+"px"},
              children:[
                jsx("span",{className:"rung-tick","aria-hidden":"true"}),
                visible&&jsxs("span",{
                  className:"rung-caption"+(Math.abs(x.y-labelY)>.25?" rung-fanned":""),
                  children:[
                    jsx("span",{className:"rung-label",title:x.label,children:x.label}),
                    jsx("span",{className:"rung-price",children:formatQuotePrice(t,x.price)}),
                    jsx("span",{className:"rung-dist",children:x.kind==="now"||!Number.isFinite(g)?"":$n(g)}),
                  ],
                }),
              ],
            },x.key);
          }),
        ],
      }),
      // Expanded details wrap in normal document flow below the rail. They
      // never stretch, move, or add a financial tick to make room for text.
      ...collisions.map(({key,group,detailId})=>{
        const open=openGroups.has(key), unit=quoteUnit(t);
        return jsxs("section",{
          id:detailId,className:"rung-details",hidden:!open,"aria-labelledby":detailId+"-title",
          children:open?[
            jsx("h4",{id:detailId+"-title",className:"rung-details-title",children:"가격선 전체 이름·조건"}),
            jsx("ul",{role:"list",children:group.map(row=>{
              const direction=row.op==="<="?"이하":row.op===">="?"이상":row.op==="<"?"미만":row.op===">"?"초과":"";
              const amount=(unit==="$"?"$":"")+formatQuotePrice(t,row.price)+(unit==="원"?"원":t.macro?.unit||"");
              return jsxs("li",{
                children:[
                  jsx("span",{children:row.label}),
                  jsxs("span",{className:"rung-details-meta",children:[
                    jsx("b",{children:amount+(row.kind==="line"&&direction?" "+direction:"")}),
                    row.kind==="line"&&!direction&&jsx("small",{className:"sub",children:"조건 방향 미표기"}),
                    row.reference&&jsx("small",{className:"sub",children:"참고선 · 주문 아님"}),
                  ]}),
                ],
              },row.key);
            })}),
          ]:null,
        },key);
      }),
      t.lines?.some(x => x.reference_only) &&
        jsx("p", {className: "sub", children: "QLD 단계 매수 참고선 · 지수 하락 시나리오 · 별도 주문 아님"}),
      !t.lines?.length &&
        t.kind === "watch" &&
        jsx("p", { className: "sub", children: "걸어 둔 관심가가 없어요." }),
      !t.lines?.length &&
        t.kind !== "watch" &&
        t.country !== "CRYPTO" &&
        jsx("p", {
          className: "sub",
          children: "내 종목이 아니라 평단·관심가 없이 1년 범위만 보여요.",
        }),
    ],
  });
}
function useCompactLayout() {
  let [e, n] = React.useState(
    () => window.matchMedia("(max-width: 760px)").matches,
  );
  return (
    React.useEffect(() => {
      let i = window.matchMedia("(max-width: 760px)"),
        a = () => n(i.matches);
      return (
        i.addEventListener?.("change", a),
        () => i.removeEventListener?.("change", a)
      );
    }, []),
    e
  );
}
// Selected quote belongs to the chart workspace; collection time is not price time.
// 휴대폰에서는 이 카드를 옆으로 밀어 관심종목의 이웃으로 넘어간다. 차트 안쪽은 과거 이동에 쓰므로 카드만 반응한다.
function SelectedQuote({item, detail, place, turn}) {
  const card = React.useRef(null), live = React.useRef(turn);
  live.current = turn;
  const can = !!place;
  React.useEffect(() => can ? swipeable(card.current, dir => {
    if (!live.current(dir)) return false;
    slideFrom(card.current, dir);
  }) : undefined, [can]);
  const unit=quoteUnit(item);
  const price=value=>(unit==="$"?"$":"")+formatQuotePrice(item,value)+(unit==="원"?"원":item.macro?.unit||"");
  const metadata=(at,source)=>[at ? formatUpdateTime(at)+" KST · " : "시각 미표기 · ",source];
  return jsxs("header",{
    className:"selected-quote"+(can?" is-swipeable":""),
    ref:card,
    children:[
      can&&jsx("i",{className:"quote-place","aria-hidden":"true",style:{"--n":place.count,"--i":place.index}}),
      jsxs("div",{className:"selected-identity",children:[
        jsx("h2",{children:item.name}),
        jsx("p",{className:"sub",children:[item.watch?.code||item.sym," · ",detail.date||"가격일 미확인"]}),
        detail.stale&&jsx("p",{className:"selected-stale",role:"status",children:"최신 시세 미확인"}),
      ]}),
      jsxs("div",{className:"selected-price",children:[
        jsx("small",{className:"sub selected-session",children:detail.label}),
        jsx("b",{children:detail.last===null?"가격 미확인":price(detail.last)}),
        jsx("span",{className:changeClass(detail.change),children:detail.change===null?"전일비 없음":$n(detail.change)}),
        (detail.layer||detail.at||detail.source!=="출처 미표기")&&jsx("small",{
          className:"sub selected-quote-basis",children:metadata(detail.at,detail.source),
        }),
      ]}),
      detail.layer&&jsxs("details",{className:"selected-extended",children:[
        jsxs("summary",{children:[
          jsx("span",{children:sessionLabel(detail.layer.session)+" 관측"}),
          jsx("strong",{children:price(detail.layer.last)}),
        ]}),
        jsxs("div",{className:"selected-extended-detail",children:[
          jsx("small",{className:"sub",children:metadata(detail.layer.at,detail.layer.source)}),
          jsx("small",{className:"sub",children:detail.layer.change===null?"기준 시세와 비교하지 않음":
            detail.layer.closeDate+" 정규장 종가 대비 "+$n(detail.layer.change)}),
        ]}),
      ]},item.sym),
    ],
  });
}
const rowText = row => [row.querySelector(".w-name b"), row.querySelector(".w-quote b")];
const quoteText = () => [document.querySelector(".selected-identity h2"), document.querySelector(".selected-price b")];
const quoteSpots = () => quoteText().map(textSpot);
// 머리글은 네 탭이 함께 쓴다. 판단 일지 안에서는 그린 수집분만 알리고, 시장을 직접 열었을 때는 같은 머리글을 여기서 움직인다.
let ownTop = null;
function useTopStatus({ snap, busy, error, ownerResult, pull }) {
  const live = React.useRef(null);
  live.current = { snap, busy, pull };
  React.useEffect(() => {
    if (window.saShell) return;
    ownTop ??= createTop({
      header: document.querySelector("header.top"),
      ready: () => !!live.current.snap && !live.current.busy,
      start: () => live.current.pull(),
    });
    document.getElementById("settings-link").href = "log.html" + (window.saFamily ? "?view=family" : "") + "#/settings";
  }, []);
  React.useLayoutEffect(() => {
    if (window.saShell) { window.saShell.report?.(snap ? { snapshot: snap, busy: !!busy, collect: () => live.current.pull() } : null); return; }
    if (!ownTop) return;
    const late = snap?.stale_quotes?.length;
    ownTop.show({
      refresh: ownerResult && [ownerResult.status, ownerResult.docs, ownerResult.phase], paintedAt: snap?.asof, reading: !!busy,
      late: late ? window.saFamily ? "일부 시세 지연" : `시세 ${late}건 지연` : "",
      rest: !snap ? error || "시세 연결 전" : `${stampText(snap.asof)} 수집`,
      notes: collectedRows(snap),
    });
  });
}
// Chart is the primary workspace; market context follows the selected-symbol tools.
function StockBoardApp() {
  let { snap: t, status: e, feed: n, indexBoard, error: i, busy: a, ownerResult, pull: o } = useBoardData(),
    r = useCompactLayout(),
    [l, s] = React.useState(() => {
      try {
        return localStorage.getItem("board:last") || "QLD";
      } catch {
        return "QLD";
      }
    }),
    [c, d] = React.useState("watch"),
    // F안: 휴대폰에서는 트레이딩 차트를 종목을 고를 때만 연다. 처음 화면은 시장 상태·관심종목이 주인공.
    [open, setOpen] = React.useState(false),
    [heatOrigin, setHeatOrigin] = React.useState(null),
    heatReturn = React.useRef(null),
    chartToggle = React.useRef(null),
    chartRow = React.useRef(null), // 차트를 연 관심종목 줄과 그 줄의 화면 높이. 접으면 그 자리로 돌아간다.
    turnChart = next => {
      const from = next ? null : chartRow.current;
      chartRow.current = null;
      const spots = from ? quoteSpots() : [];
      flushSync(() => setOpen(next));
      const row = from && document.querySelector(`.w-row[data-sym="${CSS.escape(from.sym)}"]`);
      (row || chartToggle.current)?.focus({ preventScroll: true });
      if (row) scrollBy({ top: row.getBoundingClientRect().top - from.top, behavior: "instant" });
      if (row) rowText(row).forEach((el, i) => flyText(spots[i], el, 280));
    },
    h = React.useMemo(() => (t ? buildRegistry(t) : new Map()), [t]),
    // 데스크톱은 목록과 차트가 동시에 열린다. 첫 symbolChange가 요청 종목을 기본값으로 덮지 않도록 처음부터 맞춘다.
    requested = code => code && [...h.values()].find(x => x.watch?.code === code || x.sym === code),
    u = requested(window.saShell?.symbol)?.sym ?? (h.has(l) ? l : h.has("QLD") ? "QLD" : [...h.keys()][0]),
    p = u ? h.get(u) : void 0,
    y = (x, heatTarget = null, row = null) => {
      if (!h.has(x)) return;
      const spots = row && r ? rowText(row).map(textSpot) : [];
      if (spots.some(Boolean)) {
        // 누른 줄의 이름과 가격이 제목 자리로 옮겨 가고 그 아래로 차트가 펴진다
        chartRow.current = { sym: x, top: row.getBoundingClientRect().top };
        flushSync(() => { setHeatOrigin(null); s(x); setOpen(true); });
        try {
          localStorage.setItem("board:last", x);
        } catch {}
        document.querySelector(".quick-symbols, .stage")?.scrollIntoView({ behavior: "instant", block: "start" });
        quoteText().forEach((el, i) => flyText(spots[i], el));
        document.querySelector(".chart-host")?.animate({ clipPath: ["inset(0 0 100% 0)", "inset(0)"] }, { duration: 340, easing: "cubic-bezier(.32,.72,0,1)" });
        return;
      }
      setHeatOrigin(heatTarget);
      chartRow.current = row ? { sym: x, top: row.getBoundingClientRect().top } : null;
      s(x);
      setOpen(true);
      try {
        localStorage.setItem("board:last", x);
      } catch {}
      if (heatTarget) {
        requestAnimationFrame(() => {
          heatReturn.current?.focus({ preventScroll: true });
          heatReturn.current?.closest(".stage")?.scrollIntoView({ block: "start" });
        });
      } else if (r)
        document
          .querySelector(".quick-symbols, .stage")
          ?.scrollIntoView?.({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    };
  useTopStatus({ snap: t, busy: a, error: i, ownerResult, pull: o });
  // 종목 시트의 '차트에서 보기': 시장 탭이 그 종목의 차트를 편 상태로 열린다.
  const pickRef = React.useRef(null);
  pickRef.current = h.size ? y : null;
  React.useEffect(() => {
    const take = () => {
      const code = window.saShell?.symbol;
      if (!code || !pickRef.current) return;
      window.saShell.symbol = null;
      const found = requested(code);
      if (found) pickRef.current(found.sym);
    };
    take();
    window.addEventListener("sa:market-shown", take);
    return () => window.removeEventListener("sa:market-shown", take);
  }, [h]);
  if (e !== "ready" || !t || !n || !p)
    return jsx("main", {
      className: "empty",
      children: jsxs("div", {
        className: "empty-card",
        children: [
          jsx("h1", { className: "empty-title", children: "시장" }),
          e === "loading" &&
            jsx("p", {
              children:
                "저장된 시장 데이터를 불러오는 중이에요. 처음이면 잠시 걸릴 수 있어요.",
            }),
          e === "empty" &&
            jsx("p", {
              children:
                "아직 시장 데이터가 없어요. stock-advisor의 board 작업이 한 번 돌면 채워져요.",
            }),
          e === "offline" &&
            jsx("p", { children: i || "시장 데이터를 불러오지 못했어요." }),
          e === "setup" && (window.saFamily
            ? jsxs("p", {children: ["공유 전용 데이터가 아직 준비되지 않았습니다. 개인용 토큰을 전달하지 마세요. 가족용 읽기 토큰은 ", jsx("a", {href: "log.html?view=family#/assets", children: "자산 화면"}), "에서 넣을 수 있어요."]})
            : jsxs("p", {
              children: [
                "판단 일지와 같은 GitHub 토큰으로 시세를 읽어요. ",
                jsx("a", {
                  href: JOURNAL + "#/settings",
                  children: "판단 일지 설정",
                }),
                "에서 토큰을 먼저 넣어 주세요.",
              ],
            })),
        ],
      }),
    });
  // Use one observation time and one verdict per symbol for this render.
  // No long-lived cache: the next render rechecks expiry with its own clock.
  const quoteNow = Date.now(), quotes = new Map();
  const quoteFor = item => {
    if (!quotes.has(item.sym)) quotes.set(item.sym, trustedQuote(item, t, quoteNow));
    return quotes.get(item.sym);
  };
  const selectedQuote = quoteFor(p);
  const watched = r ? [...h.values()].filter(x => x.kind === "watch") : [], near = watched.findIndex(x => x.sym === u);
  const turn = dir => {
    const next = watched[near + dir];
    if (!next) return false;
    chartRow.current = null;
    flushSync(() => { setHeatOrigin(null); s(next.sym); });
    try {
      localStorage.setItem("board:last", next.sym);
    } catch {}
    const pickEl = document.querySelector(".quick-pick.is-active"), track = pickEl?.parentElement;
    if (track) track.scrollLeft += pickEl.getBoundingClientRect().left - track.getBoundingClientRect().left - (track.clientWidth - pickEl.offsetWidth) / 2;
    return true;
  };
  return jsxs("div", {
    className: "shell",
    children: [
      jsx("h1", { className: "market-name", children: "시장" }),
      i && jsx("p", { className: "alert", role: "alert", children: i }),
      !!t.stale_quotes?.length && jsx("p", {
        className: "alert", role: "status",
        children: window.saFamily ? "일부 종목의 최신 종가를 받지 못했습니다. 기존 가격은 최신 시세가 아닙니다."
          : staleQuoteNotice(t.stale_quotes, formatUpdateTime(t.asof)),
      }),
      jsxs("div", {
        className: "main",
        children: [
          r && jsx(QuickSymbols, { reg: h, active: u, pick: y }),
          jsx("section", {
            className: "stage",
            "aria-label": `${p.name} 차트`,
            children: [
              heatOrigin && (!r || c === "heat") && jsx("button", {
                ref: heatReturn, className: "heat-return", type: "button", children: "‹ 히트맵으로",
                onClick: () => {
                  // Rotating the device can shrink a proportional tile below
                  // the minimum tap size. Prefer its exact listing in the list.
                  const chart = heatOrigin.dataset?.chart;
                  const target = heatOrigin.isConnected ? heatOrigin
                    : (chart && [...document.querySelectorAll(".heat .heat-index-list button[data-chart]:enabled")]
                      .find(el => el.dataset.chart === chart && el.getClientRects().length))
                      || document.querySelector('.heat [aria-pressed="true"]');
                  target?.focus({ preventScroll: true });
                  target?.scrollIntoView({ block: "center" });
                },
              }),
              jsx(SelectedQuote, { item: p, detail: selectedQuote, place: near >= 0 && watched.length > 1 ? { index: near, count: watched.length } : null, turn }),
              !r || open
                ? jsx(ChartStage, {
                    feed: n,
                    symbol: u,
                    onSymbol: (x) => h.has(x) && s(x),
                    compact: r,
                    lineRevision: JSON.stringify(p.lines || []),
                  })
                : jsx("button", {
                    type: "button",
                    className: "chart-open",
                    ref: chartToggle,
                    "aria-expanded": "false",
                    onClick: () => turnChart(true),
                    children: `${p.name} 차트 보기`,
                  }),
              r && open && jsx("button", {
                type: "button",
                className: "chart-close",
                ref: chartToggle,
                "aria-expanded": "true",
                onClick: () => turnChart(false),
                children: "차트 접기",
              }),
            ],
          }),
          r &&
            jsxs("div", {
              className: "seg seg-wide",
              role: "tablist",
              "aria-label": "보기",
              children: [
                jsx("button", {
                  role: "tab",
                  "aria-selected": c === "watch",
                  className: c === "watch" ? "on" : "",
                  onClick: () => d("watch"),
                  type: "button",
                  children: "관심종목",
                }),
                jsx("button", {
                  role: "tab",
                  "aria-selected": c === "levels",
                  className: c === "levels" ? "on" : "",
                  onClick: () => d("levels"),
                  type: "button",
                  children: "가격선",
                }),
                jsx("button", {
                  role: "tab",
                  "aria-selected": c === "heat",
                  className: c === "heat" ? "on" : "",
                  onClick: () => d("heat"),
                  type: "button",
                  children: "히트맵",
                }),
              ],
            }),
          jsxs("aside", {
            className: "side",
            hidden: r && c === "heat",
            children: [
              !r && jsx(MarketLinks, {}),
              (!r || c === "watch") &&
                jsxs("div", {
                  className: "panel panel-watch",
                  children: [
                    jsx("h2", { className: "panel-h", children: "관심종목" }),
                    jsx(Watchlist, { reg: h, active: u, pick: y, quoteFor }),
                  ],
                }),
              (!r || c === "levels") &&
                jsx("div", {
                  className: "panel panel-ladder",
                  children: jsx(PriceLadder, { e: p, feed: n, crypto: t.crypto, detail: selectedQuote }),
                }),
            ],
          }),
        ],
      }),
      // 휴대폰에서 히트맵을 고르면 탭 바로 아래에 히트맵이 오고, 지수와 매크로는 그 뒤로 간다. key가 있어 회전해도 상태가 남는다.
      ...((r ? ["heat", "context"] : ["context", "heat"]).map(part => part === "context" ? jsxs("section", {
        className: "market-context",
        "aria-label": "시장 맥락 및 추가 분석",
        children: [
          jsx("h2", {className:"panel-h", children:"지수와 매크로"}),
          jsx(MacroTicker, { snap: t, reg: h, active: u, pick: y }),

        ],
      }, part) : (!r || c === "heat") && jsx(HeatmapPanel, { snap: t, pick: y, active: u, registry: h, indexBoard, ownerDocs: ownerResult?.docs }, part))),
      jsx("footer", {
        className: "foot",
        children:
          "시장 운영 중에는 자동 수집하고, 휴장 중에는 기존 종가를 보여 줍니다. 새로 불러오기를 누르면 직접 수집합니다(보통 30~40초). 종가일과 수집일은 다를 수 있습니다. 차트: Funnest Charts.",
      }),
    ],
  });
}
createRoot(document.getElementById("root")).render(jsx(StockBoardApp, {}));
