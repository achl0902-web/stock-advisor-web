// 브라우저 검사를 돌린다. BROWSER_SHARD=i/n이면 파일을 n묶음으로 나눈 i번째만 돌려 CI에서 동시에 실행한다.
// 묶음은 오래 걸리는 파일부터 가장 가벼운 묶음에 넣어 고르게 나눈다. 모든 파일은 정확히 한 묶음에 들어간다.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// CI WebKit 실측(초). 목록에 없는 파일은 10초로 본다. 틀려도 빠지는 검사는 없고 묶음 길이만 달라진다.
const SECONDS = {
  "continuity": 85, "f2-layout-1": 80, "interactions": 83, "f2-layout-2": 60, "f2-layout-3": 60, "f2-layout-4": 60,
  "production-layout": 65, "f-journeys": 58, "mobile-layout": 52, "f3-mutation": 42, "redteam-new30": 34, "f2-production": 30,
  "optical-craft": 22, "market-heatmap": 17, "date-context": 17, "execution-blocked": 15,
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
