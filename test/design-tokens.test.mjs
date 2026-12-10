// 디자인 토큰 거버넌스 검사 회귀 테스트: test/design-tokens.test.mjs
// 실제 저장소에서는 검사기가 통과해야 하고, 합성 픽스처에서는
// 신규 위반(중복 정의·미정의 참조·승인 밖 리터럴·승자 없는 선택)을 잡아야 한다.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runChecks } from "../scripts/check-design-tokens.mjs";

const repoRoot = new URL("..", import.meta.url).pathname;

const BASE_TOKENS = `:root { --accent: #fff; --accent-ink: #000; --ink: #fff; --bg: #000; --panel: #111; --r-panel: 10px; }
:root[data-palette="graphite"] { --bg: #000; --ink: #fff; }
:root[data-palette="midnight"] { --bg: #001; --ink: #fff; }
:root[data-palette="stone"] { --bg: #002; --ink: #fff; }
:root[data-palette="porcelain"] { --bg: #fff; --ink: #000; }
:root[data-palette="editorial"] { --bg: #fff; --ink: #000; }
`;
const BASE_SEED = "Five palettes preserved.\n";
const BASE_README = "그래파이트·미드나이트·스톤·포슬린·에디토리얼\n";

function fixture({ tokens = BASE_TOKENS, app = "", strategy = "", shared = "", seed = BASE_SEED, readme = BASE_README, allowlist = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ds-tokens-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  mkdirSync(join(dir, "docs/design"), { recursive: true });
  mkdirSync(join(dir, "scripts"), { recursive: true });
  writeFileSync(join(dir, "assets/tokens.css"), tokens);
  writeFileSync(join(dir, "assets/app.css"), app);
  writeFileSync(join(dir, "assets/strategy.css"), strategy);
  writeFileSync(join(dir, "assets/shared.css"), shared);
  writeFileSync(join(dir, "docs/design/DESIGN_SEED.md"), seed);
  writeFileSync(join(dir, "README.md"), readme);
  const base = {
    version: 1,
    runtimeCustomProperties: ["--a", "--b"],
    duplicateTokenDefinitions: [],
    duplicateSelectionRules: [],
    approvedLengths: { fontSize: ["13px", "14px"], radius: ["8px", "0"], spacing: ["8px", "0", "12px"] },
  };
  return { dir, allowlist: { ...base, ...allowlist } };
}

function checksOf(result, check) {
  return result.violations.filter((v) => v.check === check);
}

test("검사기가 실제 저장소를 통과한다", () => {
  execFileSync(process.execPath, ["scripts/check-design-tokens.mjs"], { cwd: repoRoot, stdio: "pipe" });
});

test("승인되지 않은 새 글자 크기 리터럴을 실패시킨다", () => {
  const { dir, allowlist } = fixture({ app: ".x { font-size: 21px; }" });
  const result = runChecks(dir, allowlist);
  assert.equal(checksOf(result, "unapproved-literal").length, 1);
  assert.match(checksOf(result, "unapproved-literal")[0].message, /21px/);
});

test("승인된 리터럴과 var() 기반 값은 통과한다", () => {
  const { dir, allowlist } = fixture({ app: ".x { font-size: 13px; border-radius: var(--r-panel); padding: 8px 12px; }" });
  const result = runChecks(dir, allowlist);
  assert.deepEqual(result.violations, []);
});

test("동일 스코프의 토큰 중복 정의를 실패시키고, allowlist 항목은 통과시킨다", () => {
  const dup = ":root { --r-panel: 22px; }\n:root { --r-panel: 10px; }\n";
  const plain = fixture({ app: dup });
  assert.equal(checksOf(runChecks(plain.dir, plain.allowlist), "duplicate-token").length, 1);
  const allowed = fixture({
    app: dup,
    allowlist: {
      duplicateTokenDefinitions: [
        { property: "--r-panel", selector: ":root", scope: "", reason: "test" },
      ],
    },
  });
  const result = runChecks(allowed.dir, allowed.allowlist);
  assert.deepEqual(checksOf(result, "duplicate-token"), []);
  assert.equal(result.grandfathered.length, 1);
});

test("팔레트·미디어 스코프가 다른 재정의는 중복이 아니다", () => {
  const { dir, allowlist } = fixture({
    app: ":root { --gut: 16px; }\n@media (min-width: 1024px) { :root { --gut: 28px; } }\n:root[data-palette=\"editorial\"] { --gut: 20px; }\n",
  });
  assert.deepEqual(checksOf(runChecks(dir, allowlist), "duplicate-token"), []);
});

test("정의되지 않은 토큰 참조를 실패시키고, fallback·런타임 속성은 통과시킨다", () => {
  const bad = fixture({ app: ".x { color: var(--nope); }" });
  assert.equal(checksOf(runChecks(bad.dir, bad.allowlist), "undefined-token").length, 1);
  const ok = fixture({ app: ".x { color: var(--nope, #fff); background: var(--a); }" });
  assert.deepEqual(checksOf(runChecks(ok.dir, ok.allowlist), "undefined-token"), []);
});

test("승자 선언이 없는 선택 규칙을 실패시킨다", () => {
  const { dir, allowlist } = fixture({ app: ".seg [aria-pressed=\"true\"] { opacity: 1; font-weight: 600; }" });
  assert.equal(checksOf(runChecks(dir, allowlist), "selection-no-winner").length, 1);
  const ok = fixture({ app: ".seg [aria-pressed=\"true\"] { background: var(--accent); color: var(--accent-ink); }" });
  assert.deepEqual(runChecks(ok.dir, ok.allowlist).violations, []);
});

test("동일 스코프의 선택 승자 재정의를 실패시킨다", () => {
  const css = ".c[aria-pressed=\"true\"] { background: var(--accent); }\n.c[aria-pressed=\"true\"] { background: var(--ink); }\n";
  const { dir, allowlist } = fixture({ app: css });
  assert.equal(checksOf(runChecks(dir, allowlist), "duplicate-selection").length, 1);
});

test("문서와 팔레트 수가 어긋나면 실패시킨다", () => {
  const stale = fixture({ seed: "Four palettes preserved.\n" });
  assert.ok(checksOf(runChecks(stale.dir, stale.allowlist), "doc-mismatch").length >= 1);
  const missing = fixture({ readme: "그래파이트만 있음\n" });
  assert.ok(checksOf(runChecks(missing.dir, missing.allowlist), "doc-mismatch").length >= 1);
});

test("잘못된 인자는 종료 코드 2이다", () => {
  assert.throws(
    () => execFileSync(process.execPath, ["scripts/check-design-tokens.mjs", "--nope"], { cwd: repoRoot, stdio: "pipe" }),
    (err) => err.status === 2,
  );
});
