// 遊ばれた統計の受け口と集計（tools/play-stats/Code.gs）を、にせの Google のサービスの上で動かして確かめる（npm test）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { workKeyOf } from "../packages/shared/src/index.ts";

const CODE = readFileSync(new URL("../tools/play-stats/Code.gs", import.meta.url), "utf8");

const version = /^const VERSION = "(.*)";$/m.exec(CODE)?.[1];
assert.match(version, /^\d{4}-\d{2}-\d{2}(\.\d+)?$/, "VERSION は日付の形");

// ---------------- 作品の印 ----------------
assert.equal(workKeyOf("games/2026/2026-ivory-snail/block-puzzle-fgn386vu"), "fgn386vu");
assert.equal(workKeyOf("games/2026/2026-ivory-snail/fgn386vu-block-puzzle"), "fgn386vu", "前の形");
assert.equal(workKeyOf("games/2026/2026-ivory-snail/penki-battle"), "penki-battle");
assert.equal(workKeyOf("games/samples/apple-catch"), "samples/apple-catch");

// ---------------- にせの Google のサービス ----------------
function fakeSheet() {
  const rows = [];
  let maxRows = 5; // すぐ足りなくなるようにする
  let maxCols = 3;
  return {
    rows,
    getLastRow: () => rows.length,
    getMaxRows: () => maxRows,
    getMaxColumns: () => maxCols,
    insertRowsAfter: (_, n) => (maxRows += n),
    insertColumnsAfter: (_, n) => (maxCols += n),
    clearContents: () => (rows.length = 0),
    setFrozenRows() {},
    getRange(row, col, height = 1, width = 1) {
      const inside = () =>
        assert.ok(row + height - 1 <= maxRows && col + width - 1 <= maxCols, "シートの外");
      const range = {
        getValues: () =>
          rows
            .slice(row - 1, row - 1 + height)
            .map((r) => Array.from({ length: width }, (_, i) => r[col - 1 + i] ?? "")),
        setValues(values) {
          inside();
          assert.equal(values.length, height);
          values.forEach((v, y) => {
            assert.equal(v.length, width);
            rows[row - 1 + y] = v;
          });
          return range;
        },
        setNumberFormat: () => (inside(), range),
        setNumberFormats: () => (inside(), range),
        setFontWeight: () => range,
        setNote: () => range,
      };
      return range;
    },
  };
}

function start(works) {
  const sheets = {};
  const triggers = [];
  const cache = new Map();
  const site = { status: 200 };
  const context = vm.createContext({
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (n) => sheets[n] ?? null,
        insertSheet: (n) => {
          const sheet = fakeSheet();
          sheet.insertColumnsAfter(3, 20);
          return (sheets[n] = sheet);
        },
      }),
    },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: (name) => ({
        timeBased: () => ({
          everyHours: () => ({ create: () => triggers.push({ getHandlerFunction: () => name }) }),
        }),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    CacheService: {
      getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    UrlFetchApp: {
      fetch: (url) => {
        assert.equal(url, "https://01taka.github.io/gaming-gathering/works.json");
        return {
          getResponseCode: () => site.status,
          getContentText: () => JSON.stringify({ works }),
        };
      },
    },
    Utilities: { formatDate: () => "2026/12/25 10:00" },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (text) => ({ setMimeType: () => JSON.parse(text) }),
    },
  });
  vm.runInContext(CODE, context);
  context.setup();
  context.setup(); // もう一度実行しても、予約は増えない
  assert.equal(triggers.length, 1);
  /** シートを { 見出し: 値 } の行にして読む */
  const read = (name) => {
    const [head, ...rows] = sheets[name].rows;
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  };
  return {
    site,
    sheets,
    read,
    analyze: () => context.analyze(),
    post: (records) => context.doPost({ postData: { contents: JSON.stringify({ records }) } }),
    get: () => context.doGet(),
  };
}

