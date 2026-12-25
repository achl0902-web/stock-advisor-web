// 최신 커밋과 파일 목록을 함께 묻되, 서로 다른 커밋의 것을 섞지 않는다.
import test from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { Repo, ApiError } = await import("../assets/data.js");

const commit = sha => [{ sha, commit: { committer: { date: "2026-12-25T00:00:00Z" }, message: "m" } }];
const tree = (sha, path, extra) => ({ sha, tree: [{ type: "blob", path, sha: "b", size: 1 }], ...extra });
function open(answers) {
  const repo = new Repo({ owner: "o", repo: "r", token: "t" }), asked = [];
  repo.req = async path => {
    const name = path.includes("/commits") ? "commits" : path.split("/git/trees/")[1].split("?")[0];
    asked.push(name);
    const x = answers[name];
    if (x instanceof Error) throw x;
    return x;
  };
  return { repo, asked };
}

test("같은 커밋이면 두 요청을 함께 보내고 끝난다", async () => {
  const { repo, asked } = open({ commits: commit("new"), HEAD: tree("new", "a.json") });
  assert.equal((await repo.index()).sha, "new");
  assert.deepEqual(asked.sort(), ["HEAD", "commits"]);
  assert.ok(repo.has("a.json"));
});

test("사이에 커밋이 생겼거나 목록만 못 받으면 확인한 커밋의 목록을 쓴다", async () => {
  for (const early of [tree("old", "old.json"), tree("newer", "newer.json"), new ApiError(0, "끊김"), new ApiError(404, "없음"), null]) {
    const { repo } = open({ commits: commit("new"), HEAD: early, new: tree("new", "a.json") });
    await repo.index();
    assert.deepEqual(repo.list(""), ["a.json"]);
  }
});

test("연결 실패와 잘린 목록은 전처럼 오류다", async () => {
  await assert.rejects(open({ commits: new ApiError(401, "토큰"), HEAD: new ApiError(401, "토큰") }).repo.index(), e => e.status === 401);
  await assert.rejects(open({ commits: commit("new"), HEAD: tree("new", "a", { truncated: true }) }).repo.index(), /일부가 생략/);
});
