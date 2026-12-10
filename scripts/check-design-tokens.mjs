// 디자인 토큰 거버넌스 검사: scripts/check-design-tokens.mjs
//
// 목적: 토큰·하드코딩·선택 문법의 신규 위반을 빠르고(브라우저 없음, <1초)
// 자동으로 잡는다. 기존 코드는 기준선 인벤토리 + allowlist로 통과시키고,
// 새로 들어오는 것만 실패시킨다. 토큰 값 자체나 기간 바 위치, 4탭 구조,
// 오늘 탭 순서는 이 검사의 범위가 아니다.
//
// 검사 항목
//   (a) 동일 스코프(미디어 + 셀렉터) 내 custom property 중복 정의
//       - 팔레트(:root[data-palette=...])·미디어(반응형)·광학 보정 등
//         스코프가 다른 재정의는 허용한다. 의도된 오버라이드는
//         allowlist에 근거와 함께 둔다.
//   (b) 승인 집합 밖 font-size / border-radius / spacing 리터럴
//       - 승인 집합은 기준선 인벤토리(allowlist approvedLengths).
//         새 길이 값을 쓰려면 allowlist에 추가하고 PR에서 근거를 밝힌다.
//   (c) 역할별 선택 문법: [aria-pressed="true"] / [aria-current="page"]
//       규칙은 승자(winner) 선언(background/color/border-color/
//       box-shadow/outline 중 하나 이상)을 가져야 하고, 동일 스코프에
//       동일 셀렉터가 두 번 나오면(승자 재정의) allowlist에 있어야 한다.
//   (d) 정의되지 않은 토큰 참조: var(--x) (fallback 없음)가 CSS 어디에도
//       정의되지 않았고 JS 런타임 정의(--a/--b/--size/--tabs 등)도 아니면 실패.
//   (e) 문서-구현 불일치(팔레트 수): tokens.css의 팔레트 5종과
//       DESIGN_SEED.md / README.md의 표기가 어긋나면 실패.
//
// 종료 코드: 0 통과 / 1 위반 / 2 사용법·IO 오류.
// 사용법: node scripts/check-design-tokens.mjs [--root <dir>] [--allowlist <path>]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CSS_FILES = ["assets/tokens.css", "assets/app.css", "assets/strategy.css", "assets/shared.css"];
export const EXPECTED_PALETTES = ["editorial", "graphite", "midnight", "porcelain", "stone"];
export const PALETTE_LABELS = {
  graphite: "그래파이트",
  midnight: "미드나이트",
  stone: "스톤",
  porcelain: "포슬린",
  editorial: "에디토리얼",
};

// 검사 대상 선언과 허용 길이 집합 그룹.
const LITERAL_GROUPS = {
  fontSize: new Set(["font-size"]),
  radius: new Set([
    "border-radius",
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-left-radius",
    "border-bottom-right-radius",
  ]),
  spacing: new Set([
    "gap", "row-gap", "column-gap",
    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "padding-inline", "padding-block", "padding-inline-start", "padding-inline-end",
    "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
    "margin-inline", "margin-block", "margin-inline-start", "margin-inline-end",
    "inset", "inset-top", "inset-right", "inset-bottom", "inset-left",
  ]),
};
const PROP_TO_GROUP = new Map();
for (const [group, props] of Object.entries(LITERAL_GROUPS)) {
  for (const prop of props) PROP_TO_GROUP.set(prop, group);
}