// ---------------- 記録を作る ----------------
const WORK = { key: "k7q2xm4p", title: "=作品", author: "2026-maple-otter", ver: 2 };
const T0 = Date.now() - 24 * 3600 * 1000;
const MIN = 60 * 1000;
let serial = 0;
const id = (n) => n.toString(16).padStart(16, "0");
const play = (person, min, more = {}) => ({
  id: id(++serial),
  kind: "play",
  work: WORK.key,
  ver: 2,
  end: "done",
  cleared: true,
  stars: 2,
  sec: 30,
  round: 1,
  total: 1,
  device: "pc",
  mark: id(1000 + person),
  startedAt: T0 + min * MIN,
  ...more,
});
const quit = { end: "quit", cleared: false, stars: 0, sec: 5 };
/** 記録を送って集計し、「分析」の1行と「詳細な分析」の区分ごとの行を返す */
function result(records, works = [WORK]) {
  const app = start(works);
  for (let i = 0; i < records.length; i += 20)
    assert.equal(app.post(records.slice(i, i + 20)).ok, true);
  app.analyze();
  const full = app.read("詳細な分析");
  return {
    app,
    short: app.read("分析")[0],
    part: (name) => full.find((r) => r["区分"].startsWith(name)),
  };
}
const people = (n, make) => Array.from({ length: n }, (_, i) => make(i));

