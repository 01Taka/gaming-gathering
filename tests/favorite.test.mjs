// 自信作の数と指定の読み方、中継（tools/submit-relay/Code.gs）での鍵の確かめ方（npm test）
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

import { favoriteLimit } from "../packages/shared/src/index.ts";
import { parseMarks } from "../scripts/favorites.mjs";

assert.deepEqual(
  [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 100].map(favoriteLimit),
  [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
);

assert.deepEqual(parseMarks("k7q2xm4p:on,m3q2xm4p:off"), [
  { gameId: "k7q2xm4p", on: true },
  { gameId: "m3q2xm4p", on: false },
]);
for (const bad of [undefined, "", "k7q2xm4p", "k7q2xm4p:yes", "../x:on", "k7q2xm4p:on:on"])
  assert.equal(parseMarks(bad), null, bad);

// 中継: Google の部品をにせものにして、受け取りだけを動かす
const relay = createContext({ console });
runInContext(
  readFileSync(new URL("../tools/submit-relay/Code.gs", import.meta.url), "utf8"),
  relay,
);
const MEMBER = "2026-maple-otter";
const [A, B] = ["k7q2xm4p", "m3q2xm4p"];
const [keyA, keyB] = ["a".repeat(64), "b".repeat(64)];
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const sent = [];
const rows = [];
Object.assign(relay, {
  config: () => ({ ready: true, passphrase: "ひみつ" }),
  keySheet: () => null,
  findKeyRow: (_sheet, member, id) =>
    member === MEMBER && { [A]: { hash: sha256(keyA) }, [B]: { hash: sha256(keyB) } }[id],
  sha256,
  rateLimit: () => null,
  takeTicket: (t) => t,
  defaultBranch: () => "main",
  dispatch: (_conf, ref, inputs) => sent.push({ ref, ...inputs }),
  logSheet: () => ({ appendRow: (r) => rows.push(r) }),
});
const ask = (fields) =>
  relay.handleFavorite({
    ticket: "t000001",
    passphrase: "ひみつ",
    memberId: MEMBER,
    works: [
      { gameId: A, key: keyA, on: true },
      { gameId: B, key: keyB, on: false },
    ],
    ...fields,
  });
const good = { gameId: A, key: keyA, on: true };
assert.equal(ask({ passphrase: "x" }).code, "passphrase");
assert.equal(ask({ works: [] }).code, "invalid");
assert.equal(ask({ works: undefined }).code, "invalid");
assert.equal(ask({ works: [good, { gameId: B, key: keyA, on: true }] }).code, "key");
assert.equal(ask({ memberId: "2026-kind-gull" }).code, "key");
assert.equal(sent.length + rows.length, 0);
assert.equal(ask().ok, true);
assert.equal(sent[0].mode, "favorite");
assert.equal(sent[0].marks, `${A}:on,${B}:off`);
assert.ok(parseMarks(sent[0].marks));
assert.equal(rows[0][2], "自信作");
console.log("favorite: ok");
