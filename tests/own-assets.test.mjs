// オリジナル素材（ID もファイルも全作品で共有。代わりの素材はコードの standIns）の決まりを確かめる（npm test）
import assert from "node:assert/strict";

import { OWN_ID_RE } from "../apps/studio/library.js";
import {
  absorbAssets,
  commonId,
  foldersOf,
  newOwnId,
  uniqueLabel,
} from "../apps/studio/own-assets.js";
import { assetJobsText, buildAssetSyncPrompt, buildPrompt } from "../apps/studio/prompts.js";
import {
  ASSET_NAME_RE,
  hideAssets,
  hideMeta,
  mergeStandIns,
  readAssets,
  readMeta,
  setAssets,
  setMetaFields,
} from "../apps/studio/rules.js";

let n = 0;
const makeId = (genre) => `${genre}-mine-n${++n}`;
const file = (label, body, extra = {}) => ({
  name: "sound001",
  label,
  ext: "mp3",
  size: body.length,
  dataUrl: `data:audio/mpeg;base64,${body}`,
  genre: "se",
  ...extra,
});

// ID はコードにもバックアップ ZIP のファイル名にも使える
for (const genre of ["se", "bgm", "icon", "bg"]) {
  assert.match(newOwnId(genre), new RegExp(`^${genre}-mine-[a-z2-9]{6}$`));
  assert.match(newOwnId(genre), OWN_ID_RE);
  assert.match(newOwnId(genre), ASSET_NAME_RE);
}
// 前の形の ID は、何度直しても同じ ID になる
assert.equal(commonId({ id: "omabc123", genre: "se" }), "se-mine-omabc123");
assert.equal(commonId({ id: "se-mine-omabc123", genre: "se" }), "se-mine-omabc123");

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

// ZIP の読み込み: ID は変えない。もうある ID は増やさない。使えない種類は飛ばす
const shared = [{ id: "se-mine-aaa", label: "ジャンプ" }];
const read = absorbAssets(
  [
    file("ジャンプ", "AAAA", { name: "se-mine-aaa" }),
    file("ジャンプ", "BBBB", { name: "se-mine-bbb", folder: "敵" }),
    file("だめ", "DDDD", { name: "se-mine-ddd", ext: "exe" }),
    file("名前だけ", "CCCC"),
  ],
  shared,
  makeId,
);
assert.deepEqual(
  read.map((a) => [a.id, a.label, a.folder]),
  [
    ["se-mine-bbb", "ジャンプ 2", "敵"],
    ["se-mine-n1", "名前だけ", ""],
  ],
);

