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
  for (const f of await readdir(from)) if (/\.css$/.test(f) || ["theme.js", "nav.js", "sise.js"].includes(f)) await cp(`${from}/${f}`, `${to}/${f}`);
}
const page = async (from, to, src, title) => writeFile(to, (await readFile(from, "utf8")).replace(/<link rel="(?:apple-touch-)?icon".*?>\n/g, "").replace('<script src="assets/theme.js"></script>', `<script src="${src}"></script>\n<script src="assets/theme.js"></script>`).replace(/<title>.*?<\/title>/, `<title>${title}</title>\n<meta name="claude:search" content="투자 기록 앱의 인터랙션 개선 후보를 가상 데이터로 만져 보는 미리보기. 자산·오늘·시장·기록 네 탭을 오가며 현행 화면과 비교한다. 어두운 배경의 휴대폰 금융 앱 모양이다.">`));
await page("log.html", out + "/index.html", "demo.js", "이어지는 화면 미리보기");
await page(base + "/log.html", out + "/now/log.html", "../demo.js", "현행 화면");
await page(base + "/index.html", out + "/now/index.html", "../demo.js", "현행 시장");
