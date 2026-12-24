// Code.gs の VERSION の変え忘れを見つけられるか（npm test）
import assert from "node:assert/strict";

import { versionProblem } from "../scripts/gs-version.mjs";

const gs = (version, body = "") => `// 中継\nconst VERSION = "${version}";\n${body}`;

for (const [how, before, after] of [
  ["新しいファイル", null, gs("2026-12-25")],
  ["変えていない", gs("2026-12-25"), gs("2026-12-25")],
  ["版も変えた", gs("2026-12-25"), gs("2026-12-26", "a")],
  ["同じ日の2回目", gs("2026-12-25"), gs("2026-12-25.2", "a")],
  ["同じ日の10回目", gs("2026-12-25.9"), gs("2026-12-25.10", "a")],
  ["はじめて版を付けた", "// 中継", gs("2026-12-25")],
])
  assert.equal(versionProblem(before, after), "", how);

for (const [how, before, after, message] of [
  ["変え忘れ", gs("2026-12-25"), gs("2026-12-25", "a"), /"2026-12-25\.2"/],
  ["同じ日の変え忘れ", gs("2026-12-25.2"), gs("2026-12-25.2", "a"), /"2026-12-25\.3"/],
  ["前の版に戻った", gs("2026-12-25"), gs("2026-12-24", "a"), /新しく/],
  ["版がない", null, "// 中継", /VERSION/],
  ["版を消した", gs("2026-12-25"), "// 中継", /VERSION/],
  ["形が違う", null, gs("12/25"), /VERSION/],
])
  assert.match(versionProblem(before, after), message, how);

console.log("gs-version: ok");
