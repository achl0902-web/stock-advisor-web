// 휴대폰에서 만져 볼 미리보기를 만든다: node lab/continuity/build-preview.mjs <main 폴더> <출력 폴더>
// index.html = 후보(이 브랜치의 운영 코드 그대로), now/ = 현행 main. 둘 다 같은 가상 데이터로 움직인다.
import { cp, mkdir, readdir, readFile, writeFile, rm } from "node:fs/promises";
import { build } from "esbuild";
const [base, out] = process.argv.slice(2);
await rm(out, { recursive: true, force: true }); await mkdir(out + "/now", { recursive: true });
await build({ entryPoints: ["lab/continuity/shim.js"], bundle: true, minify: true, format: "iife", outfile: out + "/demo.js" });
// 미리보기에서는 모듈을 한 파일로 묶는다(내용은 같다). 나머지는 그대로 복사한다.
for (const [from, to] of [["assets", out + "/assets"], [base + "/assets", out + "/now/assets"]]) {
  await mkdir(to, { recursive: true });
  await build({ entryPoints: [from + "/app.js"], bundle: true, format: "esm", outfile: to + "/app.js" });
  for (const f of await readdir(from)) if (/\.(css|svg)$/.test(f) || ["theme.js", "nav.js", "sise.js"].includes(f)) await cp(`${from}/${f}`, `${to}/${f}`);
}
const page = async (from, to, src, title) => writeFile(to, (await readFile(from, "utf8")).replace(/<link rel="(?:apple-touch-)?icon".*?>\n/g, "").replace(/<meta http-equiv="Content-Security-Policy".*?>\n/, "").replace('<script src="assets/theme.js"></script>', `<script src="${src}"></script>\n<script src="assets/theme.js"></script>`).replace(/<title>.*?<\/title>/, `<title>${title}</title>\n<meta name="claude:search" content="투자 기록 앱의 새 디자인을 가상 데이터로 직접 써 보는 미리보기. 자산·오늘·시장·기록 네 탭과 여덟 가지 화면 모양을 오가고, 위쪽 띠로 지금 디자인과 바로 비교한다. 휴대폰 금융 앱 모양이다.">`));
await page("log.html", out + "/index.html", "demo.js", "새 디자인 미리보기");
await page(base + "/log.html", out + "/now/log.html", "../demo.js", "지금 디자인");
await page(base + "/index.html", out + "/now/index.html", "../demo.js", "지금 디자인 시장");
