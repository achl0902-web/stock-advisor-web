// 기록 탭 위쪽(최신 판단과 주문, 걸어 둔 주문, 다가오는 날짜, 성적 요약)과 시세판 홈 패널(가까운 관심가, QLD 전략 상태).
import { DEC, state, shownRuns, accountLabel, accountShort, levelItems, levelLabel, levelNote, nearest, upcoming, scoreSummary, todayKST } from "./store.js";
import { view, esc, money, nf, pp, tone, dateLabel, dday, distText, seal, confidence, ticket, ticketWatch, runRow, head, moreLink, icon, executionBlockedBadge } from "./ui.js";

const QLD_PAGE = "https://achl0902-web.github.io/back-testing/qld/";

function hero(r) {
  if (!r) return `<section class="panel"><p class="none">아직 끝난 판단이 없습니다. Claude에게 종목 분석을 요청하면 여기에 나타납니다.</p></section>`;
  const d = DEC[r.dec.decision];
  const href = `#/run/${encodeURIComponent(r.id)}`;
  return `<section class="hero hero-${d?.tone || "flat"}">
    <a class="hero-top" href="${href}">
      ${seal(r.dec.decision)}
      <span class="hero-id">
        <span class="hero-when"><span>${dateLabel(r.at)}</span><span>${esc(accountLabel(r.accountKey))}</span></span>
        <h1>${esc(r.name)}</h1>
        <span class="hero-meta"><b class="tone-${d?.tone || "flat"}">${esc(d?.label || r.dec.decision)}</b><span class="fig">${money(r.price, r.currency)}</span>${confidence(r.dec.confidence)}</span>
      </span>
    </a>
    ${executionBlockedBadge(r.executionBlocked)}
    ${r.dec.gist ? `<p class="gist">${esc(r.dec.gist)}</p>` : ""}
    ${r.executionBlocked ? ticketWatch(r.plan) : ticket(r.plan)}
    ${moreLink(href, "근거와 점검 보기")}
  </section>`;
}

// 넣었지만 체결을 확인하기 전인 주문 (config/open_orders.json)
function ordersPanel() {
  const m = state.model;
  if (!m.openOrders.length) return "";
  const today = todayKST();
  return `<section class="panel panel-accent">
    ${head("걸어 둔 주문", `<span class="hint">체결 확인 전 ${m.openOrders.length}건</span>`)}
    <ul class="ticket">${m.openOrders.map(o => {
      const cur = o.market === "US" ? "USD" : "KRW";
      const sell = o.side === "sell";
      return `<li class="tk">
        <span class="mark mark-${sell ? "down" : "up"}">${sell ? "매도" : "매수"}</span>
        <span class="tk-leg">${esc(m.names[o.code] || o.name || o.code)}<small>${esc(o.account || "")}${o.expires ? `, ${dday(o.expires, today)} 만료` : ""}</small></span>
        <span class="tk-price"><b class="fig">${money(o.limit, cur)}</b><small>지정가</small></span>
        <span class="tk-amt"><b class="fig">${nf(0).format(o.qty)}주</b></span>
      </li>`;
    }).join("")}</ul>
  </section>`;
}

// 현재가에서 가장 가까운 관심가. 막대는 20% 밖이면 비고 닿을수록 찬다. pre: 판단 일지 밖(시세판)에서 그릴 때 주소 앞에 붙인다.
export function nearPanel(items, pre = "") {
  // 종목마다 가장 가까운 선 하나만
  const seen = new Set();
  const rows = nearest(items, state.model.quotes, 99).filter(r => !seen.has(r.item) && seen.add(r.item)).slice(0, 5);
  if (!rows.length) return "";
  return `<section class="panel">
    ${head("가까운 관심가", moreLink(pre + "#/market/levels", "전체"))}
    <ul class="near">${rows.map(({ item, level, quote, dist, reached }) => `<li>
      <a href="${pre}#/market/levels">
        <span class="near-main"><b>${esc(item.name)}</b><small><span>${esc(levelLabel(level.msg))}</span><span>${esc(accountShort(item.account))}</span></small></span>
        <span class="near-side"><b class="fig">${money(level.price, item.currency)}</b><small class="${reached ? "tone-warn" : ""}">${reached ? "닿음, 확인 필요" : `지금 ${money(quote.price, item.currency)}에서 ${distText(dist)}`}</small></span>
        <span class="meter ${level.op === "<=" ? "meter-down" : "meter-up"}" aria-hidden="true"><i style="width:${reached ? 100 : Math.max(4, 100 - Math.abs(dist) * 5).toFixed(0)}%"></i></span>
      </a>
    </li>`).join("")}</ul>
  </section>`;
}

