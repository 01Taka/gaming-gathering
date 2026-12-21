// 提出の段階（制作ページの表示）を確かめる（npm test）
import assert from "node:assert/strict";

globalThis.window = {};
const { submitStage } = await import("../apps/studio/submit.js");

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
console.log("submit: ok");
