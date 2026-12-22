// オリジナル素材（全作品で共有、割り当ては作品ごと）の決まりを確かめる（npm test）
import assert from "node:assert/strict";

import {
  absorbAssets,
  assignOwn,
  foldersOf,
  migrateProjects,
  newOwnId,
  slotOf,
  uniqueLabel,
} from "../apps/studio/own-assets.js";
import { ASSET_NAME_RE } from "../apps/studio/rules.js";

let n = 0;
const makeId = () => `o${++n}`;
const file = (label, body, extra = {}) => ({
  name: "sound001",
  label,
  ext: "mp3",
  size: body.length,
  dataUrl: `data:audio/mpeg;base64,${body}`,
  genre: "se",
  ...extra,
});

// ID はバックアップ ZIP のファイル名に使える
assert.match(newOwnId(), ASSET_NAME_RE);

// 1つの素材ID に1つ、1つの素材は1つの素材ID にだけ
const own = { "se-coin": "a", "se-mine-1": "b" };
assert.deepEqual(assignOwn(own, "c", "se-coin"), { "se-coin": "c", "se-mine-1": "b" });
assert.deepEqual(assignOwn(own, "c", "se-coin", "se-mine-2"), {
  "se-coin": "c",
  "se-mine-1": "b",
  "se-mine-2": "a",
});
// 割り当てを変えると、前の ID は空く。入れ替えもできる
assert.deepEqual(assignOwn(own, "a", "se-mine-2"), { "se-mine-1": "b", "se-mine-2": "a" });
assert.deepEqual(assignOwn(own, "a", "se-mine-1", "se-coin"), { "se-coin": "b", "se-mine-1": "a" });
assert.deepEqual(own, { "se-coin": "a", "se-mine-1": "b" }, "元の対応表は変えない");
assert.equal(slotOf(own, "b"), "se-mine-1");
assert.equal(slotOf(own, "x"), "");

// 名前
assert.equal(uniqueLabel("ジャンプ", []), "ジャンプ");
assert.equal(
  uniqueLabel("ジャンプ", [{ label: "ジャンプ" }, { label: "ジャンプ 2" }]),
  "ジャンプ 3",
);
assert.equal(uniqueLabel("あ".repeat(40), [{ label: "あ".repeat(30) }]).length, 30);

// フォルダはジャンルごと
assert.deepEqual(
  foldersOf(
    [
      { genre: "se", folder: "敵" },
      { genre: "se", folder: "敵" },
      { genre: "se", folder: "" },
      { genre: "bg", folder: "空" },
    ],
    "se",
  ),
  ["敵"],
);

// 前の版の作品からの引っ越し: 同じファイルは1つになり、割り当ては変わらない
const projects = [
  {
    key: "p1",
    code: "x",
    updatedAt: 5,
    assetSeq: { sound: 2 },
    assets: [
      file("ジャンプ", "AAAA", { fallback: "se-coin" }),
      file("爆発", "BBBB", { fallback: "se-mine-1", sheet: { dataUrl: "…" } }),
    ],
  },
  {
    key: "p2",
    assets: [
      file("とぶ", "AAAA", { fallback: "se-mine-1" }),
      file("とぶ2", "AAAA", { fallback: "se-mine-2" }), // 同じファイルを2か所で使っている
      file("使わない", "CCCC"),
    ],
  },
  { key: "p3", own: { "se-coin": "zzz" } }, // もう新しい形
];
const moved = migrateProjects(projects, [], makeId);
assert.deepEqual(
  moved.added.map((a) => [a.id, a.label]),
  [
    ["o1", "ジャンプ"],
    ["o2", "爆発"],
    ["o3", "とぶ2"],
    ["o4", "使わない"],
  ],
);
assert.ok(moved.added.every((a) => !("sheet" in a) && a.folder === ""));
assert.deepEqual(moved.projects, [
  { key: "p1", code: "x", updatedAt: 5, own: { "se-coin": "o1", "se-mine-1": "o2" } },
  { key: "p2", own: { "se-mine-1": "o1", "se-mine-2": "o3" } },
]);
// 2回動かしても何も起きない
assert.deepEqual(migrateProjects(moved.projects, moved.added, makeId), { projects: [], added: [] });

// ZIP の読み込み: もうある素材は増やさない。使えない種類は飛ばす
const again = absorbAssets(
  [
    file("べつの名前", "BBBB", { fallback: "se-hit", folder: "敵" }),
    file("だめ", "DDDD", { ext: "exe" }),
  ],
  moved.added,
  makeId,
);
assert.deepEqual(again, { own: { "se-hit": "o2" }, added: [] });

console.log("オリジナル素材の決まり: OK");
