import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const header = page.slice(page.indexOf('<header class="top">'), page.indexOf("</header>") + 9); // 실제 문서의 머리글

// 별도 GitHub 토큰 없이도 컴파일된 React 앱이 부팅되고 설정 안내를 표시해야 한다.
// 이 테스트는 소스가 아닌 실제 배포용 assets/sise.js를 실행한다.
test("재생성된 시세판 번들은 초기 화면에서 런타임 오류 없이 부팅한다", async () => {
  const errors = [];
  const console = new VirtualConsole();
  console.on("jsdomError", error => errors.push(error.message));
  const dom = new JSDOM(`<!doctype html><html lang='ko'><body>${header}<div id='root'></div></body></html>`, {
    url: "https://example.test/",
    pretendToBeVisual: true,
    runScripts: "outside-only",
    virtualConsole: console,
  });
  const { window } = dom;
  window.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  });
  window.saFamily = false;
  try {
    const bundle = readFileSync(new URL("../assets/sise.js", import.meta.url), "utf8");
    window.eval(bundle);
    const text = () => window.document.querySelector("#root").textContent;
    for (const until = Date.now() + 5000; !/토큰/.test(text()) && Date.now() < until;) await new Promise(resolve => setTimeout(resolve, 20));
    assert.match(text(), /시장/);
    assert.match(text(), /토큰/);
    assert.equal(window.document.querySelector("#root h1")?.textContent, "시장");
    assert.deepEqual(errors, []);
  } finally {
    dom.window.close();
  }
});
