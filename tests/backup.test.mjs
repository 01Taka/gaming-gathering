// 全作品のバックアップの中身と、読み込むときの合流を確かめる（npm test）
import assert from "node:assert/strict";

import { backupDue, backupFiles, planRestore, readBackup } from "../apps/studio/backup.ts";
import { makeSmallZip, makeZip, readZip } from "../packages/shared/src/index.ts";

const work = (key, code, extra = {}) => ({
  key,
  code,
  updatedAt: 1,
  requests: [],
  prompts: {},
  ...extra,
});
const ver = (gameId, savedAt, code = `code ${savedAt}`) => ({ gameId, savedAt, code, ver: 1 });
const sound = (id, body, extra = {}) => ({
  id,
  label: id,
  ext: "mp3",
  size: 3,
  dataUrl: `data:audio/mpeg;base64,${body}`,
  genre: "se",
  folder: "",
  addedAt: 1,
  ...extra,
});
const data = (projects = [], history = [], own = []) => ({ projects, history, own });

// 書き出して読み込むと、同じ中身に戻る（圧縮あり・なしの両方）
const full = data(
  [work("p1", "code 2", { submitKey: "k", requests: [{ text: "x" }] })],
  [ver("p1", 1), ver("p1", 2)],
  [sound("se-mine-o1", "AAAA", { label: "ジャンプ", folder: "敵" })],
);
const saved = backupFiles(
  { ...full, history: full.history.map((h, i) => ({ seq: 10 - i, ...h })) },
  123,
);
for (const zip of [makeZip(saved), await makeSmallZip(saved)]) {
  assert.deepEqual(readBackup(await readZip(zip)), full);
}
// 似たバージョンが並ぶので、よく縮む
const long = Array.from({ length: 200 }, (_, i) => `const line${i} = ${i} * 7;`).join("\n");
const many = data(
  [work("p1", long)],
  Array.from({ length: 100 }, (_, i) => ver("p1", i + 1, `${long}\n// ${i}`)),
);
const small = (await makeSmallZip(backupFiles(many))).length;
assert.ok(small < (long.length * 100) / 20, `縮んでいない: ${small}`);

// 壊れたもの・形のおかしいもの
await assert.rejects(async () => readBackup([]), /gg-backup\.json/);
assert.throws(
  () => readBackup([{ name: "gg-backup.json", data: new TextEncoder().encode('{"format":2}') }]),
  /再読み込み/,
);
const odd = readBackup(
  await readZip(
    makeZip(
      backupFiles(
        data(
          [work("p1", "a"), { key: 5, code: "b" }],
          [ver("p1", 1), { gameId: "p1", code: "x", savedAt: "だめ" }],
          [
            sound("se-mine-o1", "AAAA"),
            sound("../x", "AAAA"),
            sound("o1", "AAAA"),
            sound("bg-mine-o2", "AAAA", { genre: "bg" }),
          ],
        ),
      ),
    ),
  ),
);
assert.deepEqual([odd.projects.length, odd.history.length, odd.own.length], [1, 1, 1]);

let n = 0;
const ids = { makeKey: () => `new${++n}` };
const plan = (local, incoming) => planRestore(local, incoming, ids);
const nothing = { added: 0, updated: 0, kept: 0, both: 0, own: 0 };

// ない作品は足す（別のPCに移したとき）
let r = plan(data(), full);
assert.deepEqual(r, { ...full, counts: { ...nothing, added: 1, own: 1 } });
// もう一度読み込んでも何も変わらない
r = plan(full, full);
assert.deepEqual(r, { ...data(), counts: { ...nothing, kept: 1 } });

// 今のほうが進んでいる: 作品はそのまま。足りないバージョンだけ足す
const old = data([work("p1", "code 2", { updatedAt: 9 })], [ver("p1", 1), ver("p1", 2)]);
const ahead = data([work("p1", "code 3")], [ver("p1", 2), ver("p1", 3)]);
r = plan(ahead, old);
assert.deepEqual(r, { ...data([], [ver("p1", 1)]), counts: { ...nothing, kept: 1 } });
// バックアップのほうが進んでいる: 置き換える。鍵がなければ今の鍵を引き継ぐ
r = plan(data([work("p1", "code 2", { submitKey: "k" })], [ver("p1", 2)]), ahead);
assert.equal(r.projects[0].code, "code 3");
assert.equal(r.projects[0].submitKey, "k");
assert.deepEqual(r.history, [ver("p1", 3)]);
assert.equal(r.counts.updated, 1);
// タイトルを直しただけ（同じバージョンのコードを書き換えた）なら、あとで保存したほう
const renamed = data([work("p1", "code 2b", { updatedAt: 5 })], [ver("p1", 2, "code 2b")]);
assert.equal(plan(renamed, data([work("p1", "code 2")], [ver("p1", 2)])).counts.kept, 1);
assert.equal(plan(data([work("p1", "code 2")], [ver("p1", 2)]), renamed).counts.updated, 1);

// 両方が別々に進んでいる: 両方残す。同じバックアップをもう一度読み込んでも増えない
const mine = data([work("p1", "code 3")], [ver("p1", 1), ver("p1", 3)]);
const theirs = data([work("p1", "code 4")], [ver("p1", 1), ver("p1", 4)]);
r = plan(mine, theirs);
assert.equal(r.counts.both, 1);
assert.notEqual(r.projects[0].key, "p1");
assert.deepEqual(
  r.history.map((h) => [h.gameId, h.savedAt]),
  [
    [r.projects[0].key, 1],
    [r.projects[0].key, 4],
  ],
);
const both = data([...mine.projects, ...r.projects], [...mine.history, ...r.history]);
assert.deepEqual(plan(both, theirs), { ...data(), counts: { ...nothing, kept: 1 } });

// コードに書けない ID や、ジャンルとファイルが合わない素材は読まない
assert.deepEqual(
  odd.own.map((a) => a.id),
  ["se-mine-o1"],
);

// 素材: ID はコードに書いてあるので変えない。ない ID だけ足す
r = plan(
  data([], [], [sound("se-mine-a", "AAAA")]),
  data([work("p9", "x")], [], [sound("se-mine-a", "AAAA"), sound("se-mine-b", "AAAA")]),
);
assert.deepEqual(
  r.own.map((a) => a.id),
  ["se-mine-b"],
);

// お知らせ: 10個たまったか、1つでもあって7日たったとき
const DAY = 24 * 60 * 60 * 1000;
const now = 100 * DAY;
const versions = (count, at) => Array.from({ length: count }, () => ({ savedAt: at }));
assert.equal(backupDue([], { now }), 0);
assert.equal(backupDue(versions(3, now - DAY), { now }), 0);
assert.equal(backupDue(versions(10, now - DAY), { now }), 10);
assert.equal(backupDue(versions(1, now - 8 * DAY), { now }), 1);
assert.equal(backupDue(versions(20, now - 8 * DAY), { now, lastAt: now - DAY }), 0);
assert.equal(backupDue(versions(1, now - DAY), { now, lastAt: now - 8 * DAY }), 1);
assert.equal(backupDue(versions(10, now - DAY), { now, laterAt: now - 2 * DAY }), 0);
// スマホでは早めにすすめる
const phone = true;
assert.equal(backupDue(versions(4, now - DAY), { now, phone }), 0);
assert.equal(backupDue(versions(5, now - DAY), { now, phone }), 5);
assert.equal(backupDue(versions(1, now - 2 * DAY), { now, phone }), 1);
assert.equal(backupDue(versions(5, now - DAY), { now, phone, laterAt: now - 2 * DAY }), 0);

console.log("バックアップ: OK");
