// 시장 화면 첫머리(F안 P5): 시장 상태를 결론 한 문장으로 말하고, 참고용 QLD 전략(가상)을 시장 맥락에 둔다.
// 판단 일지 '오늘'에서 옮겨 왔다. 상태 데이터는 같은 백테스터 status.json(fetchStrategyStatus)이며 실계좌 지시와 별개다.
import { fetchStrategyStatus } from "./data.js";
import { state } from "./store.js";
import { strategyPanel } from "./view-home.js";
import { esc } from "./ui.js";

const host = document.getElementById("market-brief");
if (host && !window.saFamily) {
  host.innerHTML = `<p class="mb-sub">전략 상태를 불러오는 중…</p>`;
  fetchStrategyStatus().then(s => {
    state.strategy = s;
    if (!host.isConnected) return;
    if (!s || s.unavailable) { host.innerHTML = strategyPanel(); return; }
    const out = s.regime === "out", on = s.votes ?? 0;
    const sentence = s.regime === "in" && s.next === "out" ? "다음 거래일 QLD 이탈 신호가 나왔어요"
      : out && s.next === "in" ? "다음 거래일 QLD 복귀 신호가 나왔어요"
      : out ? "QLD는 SGOV에서 대기 중이에요" : "QLD 보유를 유지하고 있어요";
    const sub = out ? `켜진 위험 신호 ${on}/4 · 1개 이하로 줄면 복귀 조건을 봅니다` : `켜진 위험 신호 ${on}/4`;
    host.innerHTML = `<h1 class="mb-sentence">${esc(sentence)}<span class="tag-virtual">가상 전략</span></h1>
      <p class="mb-sub">${esc(sub)}${s.stale ? " · 최신 종가 미확인" : ""}</p>${strategyPanel()}`;
  });
} else if (host) host.remove();
