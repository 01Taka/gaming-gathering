// 作品ID・安全な名前・コードへの書き戻しの決まりを確かめる（npm test）
import assert from "node:assert/strict";
import { join } from "node:path";

import {
  checkPackage,
  coverBytes,
  coverProblem,
  dropSetup,
  GAME_ID_RE,
  hideMeta,
  LIMITS,
  linesAround,
  newGameId,
  parseNotes,
  parseSetup,
  readMeta,
  sanitizeSlug,
  setMetaFields,
  SLUG_RE,
  gameIdOf,
  workFolderName,
} from "../packages/shared/src/index.ts";

// 作品ID: 英小文字1文字 + 英小文字・数字7文字
for (let i = 0; i < 200; i++) {
  const id = newGameId();
  assert.match(id, GAME_ID_RE);
}
// 数字が1つもないときは作り直す（AI が考えた「shooting」のような名前と取り違えないため）
const seq = [0, ...Array(7).fill(0), 0, ...Array(6).fill(0), 0.99];
assert.equal(
  newGameId(() => seq.shift()),
  "aaaaaaa9",
);
assert.ok(!GAME_ID_RE.test("shooting"));
assert.ok(!GAME_ID_RE.test("flappy-bird"));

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

// フォルダ名: いつも ID-安全な名前（安全な名前がなければ game）
assert.equal(workFolderName("k7q2xm4p", "cat-fish"), "cat-fish-k7q2xm4p");
assert.equal(workFolderName("k7q2xm4p", "Cat Fish"), "cat-fish-k7q2xm4p");
assert.equal(workFolderName("k7q2xm4p", ""), "game-k7q2xm4p");
assert.equal(gameIdOf("cat-fish-k7q2xm4p"), "k7q2xm4p");
assert.equal(gameIdOf("k7q2xm4p-cat-fish"), "k7q2xm4p", "前の形");
assert.equal(gameIdOf("ink-battle-arena"), "", "作品ID のない古い作品");
assert.ok(workFolderName("k7q2xm4p", "abcdefghijklmnopqrstuvwxyz").length <= 30);