// ---------------- コードの中の割り当て（assetVer と standIns） ----------------
const bare = `/* #GG-NOTES
変更点: assetVer: 9 と standIns: { "se-mine-x": "se-y" } の話
*/
GG.defineGame({
  api: 1,
  gameId: "k7q2xm4p",
  controls: "move",
  background: "#fff",

  setup(g) {
    this.x = { standIns: { "se-mine-q": "se-w" } };
    g.sound.play("se-mine-a");
  },
});
`;
// 書いていなければ、まだ手で変えていない（1）。メモやゲームの中の値は見ない
assert.deepEqual(readAssets(bare), { ver: 1, standIns: {} });
assert.deepEqual(readAssets(""), { ver: 1, standIns: {} });
const set = setAssets(bare, { ver: 3, standIns: { "se-mine-a": "se-coin" } });
assert.deepEqual(readAssets(set), { ver: 3, standIns: { "se-mine-a": "se-coin" } });
assert.equal(hideAssets(set), bare, "外すと元に戻る");
assert.equal(setAssets(set, {}), set, "同じ値なら変わらない");
assert.ok(
  set.includes(
    '  gameId: "k7q2xm4p",\n  assetVer: 3,\n  standIns: {\n    "se-mine-a": "se-coin",\n  },\n',
  ),
);
new Function("GG", set)({ defineGame: (d) => assert.equal(d.standIns["se-mine-a"], "se-coin") });
// meta があっても壊さない
const filled = setMetaFields(set, { title: "あ", author: "b", ver: 2 });
assert.deepEqual(readAssets(filled), readAssets(set));
const again = setAssets(filled, { ver: 4 });
assert.equal(readMeta(again).title, "あ");
assert.equal(readMeta(again).ver, 2);
assert.deepEqual(readAssets(again), { ver: 4, standIns: { "se-mine-a": "se-coin" } });
assert.equal(hideMeta(hideAssets(again)), bare);
// AI の書き方: 場所・コメント・引用符がちがっても読み、決まった場所にそろえる
const messy = `GG.defineGame({
  standIns: { // 代わり
    'se-mine-a': "coin", // 音
    // "se-mine-b": "se-old",
    "icon-mine-c": \`icon-x\`
  },
  api: 1, gameId: "k7q2xm4p",
  assetVer: 2, // そのまま
  // standIns: { "se-mine-z": "se-z" },
  timeLimit: 30,
  setup(g) {},
});`;
const want = { ver: 2, standIns: { "se-mine-a": "coin", "icon-mine-c": "icon-x" } };
assert.deepEqual(readAssets(messy), want);
const tidy = setMetaFields(setAssets(messy, {}), { gameId: "m3q2xm4p", title: "い" });
assert.deepEqual(readAssets(tidy), want);
let made;
new Function("GG", tidy)({ defineGame: (d) => (made = d) });
assert.deepEqual([made.gameId, made.meta.title, made.timeLimit], ["m3q2xm4p", "い", 30]);
assert.deepEqual(made.standIns, want.standIns);
// 代わりがまだない素材は null。空文字や undefined でも、null にそろえる
const empty = setAssets(bare, { standIns: { "se-mine-a": null, "se-mine-b": "se-coin" } });
assert.match(empty, /"se-mine-a": null,\n {4}"se-mine-b": "se-coin",/);
assert.deepEqual(readAssets(empty).standIns, { "se-mine-a": null, "se-mine-b": "se-coin" });
assert.equal(hideAssets(empty), bare);
assert.deepEqual(
  readAssets(empty.replace("null", '""').replace('"se-coin"', "undefined")).standIns,
  { "se-mine-a": null, "se-mine-b": null },
);
// 貼り付けたコード: 値は貼り付けたほう、キー（取り込み）は今のほう
assert.deepEqual(
  mergeStandIns(
    { "se-mine-a": "se-new", "se-mine-x": "se-x", "se-mine-u": "se-u" },
    { "se-mine-a": "se-old", "se-mine-b": null },
    ["se-mine-u", "se-mine-v"],
  ),
  {
    standIns: { "se-mine-a": "se-new", "se-mine-b": null, "se-mine-u": "se-u", "se-mine-v": null },
    restored: ["se-mine-b"],
  },
);
// gameId を書き忘れたコードを貼り直しても、形は同じになる
const noId = 'GG.defineGame({\n  api: 1,\n  controls: "move",\n\n  setup() {},\n});';
const place = (code) => setMetaFields(setAssets(code, {}), { gameId: "k7q2xm4p", title: "あ" });
const plain = (code) => hideMeta(setMetaFields(hideAssets(code), { gameId: "" }));
assert.equal(plain(place(noId)), plain(setAssets(noId, {})));
assert.match(place(noId), /api: 1,\n {2}gameId: "k7q2xm4p",\n {2}meta: \{/);
// 1行のコードでも動く
const line = setAssets('GG.defineGame({ api: 1, gameId: "k7q2xm4p", timeLimit: 5, setup() {} });', {
  ver: 2,
});
new Function("GG", line)({ defineGame: (d) => (made = d) });
assert.deepEqual([made.assetVer, made.standIns, made.timeLimit], [2, {}, 5]);

// ---------------- AI に伝える文章 ----------------
const assets = { ver: 3, standIns: { "se-mine-a": "se-coin" } };
const blocked = buildAssetSyncPrompt(assets, { blocked: true });
assert.match(blocked, /assetVer: 3,\n {2}standIns: \{\n {4}"se-mine-a": "se-coin",/);
assert.match(blocked, /全文を/);
assert.match(buildAssetSyncPrompt(assets), /「わかりました」とだけ/);
const ctx = { values: {}, guide: "", assetsText: "", catalogText: "一覧", code: bare, assets };
assert.match(buildPrompt("assets", ctx).text, /assetVer: 3,/);
const bug = buildPrompt("bug", { ...ctx, values: { problem: "x" } }).text;
assert.ok(!bug.includes("assetVer"), "ほかの依頼には入れない");

// 確定した変更は、1つの文章にまとめる
const [a, b, c] = ["a", "b", "c"].map((x) => ({ id: `se-mine-${x}`, name: `「${x}」` }));
assert.equal(assetJobsText([]), "");
const jobsText = assetJobsText([
  { to: a, where: "ジャンプしたとき" },
  { from: a, to: b, where: "" },
  { from: b, to: c, where: "ボスのとき" },
]);
assert.match(jobsText, /新しく使う: "se-mine-a"（「a」） を、次の場面で使う: ジャンプしたとき/);
assert.match(jobsText, /"se-mine-a"（「a」） を、使っているところ全部で "se-mine-b"/);
assert.match(jobsText, /次の場面だけ（ほかの場面はそのまま）: ボスのとき/);
assert.match(jobsText, /全部を同時に/);
const sync = buildAssetSyncPrompt(assets, { jobsText });
assert.ok(sync.includes(jobsText) && sync.includes("全文を") && !sync.includes("わかりました"));
assert.ok(buildAssetSyncPrompt(assets, { jobsText, blocked: true }).includes(jobsText));
assert.ok(buildPrompt("assets", { ...ctx, jobsText }).text.includes(jobsText));

console.log("オリジナル素材の決まり: OK");
