// Optional portable version for a single user. No external fetches or storage.
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const images = {};
for (const name of ["assets", "today", "detail", "market"]) {
  for (const width of [390, 1366]) {
    const k = name + width;
    images[k] =
      "data:image/png;base64," +
      (await readFile(new URL("../build/lab/" + k + ".png", import.meta.url))).toString("base64");
  }
}
const icon = "data:image/svg+xml;base64," + Buffer.from(await read("../assets/icon.svg")).toString("base64");
const bundle = await build({
  entryPoints: ["lab/app.js"],
  format: "iife",
  write: false,
  bundle: true,
  minify: true,
});
const script =
  "window.labImages=" +
  JSON.stringify(images) +
  ';window.saFamily=new URLSearchParams(location.search).get("view")==="family";' +
  bundle.outputFiles[0].text;
const digest = createHash("sha256").update(script).digest("base64");
const css = (await read("../assets/tokens.css")) + (await read("lab.css"));
const html = (await read("index.html"))
  .replace("default-src 'self';", "default-src 'none'; img-src data:; script-src 'sha256-" + digest + "';")
  .replaceAll("../assets/icon.svg", icon)
  .replace(/<link rel="stylesheet"[^>]*>/g, "")
  .replace(/<script src="..\/assets\/nav.js"><\/script>/, () => "<style>" + css + "</style>")
  .replace(/<script type="module" src="app.js"><\/script>/, () => "<script>" + script + "</script>");
await writeFile(new URL("../build/lab/stock-advisor-lab.html", import.meta.url), html);
