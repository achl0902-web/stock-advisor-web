// 화면 모듈을 단위 테스트에서 부를 수 있게 JSDOM을 전역에 끼우고, 끝나면 되돌린다.
import { JSDOM } from "jsdom";

export async function withBrowser(run, { url = "https://example.test/log.html#/today", html = "<main id='view'></main>" } = {}) {
  const { window } = new JSDOM("<!doctype html>" + html, { url, pretendToBeVisual: true });
  const names = ["window", "document", "location", "localStorage", "addEventListener", "removeEventListener",
    "requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "fetch"];
  const old = Object.fromEntries(names.map(k => [k, globalThis[k]]));
  Object.assign(globalThis, {
    window, document: window.document, location: window.location, localStorage: window.localStorage,
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
    requestAnimationFrame: callback => { callback(); return 1; }, cancelAnimationFrame: () => {},
    IntersectionObserver: class { observe() {} disconnect() {} },
  });
  window.saFamily = false;
  try {
    await run(window);
    await new Promise(resolve => setTimeout(resolve, 0)); // details.toggle은 다음 태스크에서 전달된다
  } finally {
    for (const [k, v] of Object.entries(old)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    window.close();
  }
}
