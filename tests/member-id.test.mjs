// メンバーIDの計算が変わっていないか・重ならないかを確かめる（npm run test:member-id）
import assert from "node:assert/strict";
import { standardIndex, toMemberId, WORDS_A, WORDS_B } from "../packages/shared/src/index.ts";

// 単語リストは各512語・重なりなし
for (const list of [WORDS_A, WORDS_B]) {
  assert.equal(list.length, 512);
  assert.equal(new Set(list).size, 512);
  for (const w of list) assert.match(w, /^[a-z]{3,10}$/);
}

// ⚠ これまでに発行されたIDが変わっていないこと（計算や単語リストを変えると、ここで失敗する）
const fixed = {
  A26001: "2026-kind-gull",
  A26002: "2026-snappy-oar",
  B27123: "2027-humble-cloak",
  Z35999: "2035-nova-magpie",
  s1234567: "x-blossom-jay-67",
};
for (const [sid, id] of Object.entries(fixed)) {
  assert.equal((await toMemberId(sid)).memberId, id, `${sid} のIDが変わっています`);
}

// 全角・小文字・前後の空白は同じIDになる
assert.equal((await toMemberId("ａ２６００１")).memberId, fixed.A26001);
assert.equal((await toMemberId(" a26001 ")).memberId, fixed.A26001);

// 続いた10年度（2026〜2035）の全員で、単語の部分が重ならない
const seen = new Set();
for (let yy = 26; yy <= 35; yy++) {
  for (let l = 0; l < 26; l++) {
    for (let n = 0; n < 1000; n++) {
      const id = `${String.fromCharCode(65 + l)}${yy}${String(n).padStart(3, "0")}`;
      assert.ok(standardIndex(id));
      const { memberId } = await toMemberId(id);
      const words = memberId.slice(5);
      assert.ok(!seen.has(words), `重なり: ${id} ${memberId}`);
      seen.add(words);
    }
  }
}
assert.equal(seen.size, 260000);

// 形が違う学籍番号でも止めない
const other = await toMemberId("s1234567");
assert.equal(other.kind, "fallback");
assert.match(other.memberId, /^x-[a-z]+-[a-z]+-\d{2}$/);
assert.equal((await toMemberId("S1234567")).memberId, other.memberId);

// ハイフンを含むものはメンバーIDとしてそのまま
assert.deepEqual(await toMemberId("Club-Staff-01"), {
  memberId: "club-staff-01",
  kind: "direct",
  studentId: "",
});
assert.equal((await toMemberId("bad id-!")).memberId, "");

console.log("メンバーIDのテスト: OK");
