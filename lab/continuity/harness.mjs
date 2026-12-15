// 같은 가상 데이터로 현행(main)과 후보를 나란히 띄우는 도우미. node lab/continuity/*.mjs 가 함께 쓴다.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { chromium, webkit } from "playwright";
import { demoResponder } from "./demo-data.js";
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" };
export async function serve(root) {
  const s = createServer(async (q, r) => { try { const p = resolve(root, "." + decodeURIComponent(new URL(q.url, "http://x").pathname)); const d = await readFile(p); r.writeHead(200, { "content-type": mime[extname(p)] || "application/octet-stream" }); r.end(d); } catch { r.writeHead(404).end(); } });
  await new Promise(ok => s.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() };
}
export const launch = () => process.env.PLAYWRIGHT_BROWSER === "webkit" ? webkit.launch() : chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
export async function open(browser, root, { width = 393, height = 852, path = "/log.html#/assets", latency = 120, palette, touch = true, reducedMotion, ...more } = {}) {
  const site = await serve(root), ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch, timezoneId: "Asia/Seoul", locale: "ko-KR", reducedMotion, ...more });
  const answer = demoResponder(), seen = [], errors = [];
  await ctx.addInitScript(p => { if (!localStorage.getItem("sa:settings")) localStorage.setItem("sa:settings", JSON.stringify({ owner: "demo", repo: "demo", token: "demo" })); if (!localStorage.getItem("board:last")) localStorage.setItem("board:last", "HBSEMI"); if (p) localStorage.setItem("sa:theme", p); }, palette);
  await ctx.route("**/*", async r => {
    const url = r.request().url(); if (url.startsWith(site.url)) return r.continue();
    const a = answer(url); if (!a) return r.abort();
    seen.push(url); if (latency) await new Promise(ok => setTimeout(ok, latency));
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers }).catch(() => {});
    return r.fulfill({ status: a.status || 200, headers, ...(a.text != null ? { body: a.text } : { json: a.json }) }).catch(() => {});
  });
  const page = await ctx.newPage(); page.on("pageerror", e => errors.push(String(e))); page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(site.url + path);
  return { page, ctx, seen, errors, site, close: async () => { await ctx.close(); site.close(); } };
}