// コードへの書き戻し: あれば書き換え、なければ足す（gameId は api の下、ほかは gameId の下の meta）。メモの中はさわらない
const code = `/* #GG-NOTES
変更点:
- id: "memo" ver: 9 はメモなので変えない
*/
GG.defineGame({
  api: 1,
  meta: { title: "ねこと魚", author: "2026-kind-gull" },
  setup(g) {},
});
`;
const filled = setMetaFields(code, { gameId: "k7q2xm4p", slug: "cat-fish", ver: 3 });
assert.deepEqual(readMeta(filled), {
  title: "ねこと魚",
  author: "2026-kind-gull",
  id: "k7q2xm4p",
  slug: "cat-fish",
  controls: null,
  timeLimit: null,
  description: "",
  ver: 3,
});
assert.ok(filled.includes('- id: "memo" ver: 9'));
assert.ok(
  filled.includes(
    'api: 1,\n  gameId: "k7q2xm4p",\n  meta: {\n    ver: 3,\n    author: "2026-kind-gull",\n    title: "ねこと魚",\n    slug: "cat-fish",\n  },\n  setup',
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
  controls: null,
  timeLimit: null,
  description: "",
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

// どの版をもとにしたかは制作ページが渡す
const notes =
  "/* #GG-NOTES\n変更点:\n- 敵を増やした\nバグ修正:\n- 当たり判定を直した\n改善案: なし\n*/\n";
assert.equal(parseNotes(notes, 4).prev, 4);
assert.equal(parseNotes(notes, 4).bugfixOf, 4);
assert.equal(parseNotes(notes).prev, null);

// メッセージ（AI から作っている人へ）。なし・見出しがないメモは空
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

// 作品の情報でも、読むのは gameId だけ（id は作品ID として扱わない）
assert.equal(readMeta('GG.defineGame({ id: "k7q2xm4p", setup(g) {} });').id, "");

console.log("rules: ok");

// 不安定・新しいAI: 今のコードに文法エラーがなければ、説明書のお手本を省く
const { buildPrompt } = await import("../apps/studio/prompts.ts");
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
// 新しいAI・不安定: 素材の決まりは、素材を使う作品のときだけ付ける
for (const id of ["unstable", "newai"]) {
  const assets = { imports: ["se-coin"], standIns: {}, fixed: [] };
  assert.ok(!buildPrompt(id, promptCtx).text.includes("## 素材の決まり"));
  assert.ok(buildPrompt(id, { ...promptCtx, assets }).text.includes("## 素材の決まり"));
}
// 新しいAI・不安定: 一部だけ断られたこと（メモの改善案）も引きつぐ。開発者向けの行と、くり返しは入れない
for (const id of ["unstable", "newai"]) {
  const idea = "やりたいこと: 敵が向きを変える\n妥協した点: 左右だけ\nほしい機能: obj.lookAt";
  const version = (ver, ideas, engine) => ({
    ver,
    engine,
    notes: { prev: ver - 1, changes: [], bugfixes: [], ideas },
  });
  const history = [version(1, [idea], "0.1.0"), version(2, [idea], "0.2.0")];
  const { text } = buildPrompt(id, { ...promptCtx, history, engineVersion: "0.2.0" });
  assert.ok(text.includes("\n- やりたいこと: 敵が向きを変える / 妥協した点: 左右だけ\n"), id);
  assert.ok(!text.includes("lookAt") && text.split("妥協した点: 左右だけ").length === 2, id);
  assert.ok(!buildPrompt(id, promptCtx).text.includes("かわりの作り方にした"), id);
}
// 新しく作る: 無料版の ChatGPT は1万字を超える貼り付けを添付ファイルにするので、200字のアイデアでも収める
{
  const { buildGuide } = await import("../scripts/guide.mjs");
  const real = buildGuide(join(import.meta.dirname, "..")).guide;
  assert.ok(!/<!--|\| {2}/.test(real) && real.includes('gameId: "k7q2xm4p", // 作品ID。'));
  const values = { idea: "あ".repeat(200) };
  const { text } = buildPrompt("new", { ...promptCtx, guide: real, code: "", values });
  assert.ok(text.length <= 10000, `「新しく作る」の文章が長すぎます（${text.length}字）`);
}
// バグった: 記録があれば付ける。止まっていない・遅れていないなら、時計のことは書かない
{
  const { recordText } = await import("../apps/studio/game-texts.ts");
  const events = Array.from({ length: 100 }, (_, i) => ({
    t: i / 10,
    real: i / 10,
    text: `e${i}`,
  }));
  const data = { time: 10, real: 10.1, events, notices: [], objects: [] };
  const record = recordText(data);
  assert.match(record, /- 特になし/);
  assert.match(record, /…前の 20 行は省略\n2\.00秒 e20\n/);
  assert.match(recordText({ ...data, real: 12 }), /2\.0 秒遅れている/);
  const music = { t: 0, real: 0, text: "BGM", early: true };
  assert.match(recordText({ ...data, music }), /で終わり）\n開始前（カウントダウン中） BGM\n…前の/);
  // 近い時刻の同じ出来事と、位置だけが違う物は、1行にまとめる
  {
    const at = (t, text) => ({ t, real: t, text });
    const made = (t, x) => at(t, `円 を作った 位置(${x}, 5) layer 20`);
    const thing = { w: 8, h: 8, vx: 0, vy: 0, layer: 20, visible: true, alpha: 1, notes: [] };
    const merged = recordText({
      ...data,
      events: [
        made(1, 1),
        at(1.1, "右を押した"),
        ...[2, 3, 4].map((x) => made(1.2, x)),
        made(1.6, 9),
      ],
      objects: [
        { ...thing, no: 1, label: "円", x: 1, y: 5, vx: 7 },
        { ...thing, no: 2, label: "箱", x: 2, y: 5 },
        { ...thing, no: 3, label: "円", x: 3, y: 5 },
      ],
    });
    assert.match(
      merged,
      /1\.00秒 円 を作った 位置\(1, 5\) \(2, 5\) \(3, 5\) … layer 20（×4）\n1\.10秒 右を押した\n1\.60秒 円 を作った 位置\(9, 5\) layer 20\n/,
    );
    assert.match(
      merged,
      /#1 円（×2） {2}位置\(1, 5\) 速さ\(7, 0\) 位置\(3, 5\) 大きさ 8×8 .*\n#2 箱 {2}位置\(2, 5\) 大きさ/,
    );
    assert.doesNotMatch(record, /（×\d/);
  }
  const ctx = { ...promptCtx, values: { problem: "敵が見えない" } };
  assert.ok(buildPrompt("bug", { ...ctx, record }).text.includes(record));
  assert.ok(!buildPrompt("bug", ctx).text.includes("記録"));
}
console.log("prompts: ok");

// ver（制作ページだけが数える版の番号）は AI に送る文章に出さない
{
  const withVer =
    'GG.defineGame({\n  api: 1,\n  meta: { title: "t", ver: 3 },\n  setup(g) {\n    g.add.box({ ver: 2 });\n  },\n});';
  assert.equal(hideMeta(withVer), withVer.replace('  meta: { title: "t", ver: 3 },\n', ""));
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
    buildPrompt("newai", ctxV).text.includes("（ここで、もっと前の版に戻して作り直した）変更: c"),
  );
}
console.log("prompts (ver): ok");

// 素材に関する依頼: チェックを外すと、取り込んだ素材だけを送る。0個ならコピーできない
{
  const own = "## このゲームに取り込んだ素材\n- se-a: A";
  const make = (auto, assetsText) =>
    buildPrompt("assets", {
      ...promptCtx,
      catalogText: "CATALOG",
      assetsText,
      values: { auto },
    });
  const on = make("", own);
  assert.ok(on.text.indexOf("CATALOG") < on.text.indexOf(own) && on.text.includes("CATALOG"));
  assert.match(on.text, /優先して使ってください/);
  const none = make("", "");
  assert.deepEqual(none.problems, []);
  assert.ok(!none.text.includes("## このゲームに取り込んだ素材"));
  const off = make("off", own);
  assert.deepEqual(off.problems, []);
  assert.ok(off.text.includes(own) && !off.text.includes("CATALOG"));
  assert.match(off.text, /あるものだけを使ってください/);
  assert.equal(make("off", "").problems.length, 1);
}
console.log("prompts (assets): ok");

// お手本（説明書に入る）とサンプルの作品ID は、制作ページが作る形にそろえる（AI が読める名前の ID をまねしないように）
{
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../games/samples/", import.meta.url);
  for (const name of readdirSync(dir)) {
    const meta = readMeta(readFileSync(new URL(`${name}/game.js`, dir), "utf8"));
    assert.match(meta.id, GAME_ID_RE, name);
    assert.equal(meta.slug, name, name);
  }
}
console.log("samples: ok");

// サムネイル: AI の答え（#GG-SETUP）を読み取り、コードからは外す
{
  const { buildThumbPrompt } = await import("../apps/studio/prompts.ts");
  const answer =
    "/* #GG-SETUP\ntitle: ねこと魚: 海\nslug: cat-fish\ncolorTop: #1e3c72\nfoo: 1\n*/\n";
  assert.deepEqual(parseSetup(answer), {
    title: "ねこと魚: 海",
    slug: "cat-fish",
  });
  assert.deepEqual(parseSetup('```text\n#GG-SETUP\ndescription: "よける"\n```\nどうぞ\ntitle: x'), {
    description: "よける",
  });
  assert.equal(parseSetup("title: x"), null);
  assert.deepEqual(parseSetup("#GG-SETUP\nhorizontal: 移動\nspace: はねる\nup: x"), {
    horizontal: "移動",
    space: "はねる",
  });
  const body =
    'GG.defineGame({\n  api: 1,\n  gameId: "k7q2xm4p",\n  setup(g) {\n    g.title({ title: "x" });\n  },\n});';
  const memo = "/* #GG-NOTES\n変更点: なし\n*/\n";
  assert.equal(dropSetup(memo + answer + body), memo + body);

  // 足して外すと元に戻る。1行に続けて書いたコードでも同じ
  const fields = {
    ver: 2,
    author: "2026-kind-gull",
    title: "t",
    slug: "t-t",
    description: '1行目\n2行目 "引用"',
  };
  const oneLine = 'GG.defineGame({ api: 1, gameId: "k7q2xm4p", setup(g) {} });';
  for (const c of [memo + body, oneLine]) {
    const full = setMetaFields(c, fields);
    const { id, controls, timeLimit, ...rest } = readMeta(full);
    assert.equal(timeLimit, null);
    assert.deepEqual(rest, fields);
    assert.equal(id, "k7q2xm4p");
    assert.equal(controls, null);
    new Function(full);
    assert.equal(hideMeta(full).replace(/\s+/g, " "), c.replace(/\s+/g, " "));
  }

  // AI に送る文章に、制作ページが管理する項目を出さない
  const full = setMetaFields(body, fields);
  for (const id of ["unstable", "newai", "revert"]) {
    const { text } = buildPrompt(id, {
      ...promptCtx,
      code: full,
      revertTo: { ver: 1, code: full },
      values: { ver: "1", wish: "x" },
    });
    assert.ok(text.includes('gameId: "k7q2xm4p"'), id);
    assert.ok(!/2026-kind-gull|meta|description|slug/.test(text), id);
  }
  assert.match(buildPrompt("new", promptCtx).text, /#GG-SETUP\ntitle:/);
  assert.match(buildPrompt("new", promptCtx).text, /はじめて game\.js を出すときだけ/);

  // サムネイルの修正依頼: 今のコードと今の値がそろっていて、それだけで頼める
  const ask = buildThumbPrompt(full, "明るく");
  assert.ok(ask.includes(hideMeta(full).trimEnd()));
  assert.match(
    ask,
    /## 今の #GG-SETUP\n\n```text\n#GG-SETUP\ntitle: t\ndescription: 1行目 2行目 "引用"\n```/,
  );
  assert.ok(ask.includes("明るく"));
  assert.ok(!ask.includes("2026-kind-gull"));

  // 操作の説明は、使う操作の分だけを並べる。ロックした操作は並べず、変えないと伝える
  const withKeys = full.replace("setup(", 'controls: { move: "移動", space: "ジャンプ" }, setup(');
  const askKeys = buildThumbPrompt(withKeys, "", ["move"]);
  assert.match(askKeys, /\nspace: ジャンプ\n```/);
  assert.match(askKeys, /- 3行とも必ず書く/);
  assert.match(askKeys, /矢印・WASDの説明は「移動」のまま変えません/);
  assert.ok(!/^move:/m.test(askKeys));
}
console.log("setup: ok");

// サムネイル: 640×360 の JPEG だけを受け取り、使えないものはないのと同じにする
{
  // JPEG の印 → 飛ばす区切り（APP0）→ 縦横の書いてある区切り（SOF0）
  const jpeg = (w, h, extra = 0) =>
    Uint8Array.from([
      ...[0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8],
      ...[h >> 8, h & 255, w >> 8, w & 255, 3],
      ...new Array(20 + extra).fill(0),
    ]);
  const url = (bytes, type = "image/jpeg") =>
    `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  const good = jpeg(640, 360);
  assert.equal(coverProblem(good), "");
  assert.match(coverProblem(jpeg(1280, 720)), /大きさ/);
  assert.match(coverProblem(jpeg(640, 360, LIMITS.cover)), /大きすぎ/);
  assert.match(coverProblem(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), /JPEG/);
  assert.match(coverProblem(new Uint8Array()), /JPEG/);
  assert.match(coverProblem(good.slice(0, 9)), /読めません/);
  assert.deepEqual(coverBytes(url(good)), good);
  for (const bad of [
    undefined,
    "",
    url(good, "image/png"),
    `${url(good)}") , url("x`,
    url(jpeg(1, 1)),
  ])
    assert.equal(coverBytes(bad), null);

  const code = new TextEncoder().encode('GG.defineGame({ api: 1, controls: { move: "移動" } });');
  const pack = (data) =>
    checkPackage([
      { name: "game.js", data: code },
      { name: "cover.jpg", data },
    ]);
  assert.deepEqual(pack(good).cover, good);
  assert.deepEqual(pack(good).warnings, []);
  const broken = pack(jpeg(1, 1));
  assert.equal(broken.cover, null);
  assert.deepEqual(broken.errors, []);
  assert.match(broken.warnings[0], /サムネイル/);
}
console.log("cover: ok");

// meta: 文字の中の { } や setup( でも読みまちがえず、ゲームの中の meta は見ない
{
  const base =
    'GG.defineGame({\n  api: 1,\n  gameId: "k7q2xm4p",\n  controls: { move: "移動" },\n  setup(g) {},\n});';
  const how = '{ と } と setup( と `x` と "y" と $& をよけよう';
  const full = setMetaFields(base, { title: "a", description: how });
  new Function(full);
  assert.equal(readMeta(full).description, how);
  assert.deepEqual(readMeta(full).controls, { move: "移動" });
  assert.equal(hideMeta(full), base);
  assert.equal(readMeta(setMetaFields(full, { description: "" })).description, "");
  assert.equal(setMetaFields(full, {}), full);
  const inGame =
    'GG.defineGame({ api: 1, make() { return { meta: { title: "x" } }; }, setup() {} });';
  assert.equal(readMeta(inGame).title, "");
  assert.equal(hideMeta(inGame), inGame);
}
console.log("meta: ok");

// 制限時間は、メモやゲームの中の値と取り違えない
assert.equal(
  readMeta(
    "/* #GG-NOTES\n変更点: timeLimit: 60 を 30 に変えた\n*/\nGG.defineGame({ timeLimit: 30, setup() { f({ timeLimit: 9 }); } });",
  ).timeLimit,
  30,
);

// AI に伝える場所: 行番号のかわりに前後の行。meta は見せない
{
  const full = setMetaFields(
    'GG.defineGame({\n  api: 1,\n  gameId: "k7q2xm4p",\n  controls: x,\n\n  setup(g) {\n    a();\n  },\n});',
    { ver: 2, title: "t", author: "a" },
  );
  const lineOf = (text) => full.split("\n").findIndex((l) => l.includes(text)) + 1;
  assert.equal(
    linesAround(full, lineOf("controls")),
    '    api: 1,\n    gameId: "k7q2xm4p",\n→   controls: x,\n    setup(g) {\n      a();',
  );
  assert.equal(linesAround(full, 1), '→ GG.defineGame({\n    api: 1,\n    gameId: "k7q2xm4p",');
  assert.equal(linesAround(full, lineOf("title")), "");
  assert.equal(linesAround(full, 99), "");
}
console.log("linesAround: ok");
