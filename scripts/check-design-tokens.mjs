// 정적 CSS에서 정의를 찾을 수 없는 참조는 오류, 같은 범위의 재정의는 리뷰 신호.
// 실제 선택 표시와 접근성은 렌더링 검사에서 다룬다.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CSS_FILES = ["assets/tokens.css", "assets/app.css", "assets/strategy.css", "assets/shared.css", "assets/header.css",
  "assets/market.css", "assets/continuity.css", "assets/craft.css", "assets/date-records.css"];
const VAR_RE = /var\(\s*(--[\w-]+)\s*(,)?/gi;
const DECL_RE = /([\w-]+)\s*:\s*([^;]+)(?:;|$)/g;

export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

function normalize(text) {
  return text.replace(/\s+/g, " ").trim();
}

function splitSelectors(header) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of header) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      out.push(normalize(cur));
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(normalize(cur));
  return out;
}

// 주석을 제거한 CSS 텍스트에서 최하위 규칙을 모은다.
// scope는 바깥 @media/@supports 헤더 목록(정규화)이다.
export function parseCss(text, file) {
  const rules = [];
  const lineAt = (offset) => text.slice(0, offset).split("\n").length;
  function walk(start, end, scope) {
    let i = start;
    while (i < end) {
      while (i < end && /[\s;]/.test(text[i])) i++;
      if (i >= end) break;
      const brace = text.indexOf("{", i);
      if (brace === -1 || brace >= end) break;
      const semi = text.indexOf(";", i);
      if (semi !== -1 && semi < brace) {
        i = semi + 1;
        continue;
      }
      const header = text.slice(i, brace).trim();
      let depth = 1;
      let j = brace + 1;
      while (j < end && depth > 0) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") depth--;
        j++;
      }
      const body = text.slice(brace + 1, j - 1);
      if (/^@(media|supports|layer|container|scope)\b/.test(header)) {
        walk(brace + 1, j - 1, [...scope, normalize(header)]);
      } else if (!header.startsWith("@") && header) {
        rules.push({
          file,
          scope,
          scopeKey: scope.join(" | "),
          selectors: splitSelectors(header),
          body,
          line: lineAt(i),
        });
      }
      // 그 밖의 at-rule(@font-face, @keyframes 등)은 건너뛴다.
      i = j;
    }
  }
  walk(0, text.length, []);
  return rules;
}

export function declarations(body) {
  const out = [];
  for (const m of body.matchAll(DECL_RE)) {
    out.push({ prop: m[1], value: m[2].trim() });
  }
  return out;
}

export function runChecks(root, allowlist) {
  const violations = [];
  const warnings = [];
  const fail = (check, file, line, message) => violations.push({ check, file, line, message });

  const cssTexts = new Map();
  for (const file of CSS_FILES) {
    cssTexts.set(file, stripComments(readFileSync(join(root, file), "utf8")));
  }
  const allRules = CSS_FILES.flatMap((file) => parseCss(cssTexts.get(file), file));

  // 같은 조건·선택자 안의 재정의는 CSS 대체값일 수도 있다.
  const defs = new Map(); // key scope|selector|prop -> [{file, line}]
  const definedProps = new Set();
  for (const rule of allRules) {
    for (const decl of declarations(rule.body)) {
      if (!decl.prop.startsWith("--")) continue;
      definedProps.add(decl.prop);
      for (const selector of rule.selectors) {
        const key = `${rule.scopeKey}||${selector}||${decl.prop}`;
        if (!defs.has(key)) defs.set(key, []);
        defs.get(key).push({ file: rule.file, line: rule.line, selector, scope: rule.scopeKey });
      }
    }
  }
  for (const [key, occurrences] of defs) {
    if (occurrences.length < 2) continue;
    const { file, line, selector } = occurrences[0];
    const prop = key.split("||").at(-1);
    const at = occurrences.map(o => o.file + ":" + o.line).join(", ");
    warnings.push({ check: "duplicate-token", file, line,
      message: `${selector}의 ${prop} 재정의 (${at}). 의도한 대체값인지 확인하세요.` });
  }

  const runtimeProps = new Set(allowlist.runtimeCustomProperties ?? []);
  for (const rule of allRules) {
    for (const m of rule.body.matchAll(VAR_RE)) {
      const name = m[1];
      const hasFallback = Boolean(m[2]);
      if (hasFallback || definedProps.has(name) || runtimeProps.has(name)) continue;
      fail("undefined-token", rule.file, rule.line,
        `${name} 참조에 정의가 없다(검사 대상 CSS에 정의 없음, fallback 없음, 런타임 정의 아님). ` +
        `토큰을 정의하거나, JS에서 setProperty하는 런타임 속성이면 runtimeCustomProperties에 추가할 것.`);
    }
  }

  // 팔레트와 선택기의 대응, 기존 옵션 보존 및 대비는 ui-visibility에서 함께 검증한다.
  return {
    violations,
    warnings,
    stats: {
      files: CSS_FILES.length,
      rules: allRules.length,
      definedCustomProperties: definedProps.size,
    },
  };
}

function printUsage() {
  console.log("사용법: node scripts/check-design-tokens.mjs [--root <dir>] [--allowlist <path>]");
}

export function main(argv) {
  let root = resolve(join(fileURLToPath(import.meta.url), "..", ".."));
  let allowlistPath;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root" && argv[i + 1]) root = resolve(argv[++i]);
    else if (argv[i] === "--allowlist" && argv[i + 1]) allowlistPath = resolve(argv[++i]);
    else if (argv[i] === "--help" || argv[i] === "-h") {
      printUsage();
      return 0;
    } else {
      console.error(`알 수 없는 인자: ${argv[i]}`);
      printUsage();
      return 2;
    }
  }
  allowlistPath ??= join(root, "scripts/design-tokens-allowlist.json");
  let allowlist;
  try {
    allowlist = JSON.parse(readFileSync(allowlistPath, "utf8"));
  } catch (err) {
    console.error(`allowlist를 읽을 수 없음: ${allowlistPath} (${err.message})`);
    return 2;
  }
  let result;
  try {
    result = runChecks(root, allowlist);
  } catch (err) {
    console.error(`검사 실패(IO): ${err.message}`);
    return 2;
  }
  for (const v of result.violations) {
    console.log(`FAIL [${v.check}] ${v.file}:${v.line}: ${v.message}`);
  }
  for (const w of result.warnings) {
    console.warn(`WARN [${w.check}] ${w.file}:${w.line}: ${w.message}`);
  }
  console.log(
    `디자인 토큰 검사: ${result.stats.rules}개 규칙, 커스텀 속성 ${result.stats.definedCustomProperties}개, ` +
    `오류 ${result.violations.length}건, 경고 ${result.warnings.length}건`,
  );
  if (result.violations.length > 0) return 1;
  console.log("디자인 토큰 검사 통과");
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
