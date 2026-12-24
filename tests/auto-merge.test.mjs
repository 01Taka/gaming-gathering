// 自動でマージしてよい提出かの判断（npm test）
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { festivalRefs, manualReason } from "../scripts/auto-merge.mjs";

const memberId = "2026-maple-otter";
const gameId = "k7q2xm4p";
const dir = `games/2026/${memberId}/${gameId}-cat`;
const reason = (files, refs = []) => manualReason({ files, memberId, gameId, refs });
const file = (filename, previous_filename) => ({ filename, previous_filename });

assert.equal(reason([file(`${dir}/game.js`), file(`${dir}/cover.jpg`)]), "");
assert.equal(reason([file(`${dir}/game.js`), file(`${dir}-b/favorite`, `${dir}/favorite`)]), "");
// 安全な名前が変わったとき
assert.equal(reason([file(`${dir}-fish/game.js`, `${dir}/game.js`)]), "");
assert.ok(reason([]));
// ほかの人・ほかの作品・ほかのファイルが変わるもの
for (const other of [
  `games/2026/2026-kind-gull/${gameId}-cat/game.js`,
  `games/2026/${memberId}/a1b2c3d4-cat/game.js`,
  `${dir}/other.js`,
  ".github/workflows/check.yml",
]) {
  assert.ok(reason([file(`${dir}/game.js`), file(other)]), other);
  assert.ok(reason([file(`${dir}/game.js`, other)]), other);
}
// 文化祭のセットに入っている作品
assert.match(reason([file(`${dir}/game.js`)], [`2026/${memberId}/${gameId}-cat`]), /文化祭/);
assert.match(reason([file(`${dir}-b/game.js`)], [`2025/${memberId}/${gameId}-cat`]), /文化祭/);
assert.equal(reason([file(`${dir}/game.js`)], ["samples/apple-catch"]), "");

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
assert.ok(festivalRefs(root).includes("samples/apple-catch"));
console.log("auto-merge: ok");
