// オリジナル素材（ID もファイルも全作品で共有。代わりの素材はコードの standIns）の決まりを確かめる（npm test）
import assert from "node:assert/strict";

import {
  addImport,
  addSwap,
  changesOf,
  confirmedAssets,
  mergeSwaps,
  removeImport,
  undoneSwaps,
  usedAssets,
  withSwaps,
} from "../apps/studio/asset-work.js";
import { OWN_ID_RE, standInKind } from "../apps/studio/library.js";
import {
  absorbAssets,
  commonId,
  foldersOf,
  newOwnId,
  uniqueLabel,
} from "../apps/studio/own-assets.js";
import {
  assetChangesText,
  buildAssetSyncPrompt,
  buildPrompt,
  swapsText,
} from "../apps/studio/prompts.js";
import {
  ASSET_NAME_RE,
  hideAssets,
  hideMeta,
  mergeStandIns,
  nullImagesIn,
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
// 音の null は無音。空文字や undefined でも、null にそろえる
const empty = setAssets(bare, { standIns: { "se-mine-a": null, "se-mine-b": "se-coin" } });
assert.match(empty, /"se-mine-a": null,\n {4}"se-mine-b": "se-coin",/);
assert.deepEqual(readAssets(empty).standIns, { "se-mine-a": null, "se-mine-b": "se-coin" });
assert.equal(hideAssets(empty), bare);
assert.deepEqual(
  readAssets(empty.replace("null", '""').replace('"se-coin"', "undefined")).standIns,
  { "se-mine-a": null, "se-mine-b": null },
);
// 画像に null は使えない。初期値の色として読み、書き直すと色が入る
const nulls = 'standIns: { "bg-mine-a": null, "icon-mine-a": "", "se-mine-a": null },';
const nullCode = bare.replace("  api: 1,", `  api: 1, ${nulls}`);
const filledIn = { "bg-mine-a": "#ffffff", "icon-mine-a": "#000000", "se-mine-a": null };
assert.deepEqual(readAssets(nullCode).standIns, filledIn);
assert.deepEqual(nullImagesIn(nullCode), ["bg-mine-a", "icon-mine-a"]);
assert.deepEqual(nullImagesIn(setAssets(nullCode, {})), []);
assert.deepEqual(
  mergeStandIns({}, {}, ["bg-mine-a", "icon-mine-a", "se-mine-a"]).standIns,
  filledIn,
);
// 色と絵文字も書ける
const looks = { "bg-mine-a": "#7b3fe4", "icon-mine-a": "⭐", "icon-mine-b": "👨‍👩‍👧" };
assert.deepEqual(readAssets(setAssets(bare, { standIns: looks })).standIns, looks);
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

// 取り込みの変更と入れ替えは、1つの文章にまとめる
const [a, b, c] = ["a", "b", "c"].map((x) => ({ id: `se-mine-${x}`, name: `「${x}」` }));
assert.equal(assetChangesText({ added: [], removed: [] }), "");
const changesText = assetChangesText({ added: [a], removed: [b] });
assert.match(changesText, /新しく使えるようになった: "se-mine-a"（「a」）/);
assert.match(changesText, /使わないことにした: "se-mine-b"（「b」）/);
assert.equal(swapsText([]), "");
const swaps = swapsText([
  { from: a, to: b, where: "" },
  { from: b, to: c, where: "ボスのとき" },
]);
assert.match(swaps, /"se-mine-a"（「a」） を、使っているところ全部で "se-mine-b"/);
assert.match(swaps, /次の場面だけ（ほかの場面はそのまま）: ボスのとき/);
assert.match(swaps, /全部を同時に/);
const told = buildAssetSyncPrompt(assets, { changesText });
assert.ok(told.includes(changesText) && told.includes("「わかりました」とだけ"));
const sync = buildAssetSyncPrompt(assets, { changesText, swapsText: swaps });
assert.ok(sync.includes(swaps) && sync.includes("全文を") && !sync.includes("わかりました"));
assert.ok(buildAssetSyncPrompt(assets, { swapsText: swaps, blocked: true }).includes(swaps));
assert.ok(buildPrompt("assets", { ...ctx, swapsText: swaps }).text.includes(swaps));

// ---------------- 代わりに書ける値 ----------------
const find = (id) => ({ "se-coin": { genre: "se" }, "icon-x": { genre: "icon" } })[id];
for (const [genre, value, kind] of [
  ["se", "se-coin", "library"],
  ["se", "coin", "builtin"],
  ["se", "icon-x", ""],
  ["se", "#fff", ""],
  ["bgm", "coin", ""],
  ["bg", "#7b3fe4", "color"],
  ["bg", "#fff", "color"],
  ["bg", "⭐", ""],
  ["bg", "purple", ""],
  ["icon", "#000000", "color"],
  ["icon", "⭐", "emoji"],
  ["icon", "1️⃣", "emoji"],
  ["icon", "🇯🇵", "emoji"],
  ["icon", "敵", ""],
  ["icon", "icon-x", "library"],
  ["icon", null, ""],
])
  assert.equal(standInKind(genre, value, find), kind, `${genre} ${value}`);

// ---------------- 変更をためる計算 ----------------
const catalog = { assets: [{ id: "se-coin" }, { id: "se-pop" }] };
const code = setAssets(
  `GG.defineGame({ api: 1, gameId: "k7q2xm4p", setup(g) { g.sound.play("coin"); g.sound.play("se-mine-a"); } });`,
  { standIns: { "se-mine-a": "se-coin", "se-mine-b": null } },
);
assert.deepEqual([...usedAssets(code, catalog).all], ["coin", "se-mine-a"], "代わりは数えない");
const base = confirmedAssets({ code, library: ["se-pop"] }, catalog);
assert.deepEqual(base, {
  library: ["se-pop"],
  standIns: { "se-mine-a": "se-coin", "se-mine-b": null },
  swaps: [],
});
const count = (state) => changesOf(base, state).count;
assert.equal(count(addImport(base, "se-pop")), 0);
assert.equal(count(removeImport(addImport(base, "se-coin"), "se-coin")), 0, "戻せば変更なし");
assert.deepEqual(changesOf(base, removeImport(base, "se-pop")).removed, ["se-pop"]);
assert.equal(addImport(base, "coin"), base, "内蔵の音は取り込まない");
// 入れ替え: 新しい素材は自動で取り込み、代わりは前の素材から引き継ぐ
const swap = (from, to, where = "") => ({ from, to, where });
let state = addSwap(base, swap("coin", "se-mine-c"));
assert.equal(withSwaps(state).standIns["se-mine-c"], "coin");
assert.equal(count(state), 1);
assert.equal(count({ ...state, swaps: [] }), 0, "入れ替えをやめれば、取り込みもなくなる");
assert.equal(addSwap(base, swap("se-mine-a", "se-mine-b")).standIns["se-mine-b"], "se-coin");
assert.deepEqual(withSwaps(addSwap(base, swap("coin", "se-coin"))).library, ["se-pop", "se-coin"]);
assert.equal(addImport(base, "icon-mine-a").standIns["icon-mine-a"], "#000000");
const twoIcons = addImport(addImport(base, "icon-mine-a"), "icon-mine-b");
twoIcons.standIns["icon-mine-a"] = "⭐";
assert.equal(
  addSwap(twoIcons, swap("icon-mine-a", "icon-mine-b")).standIns["icon-mine-b"],
  "⭐",
  "初期値のままなら引き継ぐ",
);
// 同じ素材の入れ替えは、場面が違えば両方できる。両立しなければあとのほう
state = addSwap(addSwap(base, swap("coin", "se-pop", "ゴール")), swap("coin", "se-coin", "敵"));
assert.equal(state.swaps.length, 2);
assert.deepEqual(addSwap(state, swap("coin", "se-mine-a")).swaps, [swap("coin", "se-mine-a")]);
// 確定: まだコードに入っていない前の入れ替えも残す
assert.equal(mergeSwaps([swap("se-mine-a", "se-pop")], state).length, 3);
assert.equal(mergeSwaps([swap("coin", "se-mine-z")], base).length, 0, "外した素材の分は落とす");
// 貼り付けたコードに入っているか
const undone = (list) => undoneSwaps(list, code, catalog).length;
assert.equal(undone([swap("coin", "se-pop")]), 1);
assert.equal(undone([swap("coin", "se-mine-a", "ゴール")]), 0);
assert.equal(undone([swap("coin", "se-mine-a")]), 1, "元の素材が残っている");
assert.equal(undone([swap("coin", "se-mine-a"), swap("se-mine-a", "coin")]), 0, "取りかえっこ");

console.log("オリジナル素材の決まり: OK");
