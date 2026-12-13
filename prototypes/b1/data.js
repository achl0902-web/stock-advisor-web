// Deterministic synthetic KRX sample. No deposits, withdrawals or position changes.
const sample = (() => {
  const dates = [];
  for (let i = 0; dates.length < 128; i++) {
    const d = new Date(Date.UTC(2026, 11, 2 - i));
    if (d.getUTCDay() % 6) dates.unshift(d.toISOString().slice(0, 10));
  }
  let seed = 723;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const accounts = ["주 계좌", "바이오", "퇴직연금 DC"];
  const keys = ["main", "bio", "pension"];
  const stocks = [
    ["005930", "삼성전자", 0, 450, 84500, 83100, 72000],
    ["000660", "SK하이닉스", 0, 120, 216000, 219000, 190000],
    ["068270", "셀트리온", 1, 150, 183500, 181000, 187000],
    ["069500", "KODEX 200", 2, 560, 38200, 38050, 35000],
  ].map(([code, name, a, qty, last, prev, base], k) => {
    const walk = [0];
    for (let i = 1; i < 126; i++)
      walk.push(walk[i - 1] + (random() - 0.49) * 0.034);
    const c = walk.map(
      (w, i) =>
        Math.round(
          (base +
            ((prev - base) * i) / 126 +
            base *
              (w -
                (walk[125] * i) / 125 +
                0.042 * Math.sin(i / 9 + k) -
                0.06 * Math.exp(-((i - 42) ** 2) / 80))) /
            50,
        ) * 50,
    );
    c.push(prev, last);
    return { code, name, a, qty, last, prev, c };
  });
  const cash = [6800000, 2150000, 900000];
  const records = Array.from({ length: 25 }, (_, i) => {
    const k = [0, 2, 1, 0, 3, 2, 1][i % 7],
      j = 127 - i * 3;
    return {
      k,
      j,
      date: dates[j],
      decision: ["관망", "매수", "매도", "매수", "관망"][i % 5],
      reason: [
        "관심가 돌파 후 종가 유지 여부 확인",
        "분할 진입 구간에서 첫 매수 검토",
        "목표 비중 초과로 일부 축소 검토",
        "조정 후 거래량 회복 확인",
        "기존 비중 유지, 다음 평가일 재검토",
      ][i % 5],
    };
  });
  return { dates, stocks, accounts, keys, records, cash };
})();