{
  // 受け取った形
  const app = start([WORK]);
  assert.deepEqual(app.get(), { ok: true, version });
  assert.equal(app.post([play(1, 0, { stars: 9, sec: 1e9 })]).ok, true);
  const [row] = app.read("記録");
  assert.equal(row["星"], 3);
  assert.equal(row["秒"], 600);
  assert.equal(row["終わり方"], "最後まで");
  assert.equal(row["Apps Script の版"], version);
  // おかしな記録は捨てるが、送り直しが続かないよう ok を返す
  const bad = [
    null,
    play(1, 0, { work: "=1+1" }),
    play(1, 0, { mark: "x" }),
    play(1, 0, { id: undefined }),
    play(1, 0, { end: "toString" }),
    play(1, 0, { kind: "constructor" }),
  ];
  assert.equal(app.post(bad).ok, true);
  assert.equal(app.read("記録").length, 1);
  // 時計がずれた端末は、受け取った時刻になる
  app.post([play(1, 0, { startedAt: 0 })]);
  assert.ok(Date.now() - app.read("記録")[1]["始めた日時"] < 10000);
  // 1時間に受け取る数には上限がある
  let last;
  for (let i = 0; i < 151; i++) last = app.post(people(20, (n) => play(n, 0)));
  assert.equal(last.ok, false);
}
{
  // 数が少ないうちは、割合や平均を出さない
  const { short } = result(people(9, (i) => play(i, 0)));
  assert.equal(short["作品"], "'=作品", "式として動かない");
  assert.equal(short["遊ばれた回数"], 9);
  assert.equal(short["平均プレイ時間（秒）"], "まだ少ない（9件）");
  const empty = result([]).short;
  assert.equal(empty["遊ばれた回数"], 0);
  assert.equal(empty["平均の星"], "");
}
{
  // 平均プレイ時間は、最後まで遊んだ回だけ。長めに見た時間は、10回中9回が収まる時間
  const { short, part } = result([
    ...people(10, (i) =>
      play(i, 0, {
        sec: (i + 1) * 5,
        stars: i < 5 ? 0 : 3,
        cleared: i >= 5,
        end: i < 2 ? "timeup" : "done",
      }),
    ),
    ...people(10, (i) => play(50 + i, 0, quit)),
  ]);
  assert.equal(short["遊ばれた回数"], 20);
  assert.equal(short["途中でやめた割合"], 0.5);
  assert.equal(short["平均プレイ時間（秒）"], 27.5);
  assert.equal(short["長めに見た時間（秒）"], 45);
  assert.equal(short["平均の星"], 1.5);
  assert.equal(short["クリアした割合"], 0.5);
  const all = part("全体");
  assert.equal(all["やめるまでの時間（秒）"], 5);
  assert.equal(all["時間切れで終わった割合"], 0.2);
  assert.deepEqual([all["星0"], all["星1"], all["星2"], all["星3"]], [0.5, 0, 0, 0.5]);
}
{
  // 3分のルール: 終わってから3分以内にまた遊んだ分は1回。使うのは、最初に最後まで遊んだ回
  const { short, part } = result([
    ...people(10, (i) => play(i, 0, { stars: 1 })),
    // 30秒遊び、終わって2分後にもう一度。星3でも、前の回を使う
    ...people(10, (i) => play(i, 2.5, { stars: 3, round: 2, total: 2 })),
    // 数えた回が終わってから3分を過ぎたら、新しい1回（続けて遊んでも延びない）
    play(0, 3.6, { stars: 1, round: 3, total: 3 }),
  ]);
  assert.equal(short["遊ばれた回数"], 11);
  assert.equal(short["平均の星"], 1);
  assert.equal(part("全体")["もう一度遊んだ割合"], 1);
  assert.equal(part("全体")["遊んだ端末の数"], 10);
}
{
  // 間違えて閉じても、3分以内に開き直して最後まで遊べば「やめていない」
  const again = result([
    ...people(10, (i) => play(i, 0, quit)),
    ...people(10, (i) => play(i, 1, { total: 2 })),
  ]);
  assert.equal(again.short["遊ばれた回数"], 10);
  assert.equal(again.short["途中でやめた割合"], 0);
  assert.equal(again.short["平均の星"], 2);
  // 「はじめての回」の星は、本当にはじめての回だけ
  assert.equal(again.part("はじめての回")["平均の星"], "");
  // 結果のあと、うっかり「もう一度」を押して閉じた分は、時間があいても割合に入れない
  const slip = result([
    ...people(10, (i) => play(i, 0)),
    ...people(10, (i) => play(i, 60, { ...quit, round: 2, total: 2 })),
  ]);
  assert.equal(slip.short["遊ばれた回数"], 20);
  assert.equal(slip.short["途中でやめた割合"], 0);
  // エラーは、途中でやめた割合に入れない。何回止まっても1件
  const broken = { end: "error", cleared: false, stars: 0 };
  const errors = result([
    ...people(10, (i) => play(i, 0)),
    play(90, 0, broken),
    play(90, 1, { ...broken, total: 2 }),
  ]);
  assert.equal(errors.short["途中でやめた割合"], 0);
  assert.equal(errors.part("全体")["エラーで止まった回数"], 1);
}
{
  // 画面が隠れたときの「途中でやめた」は、続きを遊んで送り直した記録に替わる。届く順番は問わない
  const pairs = people(10, (i) => {
    const done = play(i, 0);
    const hidden = { ...done, ...quit };
    return i % 2 ? [done, hidden] : [hidden, done];
  });
  const { short } = result(pairs.flat());
  assert.equal(short["遊ばれた回数"], 10);
  assert.equal(short["途中でやめた割合"], 0);
  assert.equal(short["平均プレイ時間（秒）"], 30);
}
{
  // 今の ver だけで計算する。回数は全部の ver の合計。PC とスマホ、前の ver を分ける
  const { short, part } = result([
    ...people(10, (i) => play(i, 0, { ver: 1, stars: 0 })),
    ...people(10, (i) => play(20 + i, 0, { stars: 3 })),
    ...people(10, (i) => play(40 + i, 0, { stars: 1, device: "phone" })),
  ]);
  assert.equal(short["遊ばれた回数"], 30);
  assert.equal(short["平均の星"], 2);
  assert.equal(part("PC ではじめての回")["平均の星"], 3);
  assert.equal(part("スマホ")["平均の星"], 1);
  assert.equal(part("前の ver（1）")["平均の星"], 0);
  assert.equal(part("前の ver（1）")["遊ばれた回数"], 10);
}
{
  // いいねは、端末ごとにいちばん新しい操作。公開していない作品の記録は出さない
  const like = (person, min, kind) => ({ ...play(person, min), kind });
  const { app, short, part } = result([
    ...people(10, (i) => play(i, 0)),
    like(1, 1, "like"),
    like(2, 1, "like"),
    like(2, 2, "unlike"),
    like(3, 1, "like"),
    like(3, 2, "unlike"),
    like(3, 3, "like"),
    play(1, 0, { work: "z9z9z9z9" }),
  ]);
  assert.equal(short["いいね"], 2);
  assert.equal(part("全体")["いいねの割合"], 0.2);
  assert.equal(app.read("分析").length, 1);
  // 作品の一覧を読めないときは、前の分析を残す
  app.site.status = 404;
  assert.throws(() => app.analyze(), /作品の一覧/);
  assert.equal(app.read("分析").length, 1);
}
console.log("遊ばれた統計（受け取りと集計）: OK");
