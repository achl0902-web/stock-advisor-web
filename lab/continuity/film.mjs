// 현행과 후보에서 같은 일을 하는 모습을 화면 프레임과 시각으로 저장한다. node lab/continuity/film.mjs <main|.> <출력.json>
import { writeFileSync } from "node:fs";
import { launch, open } from "./harness.mjs";
const [root, out] = process.argv.slice(2), isNew = root === ".";
const b = await launch(), o = await open(b, isNew ? process.cwd() : root, { latency: 160, height: 780 }), p = o.page, c = await o.ctx.newCDPSession(p);
const finger = () => p.evaluate(() => { if (document.getElementById("fg")) return; const d = document.createElement("div"); d.id = "fg"; d.popover = "manual"; d.style.cssText = "position:fixed;inset:auto;margin:0;border:0;padding:0;width:38px;height:38px;border-radius:50%;background:rgba(255,214,90,.55);pointer-events:none;opacity:0;transition:opacity .15s;z-index:99999"; document.body.append(d); window.fg = (x, y, on) => { try { d.hidePopover(); } catch {} d.showPopover(); d.style.left = x - 19 + "px"; d.style.top = y - 19 + "px"; d.style.opacity = on ? 1 : 0; }; }).catch(() => {});
const T = (type, x, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
const dot = async (x, y, on = true) => { await finger(); await p.evaluate(([x, y, on]) => window.fg?.(x, y, on), [x, y, on]).catch(() => {}); };
const wait = ms => p.waitForTimeout(ms);
async function tap(sel, text) {
  const at = await p.evaluate(([s, t]) => { const e = [...document.querySelectorAll(s)].find(x => (x.offsetParent || x.closest("dialog")) && (!t || x.textContent.includes(t))); const r = e.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 120), r.top + Math.min(r.height / 2, 24)]; }, [sel, text]);
  await dot(...at); await wait(160); await p.evaluate(([s, t]) => [...document.querySelectorAll(s)].find(x => (x.offsetParent || x.closest("dialog")) && (!t || x.textContent.includes(t))).click(), [sel, text]); setTimeout(() => dot(...at, false), 120);
}
const scroll = async to => { await p.evaluate(to => new Promise(ok => { const a = scrollY, t0 = performance.now(); const f = n => { const t = Math.min(1, (n - t0) / 500); scrollTo(0, a + (to - a) * (1 - (1 - t) ** 3)); t < 1 ? requestAnimationFrame(f) : ok(); }; requestAnimationFrame(f); }), to); await wait(250); };
const until = s => p.waitForFunction(s => [...document.querySelectorAll(s)].some(e => e.offsetParent || e.closest("dialog")), s, { polling: "raf" });

await until(".asset-header .total"); await wait(2600);
const frames = [], cues = [];
c.on("Page.screencastFrame", e => { frames.push([e.metadata.timestamp, e.data]); c.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
await c.send("Page.startScreencast", { format: "jpeg", quality: 82 });
const cue = t => cues.push([Date.now() / 1000, t]);
await wait(300);
cue("기간 바꾸기"); await tap("[data-dock-period='90']"); await wait(1000); await tap("[data-dock-period='365']"); await wait(1000); await tap("[data-dock-period='all']"); await wait(1000);
cue("차트 읽기");
{ const r = await p.evaluate(() => { const r = document.querySelector(".line").getBoundingClientRect(); return [r.left, r.top]; }); await T("touchStart", r[0] + 50, r[1] + 110); for (let i = 0; i <= 44; i++) { const x = r[0] + 50 + i * 6.4; await T("touchMove", x, r[1] + 110); if (i % 2 === 0) await dot(x, r[1] + 110); await wait(14); } await wait(350); await T("touchEnd"); await dot(0, 0, false); await wait(600); }
cue("보유 종목 → 차트 → 제자리로"); await scroll(820);
if (isNew) { await tap(".hold-open", "노바"); await wait(1300); await tap(".sheet [data-go=chart]"); await until(".chart-host canvas"); await wait(1400); await p.goBack(); }
else { await tap("[data-tab=sise]"); await until(".w-row"); await wait(500); await tap(".quick-pick", "노바"); await until(".chart-host canvas"); await wait(1400); await tap("[data-tab=assets]"); }
await until(".hold"); await wait(1100);
cue("오늘: 도달한 관심가 확인하고 돌아오기"); await tap("[data-tab=today]"); await until(".today-list a"); await wait(700); await scroll(170); await tap(".today-list a", "오빗"); await until(isNew ? ".sheet .rung" : ".level .rung"); await wait(1500); if (isNew) await tap(".sheet-x"); else await p.goBack(); await wait(1200);
cue("기록: 판단 상세에 들어갔다 나오기"); await tap("[data-tab=log]"); await until(".rr"); await wait(600); await scroll(320); await tap(".rr", "누리바이오"); await until(".hero h1"); await wait(1300); await tap(".back"); await until(".rr"); await wait(1200);
cue("끝");
await c.send("Page.stopScreencast"); writeFileSync(out, JSON.stringify({ frames, cues })); console.log(out, frames.length, cues.map(x => (x[0] - cues[0][0]).toFixed(1) + " " + x[1]), o.errors); await b.close(); process.exit(0);
