// 作品ID・安全な名前・コードへの書き戻しの決まりを確かめる（npm test）
import assert from "node:assert/strict";
import {
  GAME_ID_RE,
  NEW_GAME_ID_RE,
  newGameId,
  parseNotes,
  readMeta,
  sanitizeSlug,
  setMetaFields,
  SLUG_RE,
  workFolderName,
} from "../apps/studio/rules.js";

// 作品ID: 英小文字1文字 + 英小文字・数字7文字。今の作品ID の決まりにも収まる
for (let i = 0; i < 200; i++) {
  const id = newGameId();
  assert.match(id, NEW_GAME_ID_RE);
  assert.match(id, GAME_ID_RE);
}
// 数字が1つもないときは作り直す（前の形の作品ID「shooting」などと見分けるため）
const seq = [0, ...Array(7).fill(0), 0, ...Array(6).fill(0), 0.99];
assert.equal(
  newGameId(() => seq.shift()),
  "aaaaaaa9",
);
assert.ok(!NEW_GAME_ID_RE.test("shooting"));
assert.equal(workFolderName("shooting", "star"), "shooting");

// 安全な名前: 英小文字と - だけ、2〜21文字。直せないときは game
const slugs = {
  "cat-fish": "cat-fish",
  "Cat Fish 2!": "cat-fish",
  "a--b-": "a-b",
  "--neko--": "neko",
  ねこ: "game",
  a: "game",
  "": "game",
  abcdefghijklmnopqrstuvwxyz: "abcdefghijklmnopqrstu",
  "abcdefghijklmnopqrst-uv": "abcdefghijklmnopqrst",
};
for (const [input, want] of Object.entries(slugs)) {
  assert.equal(sanitizeSlug(input), want, input);
  assert.match(sanitizeSlug(input), SLUG_RE);
}

// フォルダ名: 制作ページが作った ID は ID-安全な名前、前の形の ID はそのまま
assert.equal(workFolderName("k7q2xm4p", "cat-fish"), "k7q2xm4p-cat-fish");
assert.equal(workFolderName("k7q2xm4p", "Cat Fish"), "k7q2xm4p-cat-fish");
assert.equal(workFolderName("k7q2xm4p", ""), "k7q2xm4p");
assert.equal(workFolderName("flappy-bird", "flappy-bird"), "flappy-bird");
assert.ok(workFolderName("k7q2xm4p", "abcdefghijklmnopqrstuvwxyz").length <= 30);

// コードへの書き戻し: あれば書き換え、なければ説明書の並び（api・gameId・ver・author → title・slug）に足す。メモの中はさわらない
const code = `/* #GG-NOTES
変更点:
- id: "memo" ver: 9 はメモなので変えない
*/
GG.defineGame({
  api: 1,
  title: "ねこと魚",
  author: "2026-kind-gull",
  setup(g) {},
});
`;
const filled = setMetaFields(code, { gameId: "k7q2xm4p", slug: "cat-fish", ver: 3 });
assert.deepEqual(readMeta(filled), {
  title: "ねこと魚",
  author: "2026-kind-gull",
  id: "k7q2xm4p",
  slug: "cat-fish",
  ver: 3,
});
assert.ok(filled.includes('- id: "memo" ver: 9'));
assert.ok(
  filled.includes(
    'api: 1,\n  gameId: "k7q2xm4p",\n  ver: 3,\n  title: "ねこと魚",\n  slug: "cat-fish",\n  author:',
  ),
);
// 足す順番が違っても同じ並びになる
assert.equal(setMetaFields(code, { slug: "cat-fish", ver: 3, gameId: "k7q2xm4p" }), filled);
const again = setMetaFields(filled, {
  gameId: "zzzzzzzz",
  title: 'a "b"',
  ver: 4,
  slug: undefined,
});
assert.deepEqual(readMeta(again), {
  title: 'a "b"',
  author: "2026-kind-gull",
  id: "zzzzzzzz",
  slug: "cat-fish",
  ver: 4,
});
// 書き戻しを2回しても同じ
assert.equal(setMetaFields(filled, { gameId: "k7q2xm4p", slug: "cat-fish", ver: 3 }), filled);
// api しかないときは api の下に足す
assert.ok(
  setMetaFields("GG.defineGame({\n  api: 1,\n  setup(g) {},\n});", { gameId: "k7q2xm4p" }).includes(
    'api: 1,\n  gameId: "k7q2xm4p",\n',
  ),
);

// メモの「前回のバージョン」は制作ページが渡す。古いメモに書いてあればそちらを使う
const notes =
  "/* #GG-NOTES\n変更点:\n- 敵を増やした\nバグ修正:\n- 当たり判定を直した\n改善案: なし\n*/\n";
assert.equal(parseNotes(notes, 4).prev, 4);
assert.equal(parseNotes(notes, 4).bugfixOf, 4);
assert.equal(parseNotes(notes).prev, null);
assert.equal(parseNotes("/* #GG-NOTES\n前回のバージョン: 2\n変更点: なし\n*/", 4).prev, 2);

