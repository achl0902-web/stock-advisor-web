// 오늘: QLD 전략 판단 회로. 전략 상태(status.json)의 현재 값과 규칙 기준선을 나란히 놓고,
// 판단이 바뀌려면 각 조건이 얼마나 움직여야 하는지(거리)를 보여 준다. 매매 규칙은 바꾸지 않는 참고 표시다.
import { esc } from "./md.js";

// back-testing qld/src/engine.js 기본값(최종 전략 v2)과 같아야 한다. 규칙이 바뀌면 여기도 함께 바꾼다.
export const RULE = { dnHi: 0.30, upHi: 0.35, crash: -0.08, rsiW: 45, expand: 1.6, exitVotes: 2, strongVotes: 3, reMaxVotes: 1, macroTh: 0.5 };

// 기준선까지 남은 거리(기준값 대비 비율)로 정하는 칩. 임박 3% 이내, 근접 10% 이내.
export function chip(gap) {
  if (!Number.isFinite(gap)) return null;
  return gap <= 0.03 ? "임박" : gap <= 0.10 ? "근접" : "여유";
}
const gapOf = (v, th) => Math.abs(v - th) / Math.abs(th);
const num = v => typeof v === "number" && Number.isFinite(v);
const p1 = v => `${v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1)}%`;
const pp = v => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%p`;

// 기술 4축: 켜짐 여부와, 켜짐↔꺼짐이 바뀌는 데 필요한 움직임
function axes(s) {
  if (![s.down20, s.up20, s.r10, s.rsiw, s.expand].every(num)) return null;
  const volOn = s.down20 > RULE.dnHi || s.up20 > RULE.upHi;
  const dn = gapOf(s.down20, RULE.dnHi), up = gapOf(s.up20, RULE.upHi);
  // 변동성 축은 둘 중 하나만 넘어도 켜진다: 끄려면 넘은 쪽을 모두 내려야 하고, 켜지려면 가까운 쪽 하나면 된다.
  const volGap = volOn ? Math.max(s.down20 > RULE.dnHi ? dn : 0, s.up20 > RULE.upHi ? up : 0) : Math.min(dn, up);
  return [
    { k: "vol", name: "① 변동성", on: volOn, gap: volGap,
      now: `하방 ${p1(s.down20)} · 상방 ${p1(s.up20)}`, rule: `하방 ${p1(RULE.dnHi)} 또는 상방 ${p1(RULE.upHi)} 초과면 켜짐`,
      // 켜져 있으면 더 많이 내려야 하는 쪽, 꺼져 있으면 기준에 더 가까운 쪽 하나만 보여 준다
      move: volOn ? (dn >= up && s.down20 > RULE.dnHi || s.up20 <= RULE.upHi ? `하방 ${pp(RULE.dnHi - s.down20)}` : `상방 ${pp(RULE.upHi - s.up20)}`) : `${dn <= up ? "하방" : "상방"} ${pp(dn <= up ? RULE.dnHi - s.down20 : RULE.upHi - s.up20)}` },
    { k: "crash", name: "② 급락", on: s.r10 < RULE.crash, gap: gapOf(s.r10, RULE.crash),
      now: `10거래일 ${s.r10 >= 0 ? "+" : "−"}${Math.abs(s.r10 * 100).toFixed(1)}%`, rule: `10거래일 ${p1(RULE.crash)} 미만이면 켜짐`, move: pp(RULE.crash - s.r10) },
    { k: "trend", name: "③ 추세", on: s.rsiw < RULE.rsiW, gap: gapOf(s.rsiw, RULE.rsiW),
      now: `주봉 RSI ${s.rsiw.toFixed(1)}`, rule: `주봉 RSI ${RULE.rsiW} 미만이면 켜짐`, move: `RSI ${RULE.rsiW - s.rsiw >= 0 ? "+" : "−"}${Math.abs(RULE.rsiW - s.rsiw).toFixed(1)}` },
    { k: "expand", name: "④ 급팽창", on: s.expand > RULE.expand, gap: gapOf(s.expand, RULE.expand),
      now: `10일/60일 변동성 ${s.expand.toFixed(2)}배`, rule: `${RULE.expand}배 초과면 켜짐`, move: `${RULE.expand - s.expand >= 0 ? "+" : "−"}${Math.abs(RULE.expand - s.expand).toFixed(2)}배` },
  ].map(a => ({ ...a, chip: chip(a.gap) }));
}

// 이탈 중이면 복귀 조건(모두 충족해야 복귀), 보유 중이면 이탈 조건(하나만 충족해도 이탈).
export function circuitModel(s) {
  if (!s || s.unavailable || !["in", "out", "staged"].includes(s.regime)) return null;
  const ax = axes(s);
  if (!ax) return null;
  const on = ax.filter(a => a.on), off = ax.filter(a => !a.on);
  const nearest = list => [...list].sort((a, b) => a.gap - b.gap)[0] || null;
  if (s.regime === "out") {
    const gates = [];
    const needOff = on.length - RULE.reMaxVotes;
    const lead = needOff > 0 ? nearest(on) : null;
    gates.push({ k: "votes", name: "켜진 축 1개 이하", met: needOff <= 0,
      now: `지금 ${on.length}개 켜짐`, need: needOff > 0 ? `${needOff}개 더 꺼져야 · 가장 가까운 ${lead.name.slice(2)} ${lead.move}` : "충족", chip: needOff === 1 ? lead.chip : needOff > 1 ? "여유" : null });
    if (num(s.ndx) && num(s.ma20)) {
      const met = s.ndx > s.ma20, g = (s.ma20 - s.ndx) / s.ndx;
      gates.push({ k: "ma20", name: "나스닥100 20일선 위", met, now: `20일선 대비 ${s.ndx >= s.ma20 ? "+" : "−"}${Math.abs((s.ndx / s.ma20 - 1) * 100).toFixed(1)}%`,
        need: met ? "충족" : `+${(g * 100).toFixed(1)}% 올라야 함`, chip: met ? null : chip(g) });
    }
    const calmMet = s.expand < 1;
    gates.push({ k: "calm", name: "10일 변동성 < 60일 변동성", met: calmMet, now: `${s.expand.toFixed(2)}배`,
      need: calmMet ? "충족" : `1배 미만으로 −${(s.expand - 1).toFixed(2)}배`, chip: calmMet ? null : chip(gapOf(s.expand, 1)) });
    if (typeof s.inflBlock === "boolean")
      gates.push({ k: "infl", name: "인플레 과열 차단 꺼짐", met: !s.inflBlock, now: s.inflBlock ? "차단 중" : "꺼짐", need: s.inflBlock ? "과열 해소 필요" : "충족", chip: null });
    const open = gates.filter(g => !g.met);
    return { mode: "reentry", title: "복귀 조건", rule: "모두 충족하면 다음 거래일 복귀", axes: ax, gates, open: open.length,
      result: s.next === "in" ? "다음 거래일 복귀" : "이탈 · SGOV 대기" };
  }
  // 보유 중: 이탈 조건(복귀 직후 40거래일은 3개 기준이지만 날짜 계산은 하지 않고 기본 기준만 거리로 보여 준다)
  const needOn = RULE.exitVotes - on.length;
  const lead = needOn > 0 ? nearest(off) : null;
  const gates = [{ k: "votes", name: "켜진 축 2개 이상", met: needOn <= 0, now: `지금 ${on.length}개 켜짐`,
    need: needOn > 0 ? `${needOn}개 더 켜지면 · 가장 가까운 ${lead.name.slice(2)} ${lead.move}` : "충족", chip: needOn === 1 ? lead.chip : needOn > 1 ? "여유" : null }];
  if (num(s.macro)) gates.push({ k: "macro", name: "매크로 경보 50% 새로 초과", met: s.macro > RULE.macroTh, now: `지금 ${p1(s.macro)}`,
    need: s.macro > RULE.macroTh ? "넘어 있음" : `${pp(RULE.macroTh - s.macro)} 남음`, chip: s.macro > RULE.macroTh ? null : chip(gapOf(s.macro, RULE.macroTh)) });
  return { mode: "exit", title: "이탈 조건", rule: "하나라도 충족하면 다음 거래일 이탈 (복귀 후 40거래일 안에는 축 3개)", axes: ax, gates,
    open: gates.filter(g => g.met).length, result: s.next === "out" ? "다음 거래일 이탈" : "QLD 보유" };
}

const chipHtml = c => c ? `<span class="qc-chip qc-${c === "임박" ? "now" : c === "근접" ? "near" : "far"}">${c}</span>` : "";

export function circuitHtml(m) {
  if (!m) return "";
  return `<div class="qld-circuit">
    <h3 class="qc-title">판단 회로 <span class="hint">기술 4축 · 전일 종가</span></h3>
    <ol class="qc-axes" aria-label="기술 4축 상태">${m.axes.map(a => `<li class="${a.on ? "is-on" : ""}">${esc(a.name.slice(2))}<span class="sr">${a.on ? " 켜짐(위험)" : " 꺼짐"}</span></li>`).join("")}<li class="qc-result" aria-label="결과">${esc(m.result)}</li></ol>
    <h3 class="qc-title">${esc(m.title)}까지 <span class="hint">${esc(m.rule)}</span></h3>
    <ul class="qc-list">${m.gates.map(g => `<li class="${g.met ? "is-met" : ""}"><span><b>${esc(g.name)}</b><small>${esc(g.now)}</small></span><span class="qc-need"><span>${esc(g.need)}</span>${chipHtml(g.chip)}</span></li>`).join("")}</ul>
    <details class="qc-more"><summary>축별 기준과 거리</summary><ul class="qc-list">${m.axes.map(a => `<li><span><b>${esc(a.name)} · ${a.on ? "켜짐" : "꺼짐"}</b><small>${esc(a.now)} · ${esc(a.rule)}</small></span><span class="qc-need"><span class="fig">${esc(a.move)}</span>${chipHtml(a.chip)}</span></li>`).join("")}</ul>
    <p class="hint">칩은 기준선까지 남은 거리(기준값 대비): 임박 3% 이내 · 근접 10% 이내 · 여유 그 밖. 기준은 백테스터 최종 전략 v2 규칙입니다.</p></details>
  </div>`;
}
