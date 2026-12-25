// コメントの受け口（tools/comments/Code.gs）を、にせの Google のサービスの上で動かして確かめる（npm test）
import assert from "node:assert/strict";

import { COMMENT_KINDS, COMMENT_MAX } from "../apps/site/comment-kinds.ts";
import { CODE, openBox, PASSPHRASE, sha256 } from "./comments-box.mjs";

const [ANN, BOB, EVE] = ["2026-maple-otter", "2026-kind-gull", "2026-sly-fox"];
const GAME = "k7q2xm4p";
const [ANN_KEY, BOB_KEY, EVE_KEY] = ["a", "b", "e"].map((c) => c.repeat(64));
const HOUR = 3600 * 1000;

assert.match(/^const VERSION = "(.*)";$/m.exec(CODE)?.[1], /^\d{4}-\d{2}-\d{2}(\.\d+)?$/);
{
  const { context } = openBox();
  for (const [kind, name] of Object.entries(COMMENT_KINDS))
    assert.ok(CODE.includes(`${kind}: "${name}"`), "種類の言葉が、ギャラリーと同じ");
  assert.ok(CODE.includes(`const MAX_TEXT = ${COMMENT_MAX};`), "長さが、ギャラリーと同じ");
  assert.equal(JSON.parse(context.doGet()).ok, true);
}

let n = 0;
const hex16 = (v) => String(v).padStart(16, "0");
const comment = (fields) => ({
  action: "add",
  passphrase: PASSPHRASE,
  id: hex16(++n),
  author: ANN,
  gameId: GAME,
  kind: "idea",
  text: "敵がもう少し遅いとうれしい",
  ver: 3,
  result: { cleared: true, timeUp: false, stars: 2 },
  device: "pc",
  mark: hex16(1),
  from: "",
  ...fields,
});
const world = () =>
  openBox({
    works: [
      { key: GAME, member: ANN, title: "作品いち" },
      { key: GAME, member: EVE, title: "同じ作品ID" },
      { key: "apple", title: "サンプル" },
    ],
    keys: [
      [ANN, GAME, sha256(ANN_KEY)],
      [EVE, GAME, sha256(EVE_KEY)],
    ],
  });
const read = (box, memberId, key, gameId = GAME) =>
  box.post({ action: "list", works: [{ memberId, gameId, key }] }).works;
const texts = (box, memberId, key) => read(box, memberId, key)[0]?.comments.map((c) => c.text);

// ---------------- 書く・読む ----------------
{
  const box = world();
  const first = comment();
  assert.deepEqual(box.post(first), { ok: true, id: first.id });
  assert.deepEqual(box.post(first), { ok: true, id: first.id }, "送り直しても1件");
  assert.equal(box.comments.length, 2);
  box.post(comment({ text: "=IMPORTXML(1)\r\n\u202eあ", from: BOB, kind: "bug", result: null }));
  const [work] = read(box, ANN, ANN_KEY);
  assert.equal(work.gameId, GAME);
  const [b, a] = work.comments;
  assert.equal(b.text, "=IMPORTXML(1)\nあ", "見えない文字は消し、式の印は外して返す");
  assert.equal(box.comments[2][3][0], "'", "シートでは式にならない");
  assert.deepEqual([b.kind, b.result, b.from], ["bug", "途中まで", BOB]);
  assert.deepEqual(
    [a.kind, a.ver, a.result, a.device, a.from],
    ["idea", "3", "クリア ★2", "PC", ""],
  );
  assert.deepEqual(
    Object.keys(a).sort(),
    ["at", "device", "from", "id", "kind", "result", "text", "ver"],
    "端末の目印と鍵のハッシュは返さない",
  );
}

