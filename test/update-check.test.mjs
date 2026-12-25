// 새 버전 확인: 이미 다 확인한 배포는 한 번만 묻고, 새 배포·배포 직후·확인 실패는 전처럼 파일을 모두 비교한다.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const OLD = "Thu, 24 Dec 2026 00:00:00 GMT", files = ["assets/a.js", "assets/b.css"].map(x => "https://example.test/" + x);
let serial = 0;
async function open(server) {
  const dom = new JSDOM("<!doctype html>", { url: "https://example.test/log.html" });
  const calls = [], handlers = {}, reloads = [];
  const saved = {}, put = (k, v) => { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); };
  put("document", { visibilityState: "visible", addEventListener: (type, cb) => { handlers[type] = cb; } });
  put("addEventListener", () => {});
  put("sessionStorage", dom.window.sessionStorage);
  put("location", { pathname: "/log.html", origin: "https://example.test", reload: () => reloads.push(1) });
  put("performance", { getEntriesByType: () => files.map(name => ({ name })) });
  put("fetch", async (url, { method = "GET", cache }) => {
    calls.push(`${method} ${cache}`);
    if (method === "HEAD") { if (server.headFails) throw Error("끊김"); return new Response(null, { headers: { "last-modified": server.stamp } }); }
    return new Response(cache === "force-cache" ? "v1" : server.body);
  });
  await import(`../assets/update.js?${++serial}`);
  return {
    reloads,
    async back() { calls.length = 0; handlers.visibilitychange(); await new Promise(r => setTimeout(r, 20)); return calls.length; },
    close() { for (const [k, d] of Object.entries(saved)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; },
  };
}

test("같은 배포로 돌아오면 두 번째부터 요청 하나로 끝난다", async () => {
  const page = await open({ stamp: OLD, body: "v1" });
  try { assert.equal(await page.back(), 7); assert.equal(await page.back(), 1); assert.equal(await page.back(), 1); assert.equal(page.reloads.length, 0); }
  finally { page.close(); }
});

test("확인을 마친 뒤 새로 배포되면 다시 비교하고 새로 연다", async () => {
  const server = { stamp: OLD, body: "v1" }, page = await open(server);
  try { await page.back(); Object.assign(server, { stamp: "Fri, 25 Dec 2026 00:00:00 GMT", body: "v2" }); await page.back(); assert.equal(page.reloads.length, 1); }
  finally { page.close(); }
});

test("배포 직후에는 CDN이 섞어 줄 수 있어 매번 모두 비교한다", async () => {
  const server = { stamp: new Date().toUTCString(), body: "v1" }, page = await open(server);
  try { await page.back(); server.body = "v2"; await page.back(); assert.equal(page.reloads.length, 1); }
  finally { page.close(); }
});

test("연결이 끊기면 조용히 넘어가고 다음에 다시 확인한다", async () => {
  const server = { headFails: true, stamp: OLD, body: "v2" }, page = await open(server);
  try { assert.equal(await page.back(), 1); assert.equal(page.reloads.length, 0); server.headFails = false; await page.back(); assert.equal(page.reloads.length, 1); }
  finally { page.close(); }
});
