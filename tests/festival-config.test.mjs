// 文化祭のセット（festival/*.js）の書き間違いを見つける（npm test）
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { festivalProblems, listGameRefs, readFestival } from "../scripts/festival-config.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const refs = listGameRefs(join(root, "games"));
assert.ok(refs.includes("samples/apple-catch"));

// 本物のセットは、全部の年度で正しい
for (const name of readdirSync(join(root, "festival")).filter((f) => f.endsWith(".js"))) {
  const problems = festivalProblems(readFestival(join(root, "festival", name)), refs);
  assert.deepEqual(problems, [], `festival/${name} に問題があります:\n${problems.join("\n")}`);
}

const known = ["samples/apple-catch"];
const check = (config) => festivalProblems(config, known);
assert.deepEqual(check({ sets: [{ name: "A", games: ["samples/apple-catch"] }] }), []);
assert.deepEqual(check({ sets: [{ name: "A", games: ["samples/apple-catch", "samples/aple"] }] }), [
  "セット「A」の 2 本目「samples/aple」が games/ に見つかりません",
]);
// 大文字と小文字の違い（Windows では開けてしまう）も見つける
assert.equal(check({ sets: [{ name: "A", games: ["samples/Apple-Catch"] }] }).length, 1);
assert.equal(check({ sets: [{ name: "A", games: [] }] }).length, 1);
assert.equal(check({ sets: [{ games: ["samples/apple-catch"] }] }).length, 1);
assert.equal(check({ sets: [] }).length, 1);
assert.equal(check(null).length, 1);

console.log("festival-config: ok");