// ---------------- 作者だけが読める ----------------
{
  const box = world();
  box.post(comment({ text: "アン宛て" }));
  assert.deepEqual(read(box, ANN, BOB_KEY), [], "鍵が違う");
  assert.deepEqual(read(box, BOB, ANN_KEY), [], "鍵の行がない");
  assert.deepEqual(read(box, ANN, undefined), []);
  assert.deepEqual(texts(box, EVE, EVE_KEY), [], "同じ作品ID の別の人には見せない");
  assert.deepEqual(texts(box, ANN, ANN_KEY), ["アン宛て"]);
  assert.deepEqual(box.post({ action: "list", works: "x" }), { ok: true, works: [] });

  // 作者のIDを変えた（鍵の行のメンバーIDだけが変わる）
  box.keyRows[1][0] = BOB;
  assert.deepEqual(texts(box, BOB, ANN_KEY), ["アン宛て"]);
  assert.deepEqual(read(box, ANN, ANN_KEY), []);
  // 鍵をなくして、同じIDで作り直した
  box.keyRows[1] = [ANN, GAME, sha256(BOB_KEY)];
  assert.deepEqual(texts(box, ANN, BOB_KEY), ["アン宛て"]);
}
{
  // 鍵ができる前の作品にも届き、出し直すと読める。空のハッシュどうしが合ったことにならない
  const box = world();
  box.keyRows.splice(1, 1);
  assert.ok(box.post(comment()).ok);
  assert.deepEqual(texts(box, EVE, EVE_KEY), []);
  box.keyRows.push([ANN, GAME, sha256(ANN_KEY)]);
  assert.equal(texts(box, ANN, ANN_KEY).length, 1);
}

// ---------------- 消す ----------------
{
  const box = world();
  const [a, b] = [comment({ text: "1" }), comment({ text: "2" })];
  box.post(a);
  box.post(b);
  const hide = (memberId, key) =>
    box.post({ action: "hide", memberId, gameId: GAME, key, id: a.id });
  assert.equal(hide(ANN, EVE_KEY).code, "key");
  assert.equal(hide(EVE, EVE_KEY).code, "notfound", "ほかの人宛ては消せない");
  assert.ok(hide(ANN, ANN_KEY).ok);
  assert.deepEqual(texts(box, ANN, ANN_KEY), ["2"]);
  assert.equal(box.comments[1][1], "作者が消した", "行は残る");
  box.comments[2][1] = "管理者が消した";
  assert.deepEqual(texts(box, ANN, ANN_KEY), []);
}

// ---------------- 断る ----------------
{
  const box = world();
  const code = (fields) => box.post(comment(fields)).code;
  assert.equal(code({ passphrase: "" }), "passphrase");
  assert.equal(code({ passphrase: "ちがう" }), "passphrase");
  assert.equal(code({ text: " \n " }), "invalid");
  assert.equal(code({ text: "あ".repeat(201) }), "invalid");
  assert.equal(code({ kind: "toString" }), "invalid");
  assert.equal(code({ mark: "x" }), "invalid");
  assert.equal(code({ from: "A26001" }), "invalid", "学籍番号は受け取らない");
  assert.equal(code({ author: BOB }), "notfound", "公開していない作品");
  assert.equal(box.post({ action: "x" }).code, "invalid");
  assert.equal(box.comments.length, 1);
  box.props.COMMENT_PASSPHRASE = "";
  assert.equal(code({ passphrase: "" }), "setup", "合言葉がなければ、だれも書けない");
}
{
  // 公開されたばかりの作品は、覚えた一覧になくても読み直す
  const box = world();
  box.post(comment());
  box.post(comment());
  assert.equal(box.site.fetched, 1, "一覧は覚えておく");
  box.site.works = [...box.site.works, { key: GAME, member: BOB, title: "新作" }];
  assert.ok(box.post(comment({ author: BOB })).ok);
  box.site.status = 500;
  assert.equal(box.post(comment({ author: "2026-new-one" })).code, "server");
}

// ---------------- 回数 ----------------
{
  const box = world();
  box.clock.now = Date.parse("2026-12-25T00:00:00Z");
  const send = (fields) => box.post(comment(fields));
  for (let i = 0; i < 5; i++) assert.ok(send().ok);
  assert.equal(send().code, "rate", "同じ作品へは24時間に5件");
  for (let i = 0; i < 5; i++) assert.ok(send({ author: EVE, gameId: GAME, mark: hex16(2) }).ok);
  box.clock.now += 2 * HOUR;
  assert.equal(send().code, "rate");
  box.clock.now += 23 * HOUR;
  assert.ok(send().ok, "次の日は書ける");
  box.blocked.push([hex16(3), "いたずら"]);
  assert.equal(send({ mark: hex16(3) }).code, "rate", "止めた端末");
  for (let i = 0; i < 199; i++) assert.ok(send({ mark: hex16(100 + i) }).ok);
  assert.equal(send({ mark: hex16(999) }).code, "rate", "全部で1時間200件");
}
console.log("コメントの受け口: OK");
