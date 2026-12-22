// オリジナル素材（ID もファイルも全作品で共有。代わりの素材はコードの standIns）の決まりを確かめる（npm test）
import assert from "node:assert/strict";

import {
  assetsInCode,
  countWishes,
  desiredAssets,
  dropMissing,
  dropWish,
  readWishes,
  takeCode,
  unmetWishes,
  usedAssets,
  wishImport,
  wishStandIn,
  wishSwap,
} from "../apps/studio/asset-work.js";
import { OWN_ID_RE, standInKind } from "../apps/studio/library.js";
import {
  absorbAssets,
  commonId,
  foldersOf,
  newOwnId,
  uniqueLabel,
} from "../apps/studio/own-assets.js";
import { buildAssetSyncPrompt, buildPrompt, swapsText } from "../apps/studio/prompts.js";
import {
  ASSET_NAME_RE,
  hideAssets,
  hideImports,
  hideMeta,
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

// ---------------- コードの中の素材（imports と standIns） ----------------
const bare = `/* #GG-NOTES
変更点: imports: ["se-z"] と standIns: { "se-mine-x": "se-y" } の話
*/
GG.defineGame({
  api: 1,
  gameId: "k7q2xm4p",
  controls: "move",
  background: "#fff",

  setup(g) {
    this.x = { imports: ["se-q"], standIns: { "se-mine-q": "se-w" } };
    g.sound.play("se-mine-a");
  },
});
`;
// 書いていなければ空。メモやゲームの中の値は見ない
assert.deepEqual(readAssets(bare), { imports: [], standIns: {} });
assert.deepEqual(readAssets(""), { imports: [], standIns: {} });
const both = { imports: ["se-pop"], standIns: { "se-mine-a": "se-coin" } };
const set = setAssets(bare, both);
assert.deepEqual(readAssets(set), both);
assert.equal(hideAssets(set), bare, "外すと元に戻る");
assert.equal(setAssets(set, {}), set, "同じ値なら変わらない");
assert.ok(
  set.includes(
    '  gameId: "k7q2xm4p",\n  imports: [\n    "se-pop",\n  ],\n  standIns: {\n    "se-mine-a": "se-coin",\n  },\n',
  ),
);
// 取り込んだだけの素材は作品のファイルに入れないが、代わりは入れる
assert.ok(!hideImports(set).includes("se-pop") && hideImports(set).includes('"se-coin"'));
assert.ok(hideImports(set).includes('imports: ["se-q"]'), "ゲームの中の値は残す");
new Function("GG", set)({ defineGame: (d) => assert.equal(d.standIns["se-mine-a"], "se-coin") });
// meta があっても壊さない
const filled = setMetaFields(set, { title: "あ", author: "b", ver: 2 });
assert.deepEqual(readAssets(filled), both);
const again = setAssets(filled, { imports: [] });
assert.equal(readMeta(again).title, "あ");
assert.equal(readMeta(again).ver, 2);
assert.deepEqual(readAssets(again), { ...both, imports: [] });
assert.equal(hideMeta(hideAssets(again)), bare);
// AI の書き方: 場所・コメント・引用符がちがっても読み、決まった場所にそろえる
const messy = `GG.defineGame({
  standIns: { // 代わり
    'se-mine-a': "coin", // 音
    // "se-mine-b": "se-old",
    "icon-mine-c": \`icon-x\`
  },
  api: 1, gameId: "k7q2xm4p",
  imports: [ 'se-x', // 音
    // "se-old",
    "se-y" ],
  // standIns: { "se-mine-z": "se-z" },
  timeLimit: 30,
  setup(g) {},
});`;
const want = {
  imports: ["se-x", "se-y"],
  standIns: { "se-mine-a": "coin", "icon-mine-c": "icon-x" },
};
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
// 色と絵文字も書ける
const looks = { "bg-mine-a": "#7b3fe4", "icon-mine-a": "⭐", "icon-mine-b": "👨‍👩‍👧" };
assert.deepEqual(readAssets(setAssets(bare, { standIns: looks })).standIns, looks);
// gameId を書き忘れたコードを貼り直しても、形は同じになる
const noId = 'GG.defineGame({\n  api: 1,\n  controls: "move",\n\n  setup() {},\n});';
const place = (code) => setMetaFields(setAssets(code, {}), { gameId: "k7q2xm4p", title: "あ" });
const plain = (code) => hideMeta(setMetaFields(hideAssets(code), { gameId: "" }));
assert.equal(plain(place(noId)), plain(setAssets(noId, {})));
assert.match(place(noId), /api: 1,\n {2}gameId: "k7q2xm4p",\n {2}meta: \{/);
// 1行のコードでも動く
const line = setAssets('GG.defineGame({ api: 1, gameId: "k7q2xm4p", timeLimit: 5, setup() {} });', {
  imports: ["se-x"],
});
new Function("GG", line)({ defineGame: (d) => (made = d) });
assert.deepEqual([made.imports, made.standIns, made.timeLimit], [["se-x"], {}, 5]);

// ---------------- AI に伝える文章 ----------------
const assets = { imports: ["se-pop"], standIns: { "se-mine-a": "se-coin" }, fixed: [] };
const [a, b, c] = ["a", "b", "c"].map((x) => ({ id: `se-mine-${x}`, name: `「${x}」` }));
assert.equal(swapsText([]), "");
const swaps = swapsText([
  { from: a, to: b },
  { from: b, to: c },
]);
assert.match(swaps, /"se-mine-a"（「a」） を、使っているところ全部で "se-mine-b"/);
assert.match(swaps, /もう入れ替えてあるものは、そのまま/);
assert.match(swaps, /全部を同時に/);
// 理想の状態を全部書き、いつも全文を出し直してもらう
const sync = buildAssetSyncPrompt(assets, { assetsText: "一覧です", swapsText: swaps });
assert.match(
  sync,
  /imports: \[\n {4}"se-pop",\n {2}\],\n {2}standIns: \{\n {4}"se-mine-a": "se-coin",/,
);
assert.ok(
  sync.includes(swaps) && sync.includes("一覧です") && /今すぐ game.js の全文を/.test(sync),
);
assert.ok(!sync.includes("一緒に頼みたいこと") && !sync.includes("私が選んだので"));
const more = buildAssetSyncPrompt({ ...assets, fixed: ["se-mine-b"] }, { wish: " 敵を増やす " });
assert.ok(more.includes("## 一緒に頼みたいこと\n\n敵を増やす\n"));
assert.match(more, /私が選んだので.*`se-mine-b`/);
const ctx = { values: {}, guide: "", assetsText: "", catalogText: "一覧", code: bare };
const request = buildPrompt("assets", { ...ctx, assets });
assert.ok(request.text.includes('"se-pop",') && !request.problems.length);
// 変更が残っているあいだ、素材に関する依頼は送れない。ほかの依頼は送れる
assert.ok(
  request.text.includes("coin（コイン）"),
  "代わりを名前で頼めるように、内蔵の音の名前も書く",
);
const pending = { ...ctx, assets, assetsPending: true, values: { problem: "x" } };
assert.match(buildPrompt("assets", pending).problems.join(), /ゲームに入ってから送れます/);
const bug = buildPrompt("bug", pending);
assert.ok(!bug.text.includes("standIns") && !bug.problems.length, "ほかの依頼には入れない");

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

// ---------------- 理想の状態とコードを比べる ----------------
const catalog = { assets: [{ id: "se-coin" }, { id: "se-pop" }] };
const make = (plays, extra) =>
  setAssets(
    `GG.defineGame({ api: 1, gameId: "k7q2xm4p", setup(g) { ${plays.map((id) => `g.sound.play("${id}");`).join(" ")} } });`,
    extra,
  );
const at = (plays, extra = {}) => assetsInCode(make(plays, extra), catalog);
const mine = { imports: ["se-pop"], standIns: { "se-mine-a": "se-coin", "se-mine-b": null } };
const code = make(["coin", "se-mine-a"], mine);
assert.deepEqual([...usedAssets(code, catalog).all], ["coin", "se-mine-a"], "代わりは数えない");
const base = assetsInCode(code, catalog);
assert.deepEqual([base.library, base.standIns], [mine.imports, mine.standIns]);
assert.deepEqual(at(["se-coin", "se-mine-z"]).library, ["se-coin"], "使っていれば取り込み済み");
assert.deepEqual(at(["se-mine-z"]).standIns, { "se-mine-z": null });
const none = readWishes();
assert.deepEqual(readWishes({ imports: [], swaps: "x" }), none, "壊れた値は空にする");
const left = (wishes, now = base, before) => unmetWishes(now, wishes, before);
const count = (wishes, now) => countWishes(left(wishes, now));

// コードと同じにする変更は覚えない
assert.equal(count(wishImport(none, "se-pop", true)), 0);
assert.equal(count(wishImport(wishImport(none, "se-coin", true), "se-coin", false)), 0);
assert.equal(count(wishStandIn(none, "se-mine-a", "se-coin")), 0);
assert.equal(count(wishImport(none, "se-pop", false)), 1);
// 取り込むと初期値が入る。代わりも選んだら、合わせて1件
let wish = wishImport(none, "icon-mine-c", true);
assert.equal(desiredAssets(base, wish).standIns["icon-mine-c"], "#000000");
wish = wishStandIn(wish, "icon-mine-c", "⭐");
assert.equal(desiredAssets(base, wish).standIns["icon-mine-c"], "⭐");
assert.equal(count(wish), 1);
assert.equal(
  count(dropWish(wish, "imports", "icon-mine-c")),
  0,
  "取り込まない素材の代わりは忘れる",
);
// 入れ替え: 新しい素材も取り込み、代わりは前の素材から引き継ぐ。選んだ代わりが優先
wish = wishSwap(none, "coin", "se-mine-c");
assert.equal(desiredAssets(base, wish).standIns["se-mine-c"], "coin");
assert.equal(count(wish), 1);
assert.equal(
  desiredAssets(base, wishSwap(none, "se-mine-a", "se-mine-b")).standIns["se-mine-b"],
  "se-coin",
);
assert.equal(
  desiredAssets(base, wishStandIn(wish, "se-mine-c", "hit")).standIns["se-mine-c"],
  "hit",
);
assert.deepEqual(desiredAssets(base, wishSwap(none, "coin", "se-coin")).library, [
  "se-pop",
  "se-coin",
]);
assert.deepEqual(wishSwap(wish, "coin", "se-pop").swaps, { coin: "se-pop" }, "選び直せる");
// ファイルを消した素材についての変更は、なかったことにする
const gone = (id) => id !== "se-mine-c";
for (const w of [wish, wishImport(none, "se-mine-c", true), wishStandIn(none, "se-mine-c", "hit")])
  assert.deepEqual(dropMissing(w, gone), none);
assert.deepEqual(
  dropMissing(wish, () => true),
  wish,
);
// 入れ替えは、もとの素材が残っていれば終わっていない
assert.equal(count(wish, at(["coin", "se-mine-c"])), 1);
assert.equal(count(wish, at(["se-mine-c"])), 0);
assert.equal(count(wish, at(["hit"])), 1, "別の素材になったら、まだ合っていない");
// 取りかえっこは、並びが変わったら終わり
const cross = wishSwap(wishSwap(none, "coin", "hit"), "hit", "coin");
const [ab, ba] = [at(["coin", "hit"]), at(["hit", "coin"])];
assert.equal(count(cross, ab), 2);
assert.equal(countWishes(left(cross, ab, ab)), 2);
assert.equal(countWishes(left(cross, ba, ab)), 0);

// 貼り付けたコード: 合った変更は忘れ、違うものは残す
const take = (plays, extra, wishes, nulls) => takeCode(at(plays, extra), base, wishes, nulls);
const plays = ["coin", "se-mine-a"];
const better = wishStandIn(none, "se-mine-a", "hit");
let got = take(plays, { ...mine, standIns: { ...mine.standIns, "se-mine-a": "hit" } }, better);
assert.deepEqual([got.wishes, got.changed], [none, []]);
got = take(plays, { ...mine, standIns: { ...mine.standIns, "se-mine-a": "jump" } }, better);
assert.deepEqual([got.wishes, got.changed], [better, []], "想定と違う代わりなら、まだ残す");
assert.equal(got.assets.standIns["se-mine-a"], "jump", "コードの代わりは AI の書いたもの");
// 頼んでいないのに変わったら知らせる
got = take(plays, { ...mine, standIns: { "se-mine-a": "jump", "se-mine-b": null } }, none);
assert.deepEqual(got.changed, [{ id: "se-mine-a", from: "se-coin", to: "jump" }]);
// 書き落とした取り込みは補い、使っていないのに増えたものは入れない
got = take(plays, { imports: ["se-coin"], standIns: { "se-mine-x": "coin" } }, none);
assert.deepEqual(got.assets, mine);
assert.deepEqual(got.restored.sort(), ["se-mine-a", "se-mine-b", "se-pop"]);
got = take([...plays, "se-coin", "se-mine-x"], mine, none);
assert.deepEqual(got.assets.imports, ["se-pop", "se-coin"]);
assert.equal(got.assets.standIns["se-mine-x"], null);
assert.deepEqual(got.added, ["se-coin"]);
// AI が imports に内蔵の音・オリジナル素材・ない ID を、standIns にライブラリの素材を書いても、取り込みとして残さない
const slip = { imports: ["coin", "se-mine-a", "se-nothing", "se-pop"] };
slip.standIns = { ...mine.standIns, "se-coin": "jump" };
got = take(plays, slip, none);
assert.deepEqual([got.assets, got.added], [mine, []]);
assert.deepEqual(takeCode(at(plays, mine), at(plays, slip), none).restored, []);
assert.deepEqual(
  assetsInCode(code, { assets: [] }).library,
  ["se-pop"],
  "一覧を読めないときは消さない",
);
// 頼んだ取り込みは、AI が書くまで補わない。やめたものは、AI が消したら戻さない
wish = wishImport(wishImport(none, "se-coin", true), "se-pop", false);
got = take(plays, mine, wish);
assert.deepEqual([got.assets.imports, got.wishes], [["se-pop"], wish]);
got = take(plays, { ...mine, imports: ["se-coin"] }, wish);
assert.deepEqual([got.assets.imports, got.wishes, got.restored], [["se-coin"], none, []]);
// 画像の代わりが null なら、前の代わりのまま
const sky = at([], { standIns: { "bg-mine-a": "#7b3fe4" } });
got = takeCode(at([], { standIns: { "bg-mine-a": "#ffffff" } }), sky, none, ["bg-mine-a"]);
assert.deepEqual([got.assets.standIns["bg-mine-a"], got.kept], ["#7b3fe4", ["bg-mine-a"]]);

console.log("オリジナル素材の決まり: OK");
