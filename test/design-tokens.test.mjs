import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CSS_FILES, runChecks } from "../scripts/check-design-tokens.mjs";

const repoRoot = new URL("..", import.meta.url).pathname;

const BASE_TOKENS = `:root { --accent: #fff; --accent-ink: #000; --ink: #fff; --bg: #000; --panel: #111; --r-panel: 10px; }
:root[data-palette="graphite"] { --bg: #000; --ink: #fff; }
:root[data-palette="midnight"] { --bg: #001; --ink: #fff; }
:root[data-palette="stone"] { --bg: #002; --ink: #fff; }
:root[data-palette="porcelain"] { --bg: #fff; --ink: #000; }
:root[data-palette="editorial"] { --bg: #fff; --ink: #000; }
`;
function fixture({ tokens = BASE_TOKENS, app = "", strategy = "", shared = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ds-tokens-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const file of CSS_FILES) writeFileSync(join(dir, file), "");
  writeFileSync(join(dir, "assets/tokens.css"), tokens);
  writeFileSync(join(dir, "assets/app.css"), app);
  writeFileSync(join(dir, "assets/strategy.css"), strategy);
  writeFileSync(join(dir, "assets/shared.css"), shared);
  const allowlist = { runtimeCustomProperties: ["--a", "--b"] };
  writeFileSync(join(dir, "scripts/design-tokens-allowlist.json"), JSON.stringify(allowlist));
  return { dir, allowlist };
}

function checksOf(result, check) {
  return result.violations.filter((v) => v.check === check);
}

test("assets의 CSS를 하나도 빠뜨리지 않고 검사한다", () => {
  assert.deepEqual(CSS_FILES.toSorted(), readdirSync(join(repoRoot, "assets")).filter(f => f.endsWith(".css")).map(f => `assets/${f}`).toSorted());
});

test("검사기가 실제 저장소를 통과한다", () => {
  execFileSync(process.execPath, ["scripts/check-design-tokens.mjs"], { cwd: repoRoot, stdio: "pipe" });
});

test("크기·선택 표현·새 역할은 허가 목록과 특정 문서 문구에 의존하지 않는다", () => {
  const { dir, allowlist } = fixture({ app: `
    @layer controls { .x { --measure: 21px; font-size: var(--measure); gap: 1.23rem; border-radius: 19px } }
    .x[aria-pressed="true"] { text-decoration: underline 3px }
    .x[aria-pressed="true"] { font-weight: bold }
  ` });
  const result = runChecks(dir, allowlist);
  assert.deepEqual(result.violations, []);
  assert.deepEqual(result.warnings, []);
});

test("동일 범위의 재정의는 경고하며 미정의 참조만 종료 코드 1로 차단한다", () => {
  const app = ":root { --r-panel: 22px }";
  const { dir, allowlist } = fixture({ app });
  assert.deepEqual(runChecks(dir, allowlist).warnings.map(w => w.check), ["duplicate-token"]);
  const run = () => execFileSync(process.execPath, ["scripts/check-design-tokens.mjs", "--root", dir], { stdio: "pipe" });
  assert.match(run().toString(), /경고 1건/);
  writeFileSync(join(dir, "assets/app.css"), app + "@layer x { .x { color: var(--missing) } }");
  assert.throws(run, err => err.status === 1 && /undefined-token/.test(err.stdout));
});

test("팔레트·미디어 스코프가 다른 재정의는 중복이 아니다", () => {
  const { dir, allowlist } = fixture({
    app: ":root { --gut: 16px; }\n@media (min-width: 1024px) { :root { --gut: 28px; } }\n:root[data-palette=\"editorial\"] { --gut: 20px; }\n",
  });
  assert.deepEqual(runChecks(dir, allowlist).warnings, []);
});

test("정의되지 않은 토큰 참조를 실패시키고, fallback·런타임 속성은 통과시킨다", () => {
  const bad = fixture({ app: ".x { color: var(--nope); }" });
  assert.equal(checksOf(runChecks(bad.dir, bad.allowlist), "undefined-token").length, 1);
  const ok = fixture({ app: ".x { color: var(--nope, #fff); background: var(--a); }" });
  assert.deepEqual(checksOf(runChecks(ok.dir, ok.allowlist), "undefined-token"), []);
});

test("잘못된 인자는 종료 코드 2이다", () => {
  assert.throws(
    () => execFileSync(process.execPath, ["scripts/check-design-tokens.mjs", "--nope"], { cwd: repoRoot, stdio: "pipe" }),
    (err) => err.status === 2,
  );
});
