// 提出の段階（制作ページの表示）を確かめる（npm test）
import assert from "node:assert/strict";

globalThis.window = {};
const { codeHash, currentState, isSameAsLast, sendSubmit, submitStage, waitResult } =
  await import("../apps/studio/submit.ts");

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
// 前と同じ内容: 待っている PR がなければ、もう公開されている
assert.equal(submit({ state: "same", launch: "ok", prUrl: "" }), "approved");
assert.equal(submit({ state: "same", launch: "ok", prUrl: "x" }), "waiting");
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

// 今の作品の状態: 前の提出の結果ではなく、今の内容が提出済みかで決める
const now1 = (s, o) => currentState(s, { ...me, known: true, ...o });
const other = { hash: "other" };
assert.equal(now1(null, { known: false }), "never");
assert.equal(now1(null), "unknown"); // ZIP から読み込んだ
for (const [o, same, changed] of [
  [{ state: "受付" }, "sending", "changed"],
  [{ state: "ok", launch: "" }, "sending", "changed"],
  [{ state: "ok", launch: "ok" }, "latest", "changed"],
  [{ state: "ok", launch: "ok", merged: true }, "latest", "changed"],
  [{ state: "ok", launch: "hang" }, "failed", "failed"],
  [{ state: "error" }, "failed", "failed"],
  [{ state: "ok", launch: "ok", codeHash: undefined }, "unknown", "unknown"],
]) {
  assert.equal(now1(last(o)), same);
  assert.equal(now1(last(o), other), changed);
}
assert.equal(now1(last({ state: "ok" }), { memberId: "2026-other-one", known: false }), "never");
assert.equal(now1({ kind: "move", state: "ok", gameId: me.gameId }), "moved");

// 結果の問い合わせを断られても、中身のない返事が来ても、提出の失敗にはせずに聞き直す
const { fetch, setTimeout: realTimeout } = globalThis;
const { now } = Date;
const { warn } = console;
/** answers を順番に返す中継で待つ。最後の答えはくり返す。待ち時間は、時計だけを進める */
const requests = [];
const withAnswers = async (answers, run) => {
  let clock = 0;
  Date.now = () => clock;
  console.warn = () => {};
  globalThis.setTimeout = (f, ms) => {
    clock += ms;
    return realTimeout(f, 0);
  };
  requests.length = 0;
  globalThis.fetch = async (_url, { body }) => {
    requests.push(JSON.parse(body));
    return { json: async () => (answers.length > 1 ? answers.shift() : answers[0]) };
  };
  try {
    return await run();
  } finally {
    Object.assign(globalThis, { fetch, setTimeout: realTimeout });
    Date.now = now;
    console.warn = warn;
  }
};
const waitWith = (answers) => withAnswers(answers, () => waitResult("t000001", () => {}));
const refused = { ok: false, code: "notfound", message: "受付番号が見つかりません" };
const passed = { ok: true, state: "ok", launch: "ok", prUrl: "x" };
assert.deepEqual(await waitWith([refused, { ok: true, state: "受付" }, refused, passed]), passed);
assert.deepEqual(await waitWith([{ ...passed, launch: "" }, refused]), {
  ...passed,
  launch: "",
  timeout: true,
});
assert.equal(submit(await waitWith([refused])), "submitting");
// Apps Script が doGet の返事を返したとき
assert.deepEqual(await waitWith([{ ok: true }, passed]), passed);

// 送った返事が届かなくても、受け付けられていれば、同じ受付番号で続ける
const sendWith = (answers) => withAnswers(answers, () => sendSubmit({ code: "x" }));
const accepted = await sendWith([{ ok: true }, refused, { ok: true, state: "受付" }]);
assert.equal(accepted.ok, true);
assert.match(accepted.ticket, /^t[0-9a-z]{6,20}$/);
assert.deepEqual(
  requests.map((q) => [q.action, q.ticket]),
  ["submit", "status", "status"].map((action) => [action, accepted.ticket]),
);
// 確かめられなければ、5回であきらめる。合言葉の間違いなど、断られたときは聞かない
assert.equal((await sendWith([{ ok: true }, refused])).code, "network");
assert.equal(requests.length, 6);
assert.equal((await sendWith([{ ok: false, code: "passphrase" }])).code, "passphrase");
assert.equal(requests.length, 1);
console.log("submit: ok");
