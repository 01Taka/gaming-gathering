// 提出の段階（制作ページの表示）を確かめる（npm test）
import assert from "node:assert/strict";

globalThis.window = {};
const { codeHash, isSameAsLast, submitStage } = await import("../apps/studio/submit.js");

const submit = (o) => submitStage({ kind: "submit", ...o });
assert.equal(submitStage(null), null);
assert.equal(submit({ state: "受付" }), "submitting");
assert.equal(submit({ state: "ng" }), "failed");
assert.equal(submit({ state: "error" }), "failed");
// PR はできた。起動テストの結果待ち
assert.equal(submit({ state: "ok", launch: "" }), "checking");
assert.equal(submit({ state: "same", launch: "" }), "checking");
assert.equal(submit({ state: "ok", launch: "hang" }), "failed");
assert.equal(submit({ state: "ok", launch: "boot-error" }), "failed");
assert.equal(submit({ state: "ok", launch: "ok" }), "waiting");
assert.equal(submit({ state: "ok", launch: "skipped" }), "waiting");
assert.equal(submit({ state: "ok", launch: "ok", merged: true }), "approved");
// 起動テストのない前の中継（launch を返さない）
assert.equal(submit({ state: "ok" }), "waiting");
// 作品の移動には起動テストがない
assert.equal(submitStage({ kind: "move", state: "ok", launch: "" }), "waiting");

// まったく同じコードの出し直しは、ブラウザで止める（失敗・結果が届かなかったときは送り直せる）
const hash = await codeHash("GG.defineGame({})");
assert.equal(hash, await codeHash("GG.defineGame({})"));
assert.notEqual(hash, await codeHash("GG.defineGame({ })"));
const me = { memberId: "2026-able-acorn", gameId: "k7q2xm4p", hash };
const last = (o) => ({
  kind: "submit",
  memberId: me.memberId,
  gameId: me.gameId,
  codeHash: hash,
  ...o,
});
assert.equal(isSameAsLast(last({ state: "受付", ticket: "t1" }), me), true);
assert.equal(isSameAsLast(last({ state: "ok", launch: "ok" }), me), true);
assert.equal(isSameAsLast(last({ state: "ok", launch: "ok", merged: true }), me), true);
assert.equal(isSameAsLast(last({ state: "ng" }), me), false);
assert.equal(isSameAsLast(last({ state: "error" }), me), false);
assert.equal(isSameAsLast(last({ state: "ok", launch: "hang" }), me), false);
assert.equal(isSameAsLast(last({ state: "受付", timeout: true }), me), false);
assert.equal(isSameAsLast(last({ state: "ok", codeHash: "other" }), me), false);
assert.equal(isSameAsLast(last({ state: "ok", memberId: "2026-other-one" }), me), false);
// 前の版の記録（codeHash がない）は止めない
assert.equal(isSameAsLast({ kind: "submit", state: "ok", gameId: me.gameId }, me), false);
console.log("submit: ok");
