// Shared local-only production server and browser launcher for UI regressions.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

export const launchBrowser = () => (process.env.PLAYWRIGHT_BROWSER === "webkit" ? webkit : chromium).launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_BROWSER !== "webkit" && process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
});

export const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

export async function serveDemo() {
  const siteRoot = process.env.F_TARGET_ROOT ? resolve(process.env.F_TARGET_ROOT) : root;
  const server = createServer(async (req, res) => {
    const requested = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const path = resolve(siteRoot, "." + requested);
    if (!path.startsWith(siteRoot + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const data = await readFile(path);
      res.writeHead(200, { "content-type": mime[extname(path)] || "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${server.address().port}/preview-demo.html#/assets`,
    close: () => new Promise((done) => server.close(done)),
  };
}