function datesPanel(items) {
  const rows = upcoming(items, 3);
  if (!rows.length) return "";
  const today = todayKST();
  return `<section class="panel">
    ${head("다가오는 날짜")}
    <ul class="dates">${rows.map(d => `<li class="${d.date <= today ? "due" : ""}">
      <span class="dday fig">${dday(d.date, today)}</span>
      <span class="dates-main"><b>${esc(d.item.name)}</b><small>${esc(d.date.slice(5).replace("-", "/"))} ${esc(levelLabel(d.msg))}</small><p>${esc(levelNote(d.msg))}</p></span>
    </li>`).join("")}</ul>
  </section>`;
}

export function strategyPanel() {
  const s = state.strategy;
  if (!s) return "";
  if (s.unavailable) return `<section class="panel strategy">${head("참고용 QLD·SGOV 전략")}<p class="fc-notice">전략 상태를 확인할 수 없습니다. 기존 신호를 최신으로 간주하지 마세요.</p></section>`;
  const out = s.regime === "out";
  const leaving = s.regime === "in" && s.next === "out";
  const returning = out && s.next === "in";
  const title = leaving ? "다음 거래일 이탈 예정" : returning ? "다음 거래일 복귀 예정" : out ? "이탈 중 (SGOV 대기)" : "QLD 보유 유지";
  const axes = ["변동성", "급락", "주봉 추세", "급팽창"];
  return `<section class="panel strategy ${out || leaving ? "is-out" : ""}">
    ${head("참고용 QLD·SGOV 전략", `<a class="more" href="${QLD_PAGE}" target="_blank" rel="noopener noreferrer">백테스터${icon("next")}</a>`)}
    <p class="st-state">${s.stale ? "마지막 확인 상태 · " : "가상 전략 · "}${title}</p><p class="hint">실계좌 보유 및 매매 지시와 별도${s.stale ? " · 최신 종가 미확인" : ""}</p>
    <ul class="axes" aria-label="기술 축 ${s.votes ?? 0}/4 켜짐">${axes.map((a, i) => `<li class="${s.axes?.[i] ? "on" : ""}"><i></i>${a}<span class="sr">${s.axes?.[i] ? " 켜짐" : " 꺼짐"}</span></li>`).join("")}</ul>
    ${forecastBlock(s.forecast, s.date, s)}
    <p class="hint">${esc(s.date || "")} 미국 종가 기준. 기술 축 ${s.votes ?? 0}/4 켜짐, 매크로 경보 ${s.macro != null ? Math.round(s.macro * 100) : "–"}%.</p>
  </section>`;
}

