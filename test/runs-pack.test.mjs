// 묶음 파일(reports/runs_pack.json)은 sha가 같은 판단에만 쓰이고, 없거나 뒤처지거나 깨지면 원본을 읽는다.
import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage ??= { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const { Repo } = await import("../assets/data.js");
const { loadRun } = await import("../assets/store.js");

const ID = "20261201-1000-QLD";
const originals = {
  "brief-sha": { meta: { symbol: "QLD", market: "US", currency: "USD", collected_at: "2026-12-01T10:00:00+09:00" }, quote: { price: 80, asof: "2026-12-01T09:59:00+09:00" } },
  "dec-sha": { decision: "hold", confidence: 0.6, rationale: "첫 문장이다. 둘째 문장이다. 셋째 문장이다." },
  "plan-sha": { price_now: 80, orders: [] },
};
const picked = {
  "brief-sha~brief2": { meta: originals["brief-sha"].meta, price: 80, quote_at: "2026-12-01T09:59:00+09:00", fx: null, executionBlocked: null },
  "dec-sha~dec1": { decision: "hold", confidence: 0.6, gist: "첫 문장이다. 둘째 문장이다." },
  "plan-sha": originals["plan-sha"],
};
async function read(pack) {
  store.clear();
  const repo = new Repo({ owner: "o", repo: "r", token: "t" }), asked = [];
  for (const [name, sha] of [["brief", "brief-sha"], ["final_decision", "dec-sha"], ["plan", "plan-sha"]]) repo.files.set(`runs/${ID}/${name}.json`, { sha });
  if (pack !== undefined) repo.files.set("reports/runs_pack.json", { sha: "pack-sha" });
  repo.blob = async sha => {
    asked.push(sha);
    if (sha !== "pack-sha") return JSON.stringify(originals[sha]);
    if (pack instanceof Error) throw pack;
    return typeof pack === "string" ? pack : JSON.stringify(pack);
  };
  await repo.usePack("reports/runs_pack.json");
  return { run: await loadRun(repo, ID), asked, repo };
}

test("묶음이 있으면 판단 파일을 따로 요청하지 않고 결과가 같다", async () => {
  const direct = await read(undefined), packed = await read({ schema: 1, items: picked });
  assert.deepEqual(direct.asked.sort(), ["brief-sha", "dec-sha", "plan-sha"]);
  assert.deepEqual(packed.asked, ["pack-sha"]);
  assert.equal(JSON.stringify(packed.run), JSON.stringify(direct.run));
});

test("바뀐 파일은 묶음의 옛 내용을 쓰지 않는다", async () => {
  const { "dec-sha~dec1": old, ...rest } = picked;
  const { run, asked } = await read({ schema: 1, items: { ...rest, "old-sha~dec1": { ...old, decision: "buy" } } });
  assert.deepEqual(asked.sort(), ["dec-sha", "pack-sha"]);
  assert.equal(run.dec.decision, "hold");
});

test("묶음이 깨졌거나 못 읽거나 형식이 다르면 원본으로 연다", async () => {
  for (const bad of ["{", "null", { schema: 2, items: picked }, { schema: 1 }, new Error("끊김")]) {
    const { run } = await read(bad);
    assert.equal(run.dec.decision, "hold");
    assert.equal(run.price, 80);
  }
});

test("받은 값을 화면이 고쳐도 묶음은 그대로다", async () => {
  const { run, repo } = await read({ schema: 1, items: picked });
  run.plan.orders.push("x");
  assert.deepEqual((await loadRun(repo, ID)).plan.orders, []);
});
