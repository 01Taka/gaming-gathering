// 自動でマージしてよい提出かの判断（npm test）
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { festivalRefs, manualReason, moveReason } from "../scripts/auto-merge.mjs";

const memberId = "2026-maple-otter";
const gameId = "k7q2xm4p";
const dir = `games/2026/${memberId}/cat-${gameId}`;
const renamed = `games/2026/${memberId}/cat-fish-${gameId}`;
const reason = (files, refs = []) => manualReason({ files, memberId, gameId, refs });
const file = (filename, previous_filename) => ({ filename, previous_filename });

assert.equal(reason([file(`${dir}/game.js`), file(`${dir}/cover.jpg`)]), "");
assert.equal(reason([file(`${dir}/game.js`), file(`${renamed}/favorite`, `${dir}/favorite`)]), "");
// 安全な名前が変わったとき
assert.equal(reason([file(`${renamed}/game.js`, `${dir}/game.js`)]), "");
assert.ok(reason([]));
// ほかの人・ほかの作品・ほかのファイルが変わるもの
for (const other of [
  `games/2026/2026-kind-gull/cat-${gameId}/game.js`,
  `games/2026/${memberId}/cat-a1b2c3d4/game.js`,
  `${dir}/other.js`,
  ".github/workflows/check.yml",
]) {
  assert.ok(reason([file(`${dir}/game.js`), file(other)]), other);
  assert.ok(reason([file(`${dir}/game.js`, other)]), other);
}
// 文化祭のセットに入っている作品
assert.match(reason([file(`${dir}/game.js`)], [`2026/${memberId}/cat-${gameId}`]), /文化祭/);
assert.match(reason([file(`${renamed}/game.js`)], [`2025/${memberId}/cat-${gameId}`]), /文化祭/);
assert.equal(reason([file(`${dir}/game.js`)], ["samples/apple-catch"]), "");

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
assert.ok(festivalRefs(root).includes("samples/apple-catch"));

// 作品の移動: 確かめることがなければ、人を待たない
const tmp = mkdtempSync(join(tmpdir(), "gg-move-"));
try {
  mkdirSync(join(tmp, dir), { recursive: true });
  mkdirSync(join(tmp, "festival"));
  const put = (path, text = "") => writeFileSync(join(tmp, path), text);
  for (const f of ["game.js", "cover.jpg", "favorite"]) put(`${dir}/${f}`);
  const move = (o) => moveReason(tmp, { folder: dir, pending: false, exists: false, ...o });
  assert.equal(move(), "");
  assert.match(move({ pending: true }), /まだ載っていない提出/);
  assert.match(move({ exists: true }), /同じ作品/);
  // 前の年度のセットでも確かめる
  put("festival/2020.js", `GG_FESTIVAL({ sets: [{ games: ["${dir.replace("games/", "")}"] }] });`);
  put("festival/2027.js", "GG_FESTIVAL({ sets: [] });");
  assert.match(move(), /文化祭/);
  put("festival/2020.js");
  put(`${dir}/other.js`);
  assert.match(move(), /ふつうの作品にはないファイル/);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log("auto-merge: ok");
