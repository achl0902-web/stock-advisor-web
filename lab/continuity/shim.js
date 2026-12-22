// 미리보기 전용: GitHub 요청을 가상 데이터로 답하고, 위에 현행/후보를 오가는 얇은 띠를 둔다. 운영 화면에는 들어가지 않는다.
import { demoResponder } from "./demo-data.js";
try {
  localStorage.setItem("sa:settings", JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token: "demo" }));
  if (!localStorage.getItem("board:last")) localStorage.setItem("board:last", "HBSEMI");
} catch { /* 저장이 막힌 브라우저 */ }
const answer = demoResponder(), real = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url, location.href).href, a = answer(url);
  if (!a) return real(input, init);
  await new Promise(ok => setTimeout(ok, 120 + Math.random() * 120)); // 휴대폰 통신과 비슷한 지연
  return new Response(a.text ?? JSON.stringify(a.json), { status: a.status || 200, headers: { "content-type": "application/json" } });
};
addEventListener("DOMContentLoaded", () => {
  const now = /\/now\//.test(location.pathname), bar = document.createElement("div");
  bar.className = "demo-bar";
  bar.innerHTML = `<span>가상 데이터</span><a ${now ? `href="../index.html#/assets"` : 'aria-current="true"'}>새 디자인</a><a ${now ? 'aria-current="true"' : `href="now/log.html#/assets"`}>지금 디자인</a>`;
  const css = document.createElement("style");
  css.textContent = `.demo-bar{display:flex;justify-content:center;align-items:center;gap:4px;width:100%;padding:calc(2px + env(safe-area-inset-top,0px)) 12px 0;font:600 12px/1 system-ui;color:var(--dim);order:-1}
.demo-bar span{margin-right:8px;font-weight:500}.demo-bar a{display:grid;place-items:center;min-width:52px;min-height:36px;color:var(--sub);text-decoration:none}.demo-bar a[aria-current]{color:var(--ink);text-decoration:underline;text-underline-offset:5px;text-decoration-thickness:2px}`;
  document.head.append(css); document.body.prepend(bar);
});
