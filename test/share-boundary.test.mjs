import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("공유 표시에서는 view=all URL로 개인 모드가 열리지 않고 민감 탭을 렌더링하지 않는다", () => {
  const dom = new JSDOM('<nav id="tabbar" data-current="log"></nav>', {
    url: "https://example.test/log.html?view=all#/log",
    runScripts: "outside-only",
  });
  try {
    dom.window.localStorage.setItem("sa:view", "family");
    dom.window.eval(read("assets/nav.js"));
    assert.equal(dom.window.saFamily, true);
    assert.equal(dom.window.localStorage.getItem("sa:view"), "family");
    assert.deepEqual([...dom.window.document.querySelectorAll("#tabbar a")].map(a => a.dataset.tab), ["assets", "sise"]);
    assert.match(dom.window.document.querySelector('[data-tab="sise"]').getAttribute("href"), /\?view=family#market$/);
  } finally { dom.window.close(); }
});

test("공유 모드는 기존 개인 설정·토큰 입력 없이 가족 연결 패널만 열고, 읽기 토큰이 없으면 표시를 중단한다", () => {
  const assets = read("assets/view-assets.js");
  const app = read("assets/app.js");
  const nav = read("assets/nav.js");
  assert.doesNotMatch(assets, /href=["']\.\/\?view=all|개인 보기 전환|공유용 표시 모드/);
  assert.doesNotMatch(nav, /removeItem\(["']sa:view/);
  assert.match(app, /document\.getElementById\("settings-link"\)\.hidden = !shareSettings\.load\(\)/);
  assert.match(app, /if \(FAMILY && path !== "assets" && path !== "settings"\)/);
  assert.match(app, /FAMILY \? renderFamilyPublicationSetup\(\) : renderSetup\(\)/);
  assert.match(app, /if \(FAMILY && !cfg\) \{ shareUnavailable\(\); return; \}/);
  assert.match(app, /FAMILY \? shareSettings\.load\(\) : settings\.load\(\)/);
  assert.match(app, /개인용 GitHub 토큰을 입력하거나 다른 사람에게 전달하지 마세요/);
});

test("family mode clears personal credentials and cached private payloads", () => {
 const dom = new JSDOM('<nav id="tabbar" data-current="log"></nav>', {url:"https://example.test/log.html?view=family#/assets",runScripts:"outside-only"});
 try {
   const s=dom.window.localStorage;
   s.setItem("sa:settings",'{"token":"test-only"}');
   s.setItem("sa:b3:private","test-only");
   s.setItem("sa:market-heatmap:owner:v3:KR","private-cache");
   s.setItem("sa:market-heatmap:family:v3:KR","family-cache");
   s.setItem("sa:owner-publication-token","common-fixture");
   s.setItem("sa:theme","cobalt");
   dom.window.eval(read("assets/nav.js"));
   assert.equal(s.getItem("sa:settings"),null);
   assert.equal(s.getItem("sa:b3:private"),null);
   assert.equal(s.getItem("sa:market-heatmap:owner:v3:KR"),null);
   assert.equal(s.getItem("sa:market-heatmap:family:v3:KR"),"family-cache");
   assert.equal(s.getItem("sa:owner-publication-token"),"common-fixture");
   assert.equal(s.getItem("sa:theme"),"cobalt");
 } finally {dom.window.close();}
});
