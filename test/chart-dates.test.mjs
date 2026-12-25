// 거래소 자정 계산을 묶어 줄여도 하루하루 계산한 시각과 같아야 한다(서머타임이 바뀌는 날 포함).
import test from "node:test";
import assert from "node:assert/strict";
import { BoardDatafeed } from "../src/board-datafeed.js";

globalThis.window ??= {};
const localDay = (ms, zone) => new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "medium" }).format(ms);

for (const [zone, sym, country] of [["America/New_York", "QQQ", "US"], ["Asia/Seoul", "005930.KS", "KR"], ["Asia/Tokyo", "^N225", "JP"]])
  test(`${zone}: 모든 일봉이 그 거래소의 그날 자정이다`, async () => {
    const t = [];
    for (let ms = Date.UTC(1927, 0, 3); ms < Date.UTC(2030, 0, 1); ms += 86_400_000 * (t.length % 5 === 4 ? 3 : 1)) t.push(new Date(ms).toISOString().slice(0, 10));
    t.splice(500, 60); // 긴 공백
    const row = t.map(() => 1), feed = new BoardDatafeed(async () => ({ sym, d: { t, o: row, h: row, l: row, c: row } }));
    const bars = await feed.bars({ sym, doc: "x", col: "bars", country, kind: "watch" }, "1D", true);
    assert.equal(bars.length, t.length);
    // 1970년 이전 한국·일본은 시차가 분 단위로 달랐던 때가 있어 뉴욕만 처음부터 잰다
    const from = country === "US" ? 0 : t.findIndex(d => d >= "1970");
    for (let i = from; i < t.length; i++) assert.equal(localDay(bars[i].time, zone), `${t[i]} 00:00:00`);
  });

test("빈 일봉도 그대로 빈 목록이다", async () => {
  const feed = new BoardDatafeed(async () => ({ d: { t: [], o: [], h: [], l: [], c: [] } }));
  assert.deepEqual(await feed.bars({ sym: "Q", doc: "x", col: "bars", country: "US", kind: "watch" }, "1D", true), []);
});
