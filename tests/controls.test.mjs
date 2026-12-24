// 使う操作（controls）の決まりごとのテスト
import assert from "node:assert/strict";

import {
  checkPackage,
  controlIconUrl,
  controlInputs,
  controlItems,
  controlKinds,
  controlsImage,
  titleLayout,
  wrapText,
  controlsProblem,
  controlsText,
  readMeta,
  setControlTexts,
  setMetaFields,
} from "../packages/shared/src/index.ts";
import {
  mergeControlTexts,
  noteEdits,
  readControlTexts,
  setLock,
  textsIn,
} from "../apps/studio/control-texts.ts";

// 上下左右をまとめた move と、左右・上下に分けた move
const together = { click: "選ぶ", move: "移動", space: "ジャンプ" };
assert.deepEqual(controlItems(together), [
  { icon: "move", text: "移動" },
  { icon: "space", text: "ジャンプ" },
  { icon: "click", text: "選ぶ" },
]);
assert.deepEqual([...controlInputs(together)], ["horizontal", "vertical", "space", "click"]);
const apart = { move: { vertical: "↑回転", horizontal: "移動" } };
assert.deepEqual(controlItems(apart), [
  { icon: "horizontal", text: "移動" },
  { icon: "vertical", text: "↑回転" },
]);
assert.deepEqual([...controlInputs({ move: { horizontal: "移動" } })], ["horizontal"]);
assert.equal(controlsText(apart), "左右: 移動、上下: ↑回転");

// 絞り込みの種類: ドラッグもクリックも「マウス」1つ
assert.deepEqual(controlKinds(apart), ["move"]);
assert.deepEqual(controlKinds({ drag: "撃つ", click: "選ぶ", shift: "走る" }), ["shift", "mouse"]);

// 書き方のまちがい
for (const [value, reason] of [
  [null, /読み取れません/],
  ["move", /"move" は使えません/],
  [["move"], /使えません/],
  [{}, /空です/],
  [{ jump: "x" }, /jump は使えません/],
  [{ toString: "x" }, /toString は使えません/],
  [{ space: null }, /space に説明がありません/],
  [{ space: " " }, /space に説明がありません/],
  [{ space: { horizontal: "x" } }, /space に説明がありません/],
  [{ move: {} }, /move が空です/],
  [{ move: { left: "x" } }, /left は使えません/],
  [{ move: { horizontal: "" } }, /horizontal に説明がありません/],
]) {
  assert.match(controlsProblem(value), reason);
  assert.deepEqual(controlItems(value), []);
}

// コードを実行しないで読む
const read = (text) => readMeta(`GG.defineGame({ api: 1, ${text} setup(g) {} });`).controls;
assert.deepEqual(read('controls: { move: "移動", space: "ジャンプ" },'), {
  move: "移動",
  space: "ジャンプ",
});
assert.deepEqual(
  read(`"controls": { // 使う操作 { }
    'move': { horizontal: \`左右 // {1}\`, vertical: "\\"上\\"", }, /* メモ */
    drag: 'it\\'s',
  },`),
  { move: { horizontal: "左右 // {1}", vertical: '"上"' }, drag: "it's" },
);
assert.equal(read('controls: "move",'), "move");
for (const text of ["", "controls: x,", "controls: { move: x },", "controls: { space: null },"])
  assert.equal(read(text), null, text);
assert.equal(read('// controls: { space: "x" }\n'), null);

// アイコンと説明の絵: 記号で壊れず、多くても画面に収まる
const image = controlsImage([{ icon: "space", text: '<b>&"\ud800\u0001' }], 490, 84);
assert.ok(!decodeURIComponent(image.url).includes("<b>"));
assert.ok(decodeURIComponent(image.url).includes("&#60;b&#62;&#38;&#34;"));
const widthOf = (text) => controlsImage([{ icon: "click", text }], 9999, 9999).width;
assert.ok(widthOf("💎") > widthOf("あ")); // 絵文字は広いので、右はしが切れないように
const icons = ["horizontal", "vertical", "space", "shift", "drag", "click"];
const longItems = icons.map((icon) => ({ icon, text: "長い説明を書いたとき" }));
const many = controlsImage(longItems, 490, 216);
assert.ok(many.width <= 490 && many.height <= 216);
assert.match(controlIconUrl("move"), /^data:image\/svg\+xml,/);

// 折り返し: 言葉の途中で切らず、助詞や記号を行の頭に置かない。長すぎる言葉だけは途中で切る
assert.deepEqual(wrapText("落ちてくるりんごを集めよう。", 10, 100), [
  "落ちてくるりんごを",
  "集めよう。",
]);
assert.deepEqual(wrapText("あ\nい", 10, 100), ["あ", "い"]);
for (const line of wrapText("あ".repeat(60), 10, 100)) assert.ok(line.length <= 10);

// タイトル画面: 長い名前は縮み、説明と操作は、多くてもゲーム画面の高さに収まる
const layout = (title, description, controls) =>
  titleLayout({ title, description, controls, hasShot: true });
const one = [{ icon: "space", text: "ジャンプ" }];
assert.equal(layout("りんごキャッチ", "", one).name.size, 88);
assert.ok(layout("とてもとても長い名前のゲーム", "", one).name.size < 88);
assert.equal(layout("あ".repeat(60), "", one).name.size, 56);
assert.equal(layout("a", "ばくだんに注意！", one).description.size, 34);
const full = layout("a", "いろいろな長い説明".repeat(9), longItems);
const half = (full.description.text.split("\n").length * full.description.size * 1.4) / 2;
assert.ok(full.description.y - half >= 185);
assert.ok(full.description.y + half <= full.controls.y);
assert.ok(full.controls.y + full.controls.height <= 547);

