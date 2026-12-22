// 미리보기 전용: GitHub 요청을 가상 데이터로 답하고, 위에 현행/후보를 오가는 얇은 띠를 둔다. 운영 화면에는 들어가지 않는다.
import { demoResponder } from "./demo-data.js";
try {
  localStorage.setItem("sa:settings", JSON.stringify({ owner: "achl0902-web", repo: "stock-advisor", token: "demo" }));
  if (!localStorage.getItem("board:last")) localStorage.setItem("board:last", "HBSEMI");
  if (!localStorage.getItem("sa:theme")) localStorage.setItem("sa:theme", "editorial");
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
  // 내려가 있는 동안에도 같은 자리에서 바꿔 볼 수 있게 위 오른쪽에 하나 더 둔다
  const far = bar.cloneNode(true); far.className = "demo-bar demo-far"; far.querySelector("span").remove(); far.hidden = true; document.body.append(far);
  css.textContent += ".demo-far{position:fixed;z-index:65;top:0;right:0;width:auto;padding-right:10px}.demo-far[hidden]{display:none}.demo-far a{min-height:44px}";
  addEventListener("scroll", () => { far.hidden = scrollY < 260; }, { passive: true });
  // 보던 탭과 스크롤 자리를 그대로 들고 건너가 같은 곳을 견준다
  for (const x of [bar, far]) x.addEventListener("click", e => { const a = e.target.closest("a[href]"); if (!a) return; a.href = a.getAttribute("href").split("#")[0] + (location.hash || "#/assets"); try { sessionStorage.setItem("demo:y", scrollY); } catch {} });
  let y = 0; try { y = +sessionStorage.getItem("demo:y") || 0; sessionStorage.removeItem("demo:y"); } catch {}
  if (y) { const until = Date.now() + 6000, back = () => { if (document.documentElement.scrollHeight - innerHeight >= y) { scrollTo(0, y); setTimeout(() => scrollTo(0, y), 400); } else if (Date.now() < until) setTimeout(back, 80); }; back(); }
});