// 백테스터 앞날 예측(status.json forecast, v2): 전일 종가 기준, 항목·상태마다 과거 성적으로 고른 모델의 확률 예측.
// 날짜는 확률 50%를 넘는 신호일(그날 미국 종가), 범위는 25~75%. 전체 표·검증·기록은 백테스터 페이지.
export function forecastBlock(f, date, status = {}) {
  if (f?.v !== 2 || !Array.isArray(f.items) || !f.items.length) return "";
  if (status.stale === true) return `<div class="st-fc"><p class="fc-notice">전략 데이터가 최신 종가 기준이 아니므로 예측을 표시하지 않습니다.</p></div>`;
  if (f.date && date && f.date !== date) return `<div class="st-fc"><p class="hint">예측 기준일 ${esc(f.date)} · 최신 전략 상태와 달라 표시하지 않습니다.</p></div>`;
  const by = Object.fromEntries(f.items.filter(x => x && typeof x.k === "string").map(x => [x.k, x]));
  const at = (x, h) => {
    const i = Array.isArray(f.ck) ? f.ck.indexOf(h) : -1;
    const v = i >= 0 ? x?.cdf?.[i] : null;
    return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
  };
  const pc = v => v == null ? "–" : v === 1 ? "100%*" : v >= .995 ? ">99%" : `${Math.round(v * 100)}%`;
  const dt = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) ? `${s.slice(0,4) !== String(f.date).slice(0,4) ? s.slice(0,4)+"/" : ""}${Number(s.slice(5,7))}/${Number(s.slice(8,10))}` : "–";
  const H = Number.isInteger(f.H) && f.H > 0 ? f.H : 60;
  const interval = x => x.q1 ? `${dt(x.q1)}~${x.q3 ? dt(x.q3) : `${H}거래일 초과`}` : `${H}거래일 내 25% 미도달`;
  const rg = by.regime;
  const pending = status.next && status.regime && status.next !== status.regime;
  const mismatch = rg && (status.regime === "in" || status.regime === "out") && Boolean(rg.now) !== (status.regime === "in");
  const suppress = pending || mismatch;
  const isM3 = f.model === "fsim-3.0-m3";
  const verifyOf = x => {
    const v = x?.verify;
    if (!v || (v.model && v.model !== f.model) || (isM3 && v.model !== f.model)) return null;
    return v;
  };
  const verifyText = x => {
    const v = verifyOf(x);
    if (!v || v.metric !== "rps" || !Number.isInteger(v.n) || v.n <= 0) return "검증 자료 없음";
    const intervals = [v.ciB1?.episode, v.ciB1?.block];
    if (!intervals.every(a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) && a[0] <= a[1])) return "검증 자료 부족";
    if (isM3) return "확인 구간 별도 검증";
    if (v.beatsB1 === true && intervals.every(a => a[0] > 0)) return "예측 우위 확인";
    if (intervals.every(a => a[1] < 0)) return "기준보다 열위";
    return "예측 우위 미확인";
  };
  const rawBott = !suppress && rg && !rg.now && f.bottleneck?.method === "single-gate-waiver-v1" ? f.bottleneck : null;
  const basis = rawBott?.basis;
  const keysOfGate = ["votes", "ma20", "calm", "infl"];
  const tol = 1e-8;
  const near = (a,b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= tol;
  const weightsOf = xs => {
    const out = new Map();
    if (!Array.isArray(xs) || !xs.length || xs.some(x => typeof x?.cand !== "string" || !Number.isFinite(x.w) || x.w < 0 || x.w > 1) || !near(xs.reduce((s,x)=>s+x.w,0),1)) return null;
    for (const x of xs) if (x.w > tol) out.set(x.cand,(out.get(x.cand)||0)+x.w);
    return out;
  };
  const validBasis = () => {
    if (!basis) return !isM3;  // older fsim-2.1 payload
    if (basis.model !== f.model || !["single","M3-mix"].includes(basis.method)) return false;
    const bw = weightsOf(basis.components), iw = weightsOf(isM3 ? rg?.mix?.components : [{cand:rg?.cand,w:1}]);
    if (!bw || !iw || bw.size !== iw.size || [...bw].some(([k,w])=>!near(w,iw.get(k)))) return false;
    if ((basis.method === "single") !== (bw.size === 1)) return false;
    return true;
  };
  const bott = rawBott && validBasis() ? rawBott : null;
  const gateNames = { votes: "위험 축 1개 이하", ma20: "20일선 상회", calm: "단기 변동성 진정", infl: "인플레 과열 없음" };
  const blocker = (row, expected) => {
    if (!row || !Number.isInteger(row.n) || row.n <= 0 || !Number.isFinite(row.count) || row.count < -tol || row.count > row.n + tol || !Array.isArray(row.leaders)) return null;
    const base = Math.max(0, Math.min(1,row.count / row.n));
    if (expected != null && Math.abs(base - expected) > (basis ? tol : .00500001)) return null;
    if (keysOfGate.some(k => !Number.isFinite(row.gain?.[k]) || row.gain[k] < -tol || row.gain[k] / row.n > 1-base+tol)) return null;
    if (basis) {
      const br = row === bott?.before ? basis.before : basis.horizons?.find(x=>x.h===row.h);
      if (!br || br.h !== row.h || !near(br.p0,base) || keysOfGate.some(k=>!near(br.gain?.[k],row.gain[k]/row.n))) return null;
      const crs = basis.components.map(c=>({w:c.w,r:row === bott?.before ? c.before : c.horizons?.find(x=>x.h===row.h)}));
      if (crs.some(({r})=>!r || r.h!==row.h || !Number.isFinite(r.p0) || r.p0<0 || r.p0>1 || keysOfGate.some(k=>!Number.isFinite(r.gain?.[k]) || r.gain[k]<0 || r.p0+r.gain[k]>1+tol))) return null;
      if (!near(crs.reduce((s,c)=>s+c.w*c.r.p0,0),base) || keysOfGate.some(k=>!near(crs.reduce((s,c)=>s+c.w*c.r.gain[k],0),row.gain[k]/row.n))) return null;
      if (row !== bott?.before && isM3 && crs.some(({r},i)=>!near(r.p0,rg.mix.components.find(x=>x.cand===basis.components[i].cand)?.cdf?.[f.ck.indexOf(row.h)]))) return null;
    }
    const max = Math.max(...keysOfGate.map(k=>row.gain[k]));
    const keys = max > tol ? keysOfGate.filter(k=>Math.abs(row.gain[k]-max)<=tol) : [];
    if (new Set(row.leaders).size!==keys.length || keys.some(k=>!row.leaders.includes(k)) || row.leaders.some(k=>!keys.includes(k))) return null;
    if (!keys.length) return { label: "단일 조건 완화 효과 없음", base, after: null };
    return { label: keys.map(k => gateNames[k]).join(" / "), keys, base, after: Math.min(1,base+max/row.n) };
  };
  const before = bott?.before;
  const beforeInfo = blocker(before);
  const pDetail = v => v === 1 ? "100%*" : v > .99 ? (v * 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "") + "%" : (v * 100).toFixed(1).replace(/\.0$/, "") + "%";
  const scenario = info => info.after == null ? "" : `<span class="fc-gate-scenario"><span>${esc(info.label)} 조건 단독 제외 시</span><strong class="fig">${pDetail(info.base)} → ${pDetail(info.after)}</strong></span>`;
  const bottMain = beforeInfo && before?.date ? `<div class="fc-bottleneck"><span>주요 복귀 병목 · 모형 진단 · ${dt(before.date)}까지</span><b>${esc(beforeInfo.label)}${beforeInfo.keys?.length ? " 조건" : ""}</b>${scenario(beforeInfo)}<p class="fc-note">모든 조건 적용 → 해당 조건만 각각 제외한 가상 실험${beforeInfo.after == null ? "" : " · +"+((beforeInfo.after-beforeInfo.base)*100).toFixed(1)+"%p"}</p></div>` : "";
  const tile = (h) => {
    const v = at(rg, h);
    const info = v == null ? null : blocker(bott?.horizons?.find(x => x.h === h), v);
    return `<div class="fc-tile"><span>${h}거래일</span><b class="fig">${pc(v)}</b><span class="fc-meter" aria-hidden="true"><i style="width:${v == null ? 0 : v * 100}%"></i></span>${info ? `<div class="fc-gate"><span>${esc(info.label)}</span>${scenario(info)}</div>` : ""}</div>`;
  };
  const validDate = s => dt(s) !== "–";
  const days = x => Number.isInteger(x?.p) && x.p >= 0 && x.p <= H ? (x.p===0?"오늘":x.p+"거래일") : "";
  const forecastDate = x => validDate(x?.date) ? dt(x.date) : x?.p === H+1 ? H+"거래일 내 50% 미도달" : "자료 없음";
  const trade = rg?.confirmed?.tradeDate || rg?.tradeDate;
  const tradeLine = validDate(trade) ? `<div class="fc-trade"><span>${rg?.confirmed ? "확정" : "예상"} 매매 실행일</span><b class="fig">${dt(trade)} 미국 종가</b></div>` : "";
  const primary = !rg ? "" : suppress ? `<p class="fc-notice">${pending ? "다음 거래일 전환 신호 확정 · 국면 예측은 표시하지 않습니다." : "국면 기준 불일치 · 전환 예측은 표시하지 않습니다."}</p>${pending && rg.confirmed ? tradeLine : ""}` : `<div class="fc-primary"><div class="fc-heading"><h3>${rg.now ? "기술적 이탈" : "전체 복귀"} 전망</h3><span>${esc(verifyText(rg))}${rg.fallback===true?(isM3?" · 기본 모델 혼합":" · 기본 모델"):""}</span></div><div class="fc-date-hero"><div class="fc-date-main"><span>예상 신호일 · 중앙값</span><b class="fig ${rg.date ? "" : "fc-date-none"}">${rg.date ? dt(rg.date) : H+"거래일 내 50% 미도달"}</b><small class="hint">${days(rg)}</small></div><div class="fc-date-range"><span>예상 범위 · 중앙 50%</span><b class="fig">${interval(rg)}</b></div></div>${tradeLine}<p class="fc-note">실제 신호 확정 후 다음 거래일 종가에 전환합니다.${rg.now?" 매크로 신규 돌파는 이 예측에 미반영.":""}</p></div>`;
  const gateData=f.reentryGates, gw=weightsOf(gateData?.components), rw=weightsOf(isM3?rg?.mix?.components:[{cand:rg?.cand,w:1}]);
  const gateOK=!suppress&&rg&&!rg.now&&gateData?.method==="first-gate-fulfillment-v1"&&gateData.model===f.model&&gateData.date===f.date&&gateData.nmc===f.nmc&&gw&&rw&&gw.size===rw.size&&[...gw].every(([k,w])=>near(w,rw.get(k)))&&keysOfGate.every(k=>{
    const x=gateData.items?.[k];return x&&typeof x.current==="boolean"&&Number.isInteger(x.p)&&x.p>=1&&x.p<=H+1&&(x.p<=H?validDate(x.date):x.date==null)&&Array.isArray(x.cdf)&&x.cdf.length===f.ck.length&&x.cdf.every((p,i)=>Number.isFinite(p)&&p>=0&&p<=1&&(!i||p>=x.cdf[i-1])&&p+tol>=rg.cdf[i]);
  });
  const gateRows = !rg||rg.now||suppress?"":`<div class="fc-heading"><h3>복귀 조건별 최초 충족 전망</h3><span>거래일 기준</span></div>${gateOK?`<ul class="fc-gate-list">${keysOfGate.map(k=>{const x=gateData.items[k],leader=beforeInfo?.keys?.includes(k);return `<li><div><b>${gateNames[k]}</b><small>${x.current?"현재 충족":"현재 미충족"}${leader?" · 주요 병목":""}</small></div><div><b class="fig">${x.current?"충족 중":forecastDate(x)}</b><small>${x.current?"":days(x)}</small></div></li>`;}).join("")}</ul><p class="fc-note">각 조건은 다시 악화될 수 있습니다. 조건별 과거 탐색 검증 완료 · 실제 예측 성능 미확인.</p>`:'<p class="fc-note">조건별 최초 충족일 자료 없음</p>'}`;
  const axisOrder = ["vol","crash","trend","expand","infl"];
  const axes = axisOrder.map(k => by[k]).filter(Boolean);
  const axisRow = x => `<li><div class="fc-axis-name"><span>${esc(x.k === "trend" ? "③ 주봉 추세" : x.label || x.k)}</span><small>${esc(verifyText(x))}${x.fallback === true ? (isM3 ? " · 기본 모델 혼합" : " · 기본 모델") : ""}</small></div><span class="fc-axis-date fig ${x.date ? "has-date" : ""}">${x.date ? dt(x.date) : "50% 미도달"}</span><span class="fc-axis-prob"><small>${x.now ? "꺼짐" : "켜짐"}</small><b class="fig">${pc(at(x,20))}</b></span></li>`;
  const technical = axes.filter(x=>x.k!=="infl"), active=technical.filter(x=>x.now).sort((a,b)=>(a.date||"9999-12-31").localeCompare(b.date||"9999-12-31")), inactive=technical.filter(x=>!x.now);
  const riskRow=x=>`<li><div class="fc-axis-name"><span>${esc(x.k==="trend"?"③ 주봉 추세":x.label||x.k)}</span><small>${x.now?"발생 중":"정상"}</small></div><div class="fc-risk-value"><span class="fc-axis-date fig ${x.now&&x.date?"has-date":""}">${x.now?forecastDate(x):"해소 불필요"}</span>${x.now&&days(x)?`<small>${days(x)}</small>`:""}</div></li>`;
  const infl=by.infl, inflation=infl?`<div class="fc-heading"><h3>인플레 과열 전망</h3><span>${infl.now?"과열 중":"현재 정상"}</span></div><div class="fc-trade"><span>${infl.now?"해소":"발생"} 예상일</span><div class="fc-risk-value"><b class="fig">${forecastDate(infl)}</b>${days(infl)?`<small>${days(infl)}</small>`:""}</div></div>`:"";
  const tr = by.trend, thr = tr && f.trend && typeof f.trend.close === "number" && Number.isFinite(f.trend.close) && dt(f.trend.date) !== "–" ? `<div class="fc-threshold"><span>${dt(f.trend.date)} 나스닥100 종가 기준</span><div><b class="fig">${nf(0).format(f.trend.close)}</b> ${tr.now ? "이상이면 주봉 추세 해소" : "미만이면 주봉 추세 켜짐"}</div></div>` : "";
  const ev = (Array.isArray(f.events) ? f.events : []).filter(e => e && dt(e.date) !== "–").slice(0, 6).map(e => `<li><span class="fig">${dt(e.date)}</span><span>${esc(e.name || "")}</span></li>`).join("");
  const verifyDetail = x => {
    const v = verifyOf(x);
    if (!v || v.metric !== "rps" || !Number.isInteger(v.n) || v.n <= 0) return "";
    const pp = a => Number.isFinite(a) ? (a > 0 ? "+" : "") + (a * 100).toFixed(1) + "%" : "–";
    const ci = a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) ? `[${pp(a[0])}, ${pp(a[1])}]` : "–";
    return `<div class="fc-verify"><div class="fc-heading"><h4>강화 기준 대비 검증 (RPS)</h4>${isM3 ? '<span>개발 구간 · 2010~</span>' : ""}</div><div class="fc-meta"><span>개선율</span><b class="fig">${pp(v.vsB1)}</b></div><div class="fc-meta"><span>95% 구간 · 사건</span><span class="fig">${ci(v.ciB1?.episode)}</span></div><div class="fc-meta"><span>95% 구간 · 블록</span><span class="fig">${ci(v.ciB1?.block)}</span></div><div class="fc-meta"><span>평가 시점 / 사건</span><span class="fig">${v.n} / ${Number.isInteger(v.episodes) ? v.episodes : "–"}</span></div><p class="fc-note">${esc(verifyText(x))} · 과거 유사 국면 기준과 비교</p>${isM3 ? `<p class="fc-note">개발 구간 성적은 모델 선택에 사용되어 낙관적일 수 있습니다.</p>${v.base && Number.isFinite(v.base.vsB1) ? `<div class="fc-meta"><span>기존 방식 · 동일 표본</span><span class="fig">${pp(v.base.vsB1)}</span></div>` : ""}${v.confirm && Number.isFinite(v.confirm.vsB1) && Number.isFinite(v.confirm.baseVsB1) ? `<div class="fc-heading"><h4>확인 구간 · 1995~2009</h4></div><div class="fc-meta"><span>M3 / 기존 방식</span><span class="fig">${pp(v.confirm.vsB1)} / ${pp(v.confirm.baseVsB1)}</span></div><div class="fc-meta"><span>확인 사건</span><span class="fig">${Number.isInteger(v.confirm.episodes)?v.confirm.episodes:"–"}</span></div><p class="fc-note">모델 선택 방식의 과거 확인 성적이며 미래 검증은 아닙니다.</p>` : '<p class="fc-note">확인 구간 검증 자료 없음</p>'}` : ""}</div>`;
  };
  const validity = bott?.validity;
  const validityDetail = validity?.label === "diagnostic" || validity?.label === "predictive" ? `<div class="fc-verify"><div class="fc-heading"><h4>병목 과거 검증</h4><span>${validity.label === "diagnostic" ? "모형 진단" : "예측 검증"}</span></div>${Number.isFinite(validity.top1?.hit) && Number.isFinite(validity.top1?.base) ? `<div class="fc-meta"><span>반사실 1순위 / 기준</span><span class="fig">${pc(validity.top1.hit)} / ${pc(validity.top1.base)}</span></div>` : ""}${Number.isFinite(validity.lastGate?.hit) && Number.isFinite(validity.lastGate?.base) ? `<div class="fc-meta"><span>마지막 해소 / 기준</span><span class="fig">${pc(validity.lastGate.hit)} / ${pc(validity.lastGate.base)}</span></div>` : ""}${Number.isInteger(validity.episodes) ? `<div class="fc-meta"><span>이탈 사건</span><span class="fig">${validity.episodes}개</span></div>` : ""}<p class="fc-note">${validity.evaluatedModel ? `검증 모델: ${esc(validity.evaluatedModel)}${Number.isInteger(validity.nmc) ? " · 시점당 "+validity.nmc+"경로" : ""}` : "기존 모델 과거 검증"}${isM3 && validity.evaluatedModel !== f.model ? " · M3 혼합 병목 별도 미검증" : ""}. 실제 마지막 해소 조건을 확정하는 정보가 아닙니다.</p></div>` : bott ? '<p class="fc-note">병목 과거 검증 상세는 데이터 제공 후 표시됩니다.</p>' : "";
  const details = `<details class="fc-details"><summary>예측 상세 정보</summary><div class="fc-detail-body">${rg&&!suppress?`${bottMain}<div class="fc-heading"><h4>거래일별 전망</h4><span>최초 전환 확률</span></div><div class="fc-tiles">${[5,10,20].map(tile).join("")}</div>${bott?`<p class="fc-note">모형 진단이며 실제 해소 시 확률을 보장하지 않습니다. 매매 규칙은 그대로입니다.</p>`:""}`:""}${rg && !suppress ? `<div class="fc-meta"><span>40 / 60거래일</span><b class="fig">${pc(at(rg,40))} / ${pc(at(rg,60))}</b></div>${rg.candLabel ? `<div class="fc-meta"><span>${isM3 ? "혼합 모델" : "선택 모델"}</span><span>${esc(rg.candLabel)}</span></div>` : ""}${typeof rg.mae === "number" ? `<div class="fc-meta"><span>평균 날짜 오차</span><span class="fig">${rg.mae.toFixed(1)}거래일</span></div>` : ""}${Number.isInteger(rg.skillN) ? `<div class="fc-meta"><span>검증 격자 수 (독립 아님)</span><span class="fig">${rg.skillN}</span></div>` : ""}` : ""}${typeof f.vxn === "number" ? `<div class="fc-meta"><span>VXN</span><span class="fig">${f.vxn.toFixed(1)}</span></div>` : ""}${typeof status.rv20 === "number" && Number.isFinite(status.rv20) ? `<div class="fc-meta"><span>20일 실현 변동성</span><span class="fig">${(status.rv20 * 100).toFixed(1)}%</span></div>` : ""}${Number.isInteger(f.nmc) ? `<div class="fc-meta"><span>시뮬레이션</span><span class="fig">${f.nmc}경로</span></div>` : ""}${rg && !suppress ? verifyDetail(rg) : ""}${validityDetail}${axes.length ? `<div class="fc-heading"><h4>위험 신호별 확률·검증</h4><span>20거래일</span></div><ul class="fc-list">${axes.map(axisRow).join("")}</ul>` : ""}${ev ? `<div class="fc-heading"><h4>주요 일정</h4></div><ul class="fc-events">${ev}</ul>` : ""}<p class="fc-note">확률은 최초 신호 전환 기준이며 해당 시점의 보유 상태를 뜻하지 않습니다. * 100%는 시뮬레이션 표본 기준입니다.</p></div></details>`;
  return `<div class="st-fc">${primary}${gateRows}${thr}${technical.length?`<div class="fc-heading"><h3>위험 축별 해소 전망</h3><span>${active.length}/4 발생</span></div><ul class="fc-list fc-risk-list">${[...active,...inactive].map(riskRow).join("")}</ul>`:""}${inflation}${details}<p class="fc-note">미국 종가 기준 · 참고용 예측</p></div>`;
}

function scorePanel() {
  const ss = scoreSummary();
  if (!ss.n) return "";
  return `<section class="panel">
    ${head("추천 성적", moreLink("#/log/score", "자세히"))}
    <dl class="tiles">
      <div><dd class="fig">${ss.hitN}<small>/${ss.hitD}</small></dd><dt>방향 적중</dt></div>
      <div><dd class="fig tone-${tone(ss.dirEx)}">${pp(ss.dirEx)}</dd><dt>평균 초과수익</dt></div>
      <div><dd class="fig tone-${tone(ss.splitEffect)}">${pp(ss.splitEffect)}</dd><dt>분할·지정가 효과</dt></div>
    </dl>
  </section>`;
}

export function logTop() {
  return `<div class="log-top">
    ${hero(shownRuns()[0])}
    ${ordersPanel()}
    ${datesPanel(levelItems())}
    ${scorePanel()}
  </div>`;
}
