// 같은 가상 데이터·같은 네트워크 지연에서 현행(main)과 후보로 같은 일을 해 보고 비용을 적는다.
// 사용: node lab/continuity/compare.mjs <main을 풀어 둔 폴더> [지연 ms]
import { launch, open } from "./harness.mjs";
const [base, latency = 180] = process.argv.slice(2);
const browser = await launch();
const tap = (p, sel) => p.evaluate(s => { const e = typeof s === "string" ? document.querySelector(s) : null; if (!e) throw Error("없음: " + s); e.click(); }, sel);
const tapText = (p, sel, text) => p.evaluate(([s, t]) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent && x.textContent.includes(t)); if (!e) throw Error("없음: " + t); e.click(); }, [sel, text]);
const seen = async (p, fn, arg) => { await p.waitForFunction(fn, arg, { timeout: 20000, polling: "raf" }); };
const y = p => p.evaluate(() => Math.round(scrollY));
const vis = `s => [...document.querySelectorAll(s)].some(e => e.offsetParent !== null || e.closest("dialog[open]"))`;
const shows = (p, s) => p.waitForFunction(new Function("s", `return (${vis})(s)`), s, { timeout: 20000, polling: "raf" });

async function run(root, isNew) {
  const out = {};
  const fresh = async (path, ready) => { const o = await open(browser, root, { latency: +latency, path }); let docs = 0; o.page.on("framenavigated", f => { if (f === o.page.mainFrame()) docs++; }); await shows(o.page, ready); await o.page.waitForTimeout(3500); o.reqs = () => o.seen.length; return o; };
  const timed = async (p, f) => { const t = performance.now(); await f(); return Math.round(performance.now() - t); };
  const mark = p => p.evaluate(() => { window.__same = true; }), same = p => p.evaluate(() => !!window.__same);

  { // 1. 오늘에서 도달한 관심가를 확인하고 보던 자리로
    const o = await fresh("/log.html#/today", ".today-list a"), p = o.page; await p.evaluate(() => scrollTo(0, 260)); await p.waitForTimeout(100); const at = await y(p);
    const ms = await timed(p, async () => { await tapText(p, ".today-list a", "오빗"); await shows(p, isNew ? ".sheet .rung" : ".level .rung"); });
    const kept = await p.evaluate(() => !!document.querySelector(".today-sentence"));
    await p.waitForTimeout(500); await p.goBack(); await p.waitForTimeout(700);
    out["오늘 → 도달한 관심가 확인 → 복귀"] = { 누름: 2, "내용까지 ms": ms, "보던 화면 유지": kept, "복귀 자리 차이 px": Math.abs(await y(p) - at) }; await o.close(); }
  { // 2. 보유 종목의 차트 보고 돌아오기
    const o = await fresh("/log.html#/assets", ".hold"), p = o.page; await tap(p, '[data-period="90"]'); await p.evaluate(() => scrollTo(0, 900)); await p.waitForTimeout(400); const at = await y(p); await mark(p); const r0 = o.reqs();
    let taps = 0; const ms = await timed(p, async () => {
      if (isNew) { await tapText(p, ".hold-open", "노바"); taps++; await shows(p, ".sheet [data-go=chart]"); await tap(p, ".sheet [data-go=chart]"); taps++; }
      else { await tap(p, "[data-tab=sise]"); taps++; await shows(p, ".w-row"); await tapText(p, ".quick-pick", "노바"); taps++; }
      await shows(p, ".chart-host canvas"); });
    const one = await same(p);
    await p.waitForTimeout(500); if (isNew) await p.goBack(); else await tap(p, "[data-tab=assets]"); taps++; const back = await timed(p, () => shows(p, ".hold")); await p.waitForTimeout(700);
    out["자산 → 보유 종목 차트 → 복귀"] = { 누름: taps, "차트까지 ms": ms, "복귀까지 ms": back, "문서 새로 열기": one ? 0 : 2, "추가 요청": o.reqs() - r0, "복귀 자리 차이 px": Math.abs(await y(p) - at) }; await o.close(); }
  { // 3. 네 탭을 한 바퀴 (자산 → 오늘 → 시장 → 기록 → 자산)
    const o = await fresh("/log.html#/assets", ".hold"), p = o.page; const lap = async () => { const t = {}; for (const [id, ready, name] of [["today", ".today-sentence", "오늘"], ["sise", ".stage", "시장"], ["log", ".rr", "기록"], ["assets", ".asset-header .total", "자산"]]) { t[name] = await timed(p, async () => { await tap(p, `[data-tab=${id}]`); await shows(p, ready); }); await p.waitForTimeout(900); } return t; };
    const a = await lap(), b = await lap(); const f = t => Object.entries(t).map(([k, v]) => `${k} ${v}`).join(" · ");
    out["탭 한 바퀴 (ms)"] = { "첫 바퀴": f(a), "두 번째": f(b) }; await o.close(); }
  { // 4. 성적표에서 판단을 열고 돌아오기
    const o = await fresh("/log.html#/log/score", ".bars a"), p = o.page; await p.evaluate(() => scrollTo(0, 700)); await p.waitForTimeout(100); const at = await y(p);
    await p.evaluate(() => [...document.querySelectorAll(".bars a")].find(a => a.getBoundingClientRect().top > 100).click()); await shows(p, ".hero h1"); await p.waitForTimeout(500); await tap(p, ".back"); await p.waitForTimeout(900);
    out["성적 → 판단 상세 → 화면의 ‹ 버튼"] = { "돌아온 곳": await p.evaluate(() => document.querySelector("h1")?.textContent), "복귀 자리 차이 px": Math.abs(await y(p) - at) }; await o.close(); }
  { // 5. 보유 목록을 읽을 때 아래 고정 영역이 가리는 높이
    const o = await fresh("/log.html#/assets", ".hold"), p = o.page; for (const v of [500, 700, 900]) { await p.evaluate(v => scrollTo(0, v), v); await p.waitForTimeout(120); } await p.waitForTimeout(500);
    out["보유 목록을 가리는 고정 영역"] = { px: await p.evaluate(() => Math.round(innerHeight - document.querySelector(".period-dock").getBoundingClientRect().top)) }; await o.close(); }
  return out;
}
const a = await run(base, false), b = await run(process.cwd(), true);
for (const k of Object.keys(a)) { console.log("\n" + k); console.log("  현행", JSON.stringify(a[k])); console.log("  후보", JSON.stringify(b[k])); }
await browser.close(); process.exit(0);