// 提出のチェック
const check = (line) => {
  const code = `GG.defineGame({ api: 1, meta: { title: "t" }, ${line} setup(g) {} });`;
  return checkPackage([{ name: "game.js", data: new TextEncoder().encode(code) }]);
};
assert.deepEqual(check('controls: { move: "移動" },').errors, []);
assert.match(check("").errors[0], /controls/);
assert.match(check('controls: "move",').errors[0], /"move"/);

console.log("controls: ok");

// 説明だけを書き換える。コメントや書き方、ゲームの中の同じ言葉はそのまま
{
  const code = `/* #GG-NOTES
メッセージ:
- controls: { space: "メモ" }
*/
GG.defineGame({
  api: 1,
  gameId: "k7q2xm4p",
  // controls: { space: "前" }
  controls: { move: { horizontal: '移動' }, /* "x" */ space: "ジャンプ" }, // 使う操作
  setup(g) { this.controls = { space: "ジャンプ" }; },
});`;
  const edited = code
    .replace("'移動'", '"カゴを\\"動かす\\""')
    .replace('/* "x" */ space: "ジャンプ"', '/* "x" */ space: "はねる"');
  const texts = { horizontal: 'カゴを"動かす"', space: "はねる", click: "ない操作" };
  assert.equal(setControlTexts(code, texts), edited);
  // 作品の情報（meta）があっても、同じところだけが変わる
  const meta = { ver: 2, author: "a", title: "t", slug: "ab", description: "d" };
  assert.equal(setControlTexts(setMetaFields(code, meta), texts), setMetaFields(edited, meta));
  assert.equal(setControlTexts("GG.defineGame({ api: 1 })", texts), "GG.defineGame({ api: 1 })");
}

// 直した説明と、次に AI が書いた説明を合わせる
{
  const game = (controls) => `GG.defineGame({ api: 1, controls: ${controls}, setup() {} });`;
  let code = game('{ space: "ジャンプ" }');
  let saved = {};
  const edit = (texts) => {
    saved = noteEdits(saved, code, texts);
    code = setControlTexts(code, texts);
  };
  const lock = (icon, on) => (saved = setLock(saved, code, icon, on));
  let notices = [];
  const paste = (controls) => {
    ({ code, controlTexts: saved, notices } = mergeControlTexts(game(controls), code, saved));
    return textsIn(code);
  };

  // AI が前と同じ言葉なら、自分の言葉が残る。続けて2回直しても同じ
  edit({ space: "ハイジャンプ" });
  assert.deepEqual(paste('{ space: "ジャンプ" }'), { space: "ハイジャンプ" });
  edit({ space: "大ジャンプ" });
  assert.deepEqual(paste('{ space: "ジャンプ" }'), { space: "大ジャンプ" });
  assert.deepEqual(notices, []);
  // 直したあとのコードを渡した AI が、自分の言葉で返してきても残る
  assert.deepEqual(paste('{ space: "大ジャンプ" }'), { space: "大ジャンプ" });
  assert.deepEqual(saved, {});
  // 違う言葉なら AI の言葉に替わる。覚えるのは直前だけなので、前の言葉に戻っても替わる
  edit({ space: "スーパージャンプ" });
  assert.deepEqual(paste('{ space: "ダッシュ" }'), { space: "ダッシュ" });
  assert.match(notices[0], /「ダッシュ」に変えました（前は「スーパージャンプ」）/);
  edit({ space: "スーパーダッシュ" });
  assert.deepEqual(paste('{ space: "ジャンプ" }'), { space: "ジャンプ" });
  assert.deepEqual(saved, {});
  // 直していない操作は、知らせずに AI の言葉になる。増えた操作も出る
  assert.deepEqual(paste('{ space: "回避", shift: "攻撃" }'), { space: "回避", shift: "攻撃" });
  assert.deepEqual(notices, []);

  // ロックすると、違う言葉でも残る。外しても、次に AI が新しい言葉を書くまでは変わらない
  edit({ space: "よける" });
  lock("space", true);
  assert.deepEqual(paste('{ space: "防御" }'), { space: "よける" });
  assert.match(notices[0], /ロックしているので「よける」のまま/);
  // 同じ言葉のままなら、くり返し知らせない
  paste('{ space: "防御" }');
  assert.deepEqual(notices, []);
  // ロックした操作は、なくなっても覚えている
  assert.deepEqual(paste('{ click: "押す" }'), { click: "押す" });
  assert.deepEqual(paste('{ space: "防御" }'), { space: "よける" });
  lock("space", false);
  assert.deepEqual(paste('{ space: "防御" }'), { space: "よける" });
  // ロックしていなければ、なくなったら忘れる
  paste('{ click: "押す" }');
  assert.deepEqual(saved, {});
  assert.deepEqual(paste('{ space: "防御" }'), { space: "防御" });

  // controls の書きまちがいをはさんでも、自分の言葉は消えない
  edit({ space: "まもる" });
  paste('["space"]');
  paste('["space"]');
  assert.deepEqual(paste('{ space: "防御" }'), { space: "まもる" });

  // 書き出した ZIP から読む
  assert.deepEqual(
    readControlTexts({ space: { ai: "防御", locked: 1 }, up: { ai: "x" }, move: 3 }),
    {
      space: { ai: "防御", locked: false },
    },
  );
  assert.deepEqual(readControlTexts(undefined), {});
}
