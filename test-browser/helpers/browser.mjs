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

// 합성 사이트 서버와 브라우저를 열고 run이 끝나면 닫는다.
export async function withSite(run) {
  const server = await serveDemo();
  let browser;
  try {
    browser = await launchBrowser();
    return await run(browser, new URL(server.url).origin, server.url);
  } finally { await browser?.close(); await server.close(); }
}

export function pageErrors(page) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  return errors;
}

// 계좌·날짜·상세 설정은 도크 설정(⚙) 안에 있다. 숨겨져 있으면 먼저 연다.
export async function openSettings(page) {
  if (await page.locator(".period-dock-settings").isHidden()) {
    await page.locator("[data-dock-more]").click();
    await page.locator(".period-dock-settings").waitFor({ state: "visible" });
  }
}

// 터치 영역 하한 44px. 움직이는 요소를 재면 엔진이 44px를 43.9999…로 돌려줄 때가 있어(좌표 반올림) 그 오차만 봐준다.
export const TOUCH_MIN = 43.99;