// メッセージ（AI から作っている人へ）。なし・見出しがない古いメモは空
const withMsg = parseNotes(
  "/* #GG-NOTES\nメッセージ:\n- 敵の速さは自分で決めました\n  遊んで確かめてください\n- 色は青にしました\n変更点: なし\n*/",
);
assert.deepEqual(withMsg.messages, [
  "敵の速さは自分で決めました\n遊んで確かめてください",
  "色は青にしました",
]);
assert.deepEqual(withMsg.changes, []);
assert.deepEqual(parseNotes("/* #GG-NOTES\nメッセージ: なし\n変更点: なし\n*/").messages, []);
assert.deepEqual(parseNotes(notes).messages, []);

// ゲームの中の { id: "enemy" } は作品ID ではない（書き換えない）
const inner =
  'GG.defineGame({\n  api: 1,\n  title: "t",\n  setup(g) {\n    g.add.box({ id: "enemy", ver: 2 });\n  },\n});';
assert.equal(readMeta(inner).id, "");
assert.equal(readMeta(inner).ver, null);
const innerFilled = setMetaFields(inner, { gameId: "k7q2xm4p", ver: 1 });
assert.ok(innerFilled.includes('g.add.box({ id: "enemy", ver: 2 })'));
assert.equal(readMeta(innerFilled).id, "k7q2xm4p");

// 前の形の id: は読めて、書き戻すときに gameId: に名前を変える（場所はそのまま）
const legacy =
  'GG.defineGame({\n  api: 1,\n  id: "flappy-bird",\n  title: "t",\n  setup(g) {\n    g.add.box({ id: "enemy" });\n  },\n});';
assert.equal(readMeta(legacy).id, "flappy-bird");
const renamed = setMetaFields(legacy, { gameId: "flappy-bird" });
assert.ok(renamed.includes('api: 1,\n  gameId: "flappy-bird",\n  title: "t",'));
assert.ok(renamed.includes('g.add.box({ id: "enemy" })'));
assert.ok(!/\bid:\s*"flappy/.test(renamed));
// gameId があれば id より優先
assert.equal(
  readMeta('GG.defineGame({ gameId: "k7q2xm4p", id: "x" , setup(g) {} });').id,
  "k7q2xm4p",
);

console.log("rules: ok");

// 不安定・新しいAI: 今のコードに文法エラーがなければ、説明書のお手本を省く
const { buildPrompt } = await import("../apps/studio/prompts.js");
const guide =
  "# 説明書\n\n## 使えるAPI\n\nAPI\n\n## お手本（完成品）\n\nSAMPLE\n\n## メモの書き方\n\nMEMO\n";
const promptCtx = {
  guide,
  assetsText: "",
  catalogText: "",
  code: "GG.defineGame({});",
  ver: 1,
  history: [],
  requests: [],
  values: {},
};
for (const id of ["unstable", "newai"]) {
  const withSample = buildPrompt(id, promptCtx).text;
  const without = buildPrompt(id, { ...promptCtx, codeParses: true }).text;
  assert.ok(withSample.includes("SAMPLE"));
  assert.ok(!without.includes("SAMPLE") && without.includes("MEMO") && without.includes("API"));
}
console.log("prompts: ok");

// ver（制作ページだけが数える版の番号）は AI に送る文章に出さない
{
  const { hideVer } = await import("../apps/studio/prompts.js");
  const withVer =
    'GG.defineGame({\n  api: 1,\n  title: "t",\n  ver: 3,\n  setup(g) {\n    g.add.box({ ver: 2 });\n  },\n});';
  assert.equal(hideVer(withVer), withVer.replace("  ver: 3,\n", ""));
  const ctxV = {
    ...promptCtx,
    code: withVer,
    ver: 3,
    history: [
      { ver: 1, notes: { prev: null, changes: ["a"], bugfixes: [] } },
      { ver: 2, notes: { prev: 1, changes: ["b"], bugfixes: [] } },
      { ver: 3, notes: { prev: 1, changes: ["c"], bugfixes: [] } },
    ],
    revertTo: { ver: 1, code: withVer },
    values: { ver: "1", wish: "x", problem: "p" },
  };
  for (const id of ["bug", "unstable", "newai", "revert", "assets"]) {
    const text = buildPrompt(id, { ...ctxV, catalogText: "## 素材一覧" }).text;
    assert.ok(!/\bver\s*[:\d]/.test(text.replace("g.add.box({ ver: 2 })", "")), id);
  }
  assert.ok(
    buildPrompt("newai", ctxV).text.includes("（それより前の版に戻して作り直した版）: 変更: c"),
  );
}
console.log("prompts (ver): ok");

// お手本（説明書に入る）とサンプルの作品ID は、制作ページが作る形にそろえる（AI が読める名前の ID をまねしないように）
{
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../games/samples/", import.meta.url);
  for (const name of readdirSync(dir)) {
    const meta = readMeta(readFileSync(new URL(`${name}/game.js`, dir), "utf8"));
    assert.match(meta.id, NEW_GAME_ID_RE, name);
    assert.equal(meta.slug, name, name);
  }
}
console.log("samples: ok");