// 승자 선언으로 인정하는 속성: 선택된 상태가 색·배경·경계·그림자·외곽선
// 중 하나로 눈에 띄게 구분돼야 한다. font-weight만으로는 부족하다.
const WINNER_PROPS = new Set([
  "background", "background-color", "color", "border-color", "box-shadow", "outline",
]);
const LENGTH_RE = /-?\d*\.?\d+(?:px|%|vw|vh|em|rem|ch|ex)?/g;
const VAR_RE = /var\(\s*(--[\w-]+)\s*(,)?/g;
const DECL_RE = /([\w-]+)\s*:\s*([^;]+);/g;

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
      if (/^@(media|supports)\b/.test(header)) {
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

function isSelectionSelector(selector) {
  return selector.includes('[aria-pressed="true"]')
    || selector.includes("[aria-pressed='true']")
    || selector.includes('[aria-current="page"]')
    || selector.includes("[aria-current='page']");
}

export function extractLengths(value) {
  return [...value.matchAll(LENGTH_RE)].map((m) => m[0]);
}

export function runChecks(root, allowlist) {
  const violations = [];
  const grandfathered = [];
  const fail = (check, file, line, message) => violations.push({ check, file, line, message });
  const allow = (list, matches, entry) => {
    const hit = (list ?? []).find((e) => matches(e));
    if (hit) grandfathered.push({ ...hit, check: entry });
    return hit;
  };

  const cssTexts = new Map();
  for (const file of CSS_FILES) {
    cssTexts.set(file, stripComments(readFileSync(join(root, file), "utf8")));
  }
  const allRules = CSS_FILES.flatMap((file) => parseCss(cssTexts.get(file), file));

  // --- (a) 동일 스코프 내 custom property 중복 정의 ---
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
    const [, selector, prop] = key.split("||");
    const scope = occurrences[0].scope;
    const entry = `${prop} ${selector}${scope ? ` (${scope})` : ""}`;
    const hit = allow(allowlist.duplicateTokenDefinitions, (e) =>
      e.property === prop && e.selector === selector && (e.scope ?? "") === scope, entry);
    if (!hit) {
      const at = occurrences.map((o) => `${o.file}:${o.line}`).join(", ");
      fail("duplicate-token", occurrences[0].file, occurrences[0].line,
        `${prop}이(가) 동일 스코프(${selector || "(top-level)"}${scope ? `, ${scope}` : ""})에 중복 정의됨: ${at}. ` +
        `의도된 오버라이드면 scripts/design-tokens-allowlist.json duplicateTokenDefinitions에 근거와 함께 추가할 것.`);
    }
  }

  // --- (d) 정의되지 않은 토큰 참조 ---
  const runtimeProps = new Set(allowlist.runtimeCustomProperties ?? []);
  for (const rule of allRules) {
    for (const m of rule.body.matchAll(VAR_RE)) {
      const name = m[1];
      const hasFallback = Boolean(m[2]);
      if (hasFallback || definedProps.has(name) || runtimeProps.has(name)) continue;
      fail("undefined-token", rule.file, rule.line,
        `${name} 참조에 정의가 없다(tokens.css/app.css/strategy.css에 정의 없음, fallback 없음, 런타임 정의 아님). ` +
        `토큰을 정의하거나, JS에서 setProperty하는 런타임 속성이면 runtimeCustomProperties에 추가할 것.`);
    }
  }

  // --- (b) 승인 집합 밖 리터럴 ---
  const approved = {
    fontSize: new Set(allowlist.approvedLengths?.fontSize ?? []),
    radius: new Set(allowlist.approvedLengths?.radius ?? []),
    spacing: new Set(allowlist.approvedLengths?.spacing ?? []),
  };
  for (const rule of allRules) {
    for (const decl of declarations(rule.body)) {
      const group = PROP_TO_GROUP.get(decl.prop);
      if (!group) continue;
      for (const token of new Set(extractLengths(decl.value))) {
        if (approved[group].has(token)) continue;
        fail("unapproved-literal", rule.file, rule.line,
          `${decl.prop}: ${decl.value} — 승인되지 않은 길이 '${token}' (그룹: ${group}). ` +
          `새 값을 쓰려면 scripts/design-tokens-allowlist.json approvedLengths.${group}에 추가하고 PR에서 근거를 밝힐 것.`);
      }
    }
  }

  // --- (c) 역할별 선택 문법 ---
  const selectionOccurrences = new Map(); // key scope|selector -> [{file, line, body}]
  for (const rule of allRules) {
    for (const selector of rule.selectors) {
      if (!isSelectionSelector(selector)) continue;
      // ::before/::after 억제 규칙(display:none 등)은 승자 본체가 따로
      // 있으므로 승자 선언 검사는 건너뛴다. background를 가진 경우는 검사한다.
      const isPseudo = selector.includes("::before") || selector.includes("::after");
      const props = new Set(declarations(rule.body).map((d) => d.prop));
      const hasWinner = [...props].some((p) => WINNER_PROPS.has(p));
      if (!isPseudo && !hasWinner) {
        fail("selection-no-winner", rule.file, rule.line,
          `선택 규칙 '${selector}'에 승자 선언이 없다. background/color/border-color/box-shadow/outline 중 하나로 ` +
          `선택 상태를 눈에 띄게 구분할 것(opacity나 font-weight만으로는 부족).`);
      }
      if (isPseudo && props.has("background") && !hasWinner) {
        fail("selection-no-winner", rule.file, rule.line,
          `선택 ::before/::after 규칙 '${selector}'에 승자 선언이 없다.`);
      }
      const key = `${rule.scopeKey}||${selector}`;
      if (!selectionOccurrences.has(key)) selectionOccurrences.set(key, []);
      selectionOccurrences.get(key).push({ file: rule.file, line: rule.line, body: normalize(rule.body) });
    }
  }
  for (const [key, occurrences] of selectionOccurrences) {
    if (occurrences.length < 2) continue;
    const [scope, selector] = key.split("||");
    const entry = `${selector}${scope ? ` (${scope})` : ""}`;
    const hit = allow(allowlist.duplicateSelectionRules, (e) =>
      e.selector === selector && (e.scope ?? "") === scope, entry);
    if (!hit) {
      const at = occurrences.map((o) => `${o.file}:${o.line}`).join(", ");
      fail("duplicate-selection", occurrences[0].file, occurrences[0].line,
        `선택 규칙 '${selector}'이(가) 동일 스코프${scope ? `(${scope})` : ""}에 ${occurrences.length}번 정의됨: ${at}. ` +
        `승자를 한 곳으로 합치거나, 의도된 오버라이드면 allowlist duplicateSelectionRules에 근거와 함께 추가할 것.`);
    }
  }

  // --- (e) 문서-구현 불일치(팔레트 수) ---
  const tokensText = cssTexts.get("assets/tokens.css");
  const paletteIds = [...new Set([...tokensText.matchAll(/:root\[data-palette="([^"]+)"\]/g)].map((m) => m[1]))].sort();
  const expected = [...EXPECTED_PALETTES].sort();
  if (JSON.stringify(paletteIds) !== JSON.stringify(expected)) {
    fail("palette-mismatch", "assets/tokens.css", 1,
      `팔레트가 ${paletteIds.join(", ") || "(없음)"}이다. 기대값: ${expected.join(", ")}. ` +
      `팔레트를 바꾸려면 이 검사의 EXPECTED_PALETTES와 ui-visibility 테스트, 문서(README/DESIGN_SEED)를 함께 고칠 것.`);
  }
  const seed = readFileSync(join(root, "docs/design/DESIGN_SEED.md"), "utf8");
  const readme = readFileSync(join(root, "README.md"), "utf8");
  if (seed.includes("Four palettes")) {
    fail("doc-mismatch", "docs/design/DESIGN_SEED.md", 1,
      `DESIGN_SEED.md에 "Four palettes"가 남아 있다. 실제 팔레트는 5종이므로 "Five palettes"로 고칠 것.`);
  }
  if (!seed.includes("Five palettes")) {
    fail("doc-mismatch", "docs/design/DESIGN_SEED.md", 1,
      `DESIGN_SEED.md에 "Five palettes" 표기가 없다. 팔레트 수를 문서와 구현이 같이 말하게 할 것.`);
  }
  for (const stale of ["네 테마", "네 가지 테마"]) {
    if (readme.includes(stale)) {
      fail("doc-mismatch", "README.md", 1,
        `README.md에 "${stale}"이 남아 있다. 화면 모양은 5종(그래파이트·미드나이트·스톤·포슬린·에디토리얼)이다.`);
    }
  }
  for (const [id, label] of Object.entries(PALETTE_LABELS)) {
    if (!readme.includes(label)) {
      fail("doc-mismatch", "README.md", 1,
        `README.md에 팔레트 '${label}'(${id})이 언급되지 않았다. 5종을 모두 문서에 둘 것.`);
    }
  }

  return {
    violations,
    grandfathered,
    stats: {
      files: CSS_FILES.length,
      rules: allRules.length,
      definedCustomProperties: definedProps.size,
      palettes: paletteIds,
    },
  };
}

function printUsage() {
  console.log("사용법: node scripts/check-design-tokens.mjs [--root <dir>] [--allowlist <path>]");
}

export function main(argv) {
  let root = resolve(join(fileURLToPath(import.meta.url), "..", ".."));
  let allowlistPath = join(root, "scripts/design-tokens-allowlist.json");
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
  for (const g of result.grandfathered) {
    console.log(`ALLOWLIST [${g.check}] ${g.property ?? g.selector ?? ""} — ${g.reason ?? ""}${g.todo ? ` (TODO: ${g.todo})` : ""}`);
  }
  console.log(
    `디자인 토큰 검사: ${result.stats.rules}개 규칙, 커스텀 속성 ${result.stats.definedCustomProperties}개, ` +
    `팔레트 ${result.stats.palettes.join(", ")} — 위반 ${result.violations.length}건, allowlist 적용 ${result.grandfathered.length}건`,
  );
  if (result.violations.length > 0) {
    console.log("위반을 고치거나, 의도된 예외면 scripts/design-tokens-allowlist.json에 근거와 함께 추가할 것.");
    return 1;
  }
  console.log("디자인 토큰 검사 통과");
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
