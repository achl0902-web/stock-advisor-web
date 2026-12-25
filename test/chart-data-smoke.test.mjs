import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const header = page.slice(page.indexOf('<header class="top">'), page.indexOf("</header>") + 9); // 실제 문서의 머리글

test("복구한 시세판이 가짜 시세 데이터로 종목·차트·관심종목 UI를 만든다", async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", error => errors.push(error.stack || error.message));
  vc.on("error", error => errors.push(error?.stack || String(error)));
  const dom = new JSDOM(`<!doctype html><html lang='ko'><body>${header}<div id='root'></div></body></html>`, {
    url: "https://example.test/", runScripts: "outside-only",
    pretendToBeVisual: true, virtualConsole: vc,
  });
  const { window } = dom;
  const quote = { yf: "QLD", sym: "QLD", code: "QLD", name: "QLD", doc: "QLD",
    market: "US", last: 100, prev: 99, chg_pct: 1.01,
    spark: [98, 99, 100], accounts: [], lines: [], orders: [] };
  const bio = { ...quote, yf: "BIO", sym: "BIO", code: "BIO", name: "바이오", doc: "BIO", market: "KR", last: 120, prev: 118 };
  const asof = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
  const snapshot = { asof, history_asof: asof, history_source_asof: asof, quality: "ok", errors: [],
    macro: [], watch: [quote, bio], heat_us: [], heat_kr: [], crypto: null, stale_quotes: [] };
  const worth = { asof, missing: [], t: ["2026-11-27"], v: { main: [1] } };
  const data = { snapshot, worth, daily: { sym: "QLD", d: {
    t: ["2026-11-25", "2026-11-26", "2026-11-27"], o: [98, 99, 100],
    h: [99, 100, 102], l: [97, 98, 99], c: [99, 100, 101], v: [10, 20, 30] } },
    bio: { sym: "BIO", d: { t: ["2026-11-25", "2026-11-26", "2026-11-27"],
      o: [117, 118, 119], h: [118, 120, 122], l: [116, 117, 119], c: [118, 120, 121], v: [11, 13, 15] } } };
  window.localStorage.setItem("sa:settings", JSON.stringify({
    owner: "achl0902-web", repo: "stock-advisor", token: "synthetic-not-a-credential",
  }));
  window.matchMedia = query => ({ matches: query.includes("max-width: 760px"), addEventListener() {}, removeEventListener() {} });
  window.ResizeObserver = class { observe() {} disconnect() {} };
  window.IntersectionObserver = class { observe() {} disconnect() {} };
  const ctx = { measureText: text => ({ width: String(text).length * 7 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  window.HTMLCanvasElement.prototype.getContext = () => new Proxy(ctx, {
    get(target, prop) { return prop in target ? target[prop] : () => {}; },
  });
  window.fetchedPaths = [];
  window.fetch = async input => {
    const path = new URL(input).pathname;
    window.fetchedPaths.push(path);
    let body;
    if (path.endsWith("/branches/board-data")) body = { commit: { sha: "1111111111111111111111111111111111111111" } };
    else if (/\/git\/trees\/(?:board-data|1{40})$/.test(path)) body = { sha: "1111111111111111111111111111111111111111", tree: [
      { type: "blob", path: "market--snapshot.json", sha: "2222222222222222222222222222222222222222" },
      { type: "blob", path: "networth--history.json", sha: "3333333333333333333333333333333333333333" },
      { type: "blob", path: "bars--QLD.json", sha: "4444444444444444444444444444444444444444" },
      { type: "blob", path: "bars--BIO.json", sha: "5555555555555555555555555555555555555555" },
    ] };
    else if (path.endsWith("/git/blobs/2222222222222222222222222222222222222222")) body = data.snapshot;
    else if (path.endsWith("/git/blobs/3333333333333333333333333333333333333333")) body = data.worth;
    else if (path.endsWith("/git/blobs/4444444444444444444444444444444444444444")) body = data.daily;
    else if (path.endsWith("/git/blobs/5555555555555555555555555555555555555555")) body = data.bio;
    else throw Error("Unexpected fake URL: " + path);
    return { status: 200, ok: true, headers: { get() { return null; } },
      json: async () => body, text: async () => JSON.stringify(body) };
  };
  try {
    window.eval(readFileSync(new URL("../assets/sise.js", import.meta.url), "utf8"));
    await new Promise(resolve => setTimeout(resolve, 350));
    const body = window.document.querySelector("#root").textContent;
    assert.ok(body, "render errors: " + JSON.stringify(errors));
    assert.match(body, /관심종목/);
    assert.match(window.document.querySelector("#sync").textContent, /^\d+\/\d+ \d\d:\d\d 수집$/, "직접 연 시장도 같은 머리글에 수집 시각을 적는다");
    assert.equal(window.document.querySelectorAll("header.top").length, 1);
    assert.match(body, /QLD/);
    assert.ok(window.fetchedPaths.every(p => p.startsWith("/repos/achl0902-web/stock-advisor-data/")), "시세판은 데이터 저장소에서 읽는다");
    // F안: 휴대폰은 차트를 닫힌 채로 시작하고, '차트 보기' 단추로 연다.
    assert.equal(window.document.querySelector(".chart-host"), null, "모바일 첫 화면에는 차트를 띄우지 않음");
    window.document.querySelector(".chart-open").click();
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.ok(window.document.querySelector(".chart-host"));
    assert.ok(window.document.querySelector(".chart-close"), "열린 차트는 접을 수 있음");
    assert.equal(window.document.querySelectorAll(".quick-symbols .quick-pick").length, 2,
      "모바일에서 차트보다 위에서 종목을 선택할 수 있음");
    assert.equal(window.document.querySelectorAll(".chart-mobile-nav button").length, 5,
      "모바일 가로축 이동·확대를 외부 버튼으로 제공");
    window.document.querySelectorAll(".chart-mobile-nav button").forEach(button => button.click());
    window.document.querySelector('.quick-pick[title="바이오 (BIO)"]').click();
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(window.document.querySelector('.quick-pick[aria-pressed="true"]').textContent, "바이오",
      "관심종목을 바꾸면 선택 상태가 한 번에 갱신됨");
    assert.deepEqual(errors, []);
  } finally {
    dom.window.close();
  }
});
