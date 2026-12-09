// 시장: 고점 대비 하락 비교. 지금 나스닥100의 고점 대비 하락을 과거 큰 하락과 같은 거래일 수로 겹쳐 본다.
// 숫자는 모두 일봉 종가(board-data bars--_NDX.json)에서 계산하고, 과거 사건은 고점 날짜만 정해 둔다.

// 과거 큰 하락의 시작 고점(나스닥100 종가 기준, 앞뒤 1년 안 최고 종가인 날)
export const EPISODES = [
  { peak: "2000-03-27", label: "2000 닷컴" },
  { peak: "2007-10-31", label: "2008 금융위기" },
  { peak: "2020-02-19", label: "2020 코로나" },
  { peak: "2021-11-19", label: "2022 금리" },
  { peak: "2025-02-19", label: "2025 관세" },
];
export const SPAN = 200; // 고점 뒤 거래일 수
export const LOW_WINDOW = 60; // 'n일 안 최저'의 n

// 고점 i0부터 SPAN 거래일까지의 고점 대비 등락률 경로
function pathFrom(c, i0, span = SPAN) {
  const p = c[i0], out = [];
  for (let k = 0; k <= span && i0 + k < c.length; k++) out.push(c[i0 + k] / p - 1);
  return out;
}

// 지금 진행 중인 하락: 마지막 종가까지의 최고 종가(사상 최고)에서 시작한다.
export function currentEpisode(t, c) {
  let hi = -Infinity, hiAt = -1;
  for (let i = 0; i < c.length; i++) if (c[i] > hi) { hi = c[i]; hiAt = i; }
  const path = pathFrom(c, hiAt, c.length - 1 - hiAt);
  return { peak: t[hiAt], peakClose: hi, last: t[t.length - 1], lastClose: c[c.length - 1], days: c.length - 1 - hiAt,
    now: path[path.length - 1], low: Math.min(...path), path };
}

// bars: {t:[날짜], c:[종가]}. 고점 날짜가 자료에 없으면 그 사건은 뺀다.
export function drawdownModel(bars) {
  const t = bars?.t, c = bars?.c;
  if (!Array.isArray(t) || !Array.isArray(c) || t.length !== c.length || t.length < 300) return null;
  const at = new Map(t.map((d, i) => [d, i]));
  const cur = currentEpisode(t, c);
  const n = cur.days;
  const past = EPISODES.filter(e => at.has(e.peak)).map(e => {
    const path = pathFrom(c, at.get(e.peak));
    return { ...e, path, atN: path[n] ?? null, low: Math.min(...path.slice(0, LOW_WINDOW + 1)), end: path.length > SPAN ? path[SPAN] : null };
  });
  const lowCur = Math.min(...cur.path.slice(0, LOW_WINDOW + 1));
  // 같은 n일째 깊이가 가장 비슷한 과거 사건 둘
  const similar = past.filter(e => e.atN != null).sort((a, b) => Math.abs(a.atN - cur.now) - Math.abs(b.atN - cur.now)).slice(0, 2);
  const ends = past.map(e => e.end).filter(v => v != null);
  return { cur: { ...cur, lowWindow: lowCur }, past, similar, endRange: ends.length ? [Math.min(...ends), Math.max(...ends)] : null };
}
