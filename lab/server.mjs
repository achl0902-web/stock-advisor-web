// Serve only the synthetic lab and its explicit shared dependencies, never the repo root.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const files = [
  "lab/index.html",
  "lab/app.js",
  "lab/model.js",
  "lab/chart.js",
  "lab/lab.css",
  "assets/icon.svg",
  "assets/nav.js",
  "assets/tokens.css",
  "assets/store.js",
  "assets/crypto-visibility.js",
  "assets/plan-lines.js",
];
const types = {
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  svg: "image/svg+xml",
  png: "image/png",
};
createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  const file = u.pathname.slice(1);
  if (!file || file === "lab" || file === "lab/")
    return res.writeHead(302, { location: "/lab/index.html" + u.search }).end();
  if (file === "lab/log.html")
    return res
      .writeHead(200, { "Content-Type": "text/plain;charset=utf-8" })
      .end("가족 보기에서는 실험실을 사용할 수 없습니다.");
  if (file === "iphone.pdf" || file === "save.pdf") {
    try {
      const data = await readFile(new URL("../build/lab/stock-advisor-iphone.pdf", import.meta.url)).catch(
        () => readFile(new URL("./Stock-Advisor-iPhone.pdf", import.meta.url)),
      );
      const disposition = file === "save.pdf" ? "attachment" : "inline";
      return res
        .writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Length": data.length,
          "Content-Disposition": disposition + '; filename="Stock-Advisor-iPhone.pdf"',
        })
        .end(data);
    } catch {
      return res.writeHead(404).end();
    }
  }
  if (file === "lab-offline.html") {
    try {
      const data = await readFile(new URL("../build/lab/stock-advisor-lab.html", import.meta.url));
      return res
        .writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": 'attachment; filename="stock-advisor-lab.html"',
        })
        .end(data);
    } catch {
      return res.writeHead(404).end("Run node lab/pack.mjs first.");
    }
  }
  if (files.includes(file) || /^build\/lab\/(today|detail|market|assets)(390|1366)\.png$/.test(file)) {
    try {
      const data = await readFile(new URL("../" + file, import.meta.url));
      return res
        .writeHead(200, { "Content-Type": types[file.split(".").pop()], "Cache-Control": "no-store" })
        .end(data);
    } catch {}
  }
  res.writeHead(404).end();
}).listen(Number(process.env.PORT || 3000), "0.0.0.0");
