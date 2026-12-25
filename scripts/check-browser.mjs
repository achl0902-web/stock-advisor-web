// 브라우저 검사를 돌린다. BROWSER_SHARD=i/n이면 파일을 n묶음으로 나눈 i번째만 돌려 CI에서 동시에 실행한다.
// 묶음은 오래 걸리는 파일부터 가장 가벼운 묶음에 넣어 고르게 나눈다. 모든 파일은 정확히 한 묶음에 들어간다.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// CI WebKit 실측(초). 목록에 없는 파일은 10초로 본다. 틀려도 빠지는 검사는 없고 묶음 길이만 달라진다.
const SECONDS = {
  "continuity": 80, "interactions": 70, "f-journeys": 55, "f3-mutation": 50, "production-layout": 50,
  "f2-layout-1": 48, "f2-layout-2": 48, "f2-layout-3": 48, "f2-layout-4": 48, "f2-layout-5": 48, "f2-layout-6": 48,
  "mobile-layout": 38, "redteam-new30": 36, "f2-production": 26, "execution-blocked": 25, "optical-craft": 21,
  "asset-gestures": 18, "date-context": 17, "market-heatmap": 16, "f-release": 14, "asset-basis": 14, "flow-motion": 14,
};
const weight = (file) => SECONDS[file.replace(".test.mjs", "")] ?? 10;

export function shardFiles(files, shard, total) {
  if (!(Number.isInteger(shard) && Number.isInteger(total) && shard >= 1 && shard <= total)) throw new Error("BROWSER_SHARD는 1/4 같은 꼴이어야 한다");
  const bins = Array.from({ length: total }, () => ({ load: 0, files: [] }));
  for (const file of [...files].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : 1))) {
    const bin = bins.reduce((min, b) => (b.load < min.load ? b : min));
    bin.load += weight(file);
    bin.files.push(file);
  }
  return bins[shard - 1].files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = readdirSync("test-browser").filter((name) => name.endsWith(".test.mjs"));
  const [shard, total] = (process.env.BROWSER_SHARD || "1/1").split("/").map(Number);
  const files = shardFiles(all, shard, total);
  if (!files.length) throw new Error("돌릴 브라우저 검사가 없다");
  console.log(`브라우저 검사 ${files.length}/${all.length}개 파일: ${files.join(", ")}`);
  process.exit(spawnSync(process.execPath, ["--test", ...files.map((name) => "test-browser/" + name)], { stdio: "inherit" }).status ?? 1);
}
