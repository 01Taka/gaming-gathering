// ギャラリーで遊ばれた記録を受け取り、作品ごとの「分析」と「詳細な分析」を作る（Google Apps Script のウェブアプリ）。
// 使い方は同じフォルダの README.md を見てください。
// シートを部員に共有するときは「閲覧者」にする。編集者にすると、このコードを書き換えられる。

// このファイルの版（日付。同じ日に2回変えたら 2026-12-25.2 のようにする）。中身を変えたら、かならず変える。
// 記録の1行ごとに残し、どの版で受け取ったかをあとで見分ける
const VERSION = "2026-12-25";

const SITE_URL = "https://01taka.github.io/gaming-gathering/"; // スクリプト プロパティ SITE_URL があれば、そちらを使う

const SHEET_LOG = "記録";
const SHEET_SHORT = "分析";
const SHEET_FULL = "詳細な分析";
// 記録は列の順番で読み書きする。並べ替えたり、途中に足したりしない（足すなら右はし）
const LOG_HEADERS = [
  "受信日時",
  "始めた日時",
  "秒", // 「スタート！」から結果画面か、閉じるまで
  "星",
  "何回目", // ギャラリーで開いてから
  "通算", // その端末で、その作品を遊んだ回数
  "種類", // 遊んだ / いいね / いいね取り消し
  "作品",
  "作品の ver",
  "終わり方", // 最後まで / 時間切れ / 途中でやめた / エラー
  "クリア",
  "端末の種類", // PC / スマホ
  "端末の目印", // 作品ごとに変わる、でたらめな文字
  "記録の番号", // 同じ番号の行は、集計で1件にする
  "Apps Script の版",
];
const TEXT_FROM = 7; // ここから右は文字のまま入れる（目印などが数や日付に変わらないように）
const KINDS = { play: "遊んだ", like: "いいね", unlike: "いいね取り消し" };
const ENDS = { done: "最後まで", timeup: "時間切れ", quit: "途中でやめた", error: "エラー" };
const DEVICES = { pc: "PC", phone: "スマホ" };

const MAX_ITEMS = 20;
const RATE_ALL = 3000; // 1時間に受け取る記録の数（いたずらで埋まらないように）
const DAY = 24 * 60 * 60 * 1000;
/** 同じ端末が同じ作品を、終わってからこの時間のうちにまた遊んだ分は、1つにまとめて数える */
const BUNDLE_MS = 3 * 60 * 1000;
/** 割合や平均は、使う記録がこの数になるまで出さない */
const ENOUGH = 10;

/** 最初に1回だけ手で実行する（何度実行してもよい）: シートを作り、1時間ごとの集計を予約して、1回集計する */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const log = book.getSheetByName(SHEET_LOG) || book.insertSheet(SHEET_LOG);
  log.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]).setFontWeight("bold");
  log.setFrozenRows(1);
  for (const name of [SHEET_SHORT, SHEET_FULL])
    if (!book.getSheetByName(name)) book.insertSheet(name);
  if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === "analyze"))
    ScriptApp.newTrigger("analyze").timeBased().everyHours(1).create();
  analyze();
}

// ---------------- 受け取る ----------------

/** 動いているかの確認用（ブラウザで URL を開くと、版が出る） */
function doGet() {
  return json({ ok: true, version: VERSION });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    // 混んでいて待ちきれなかったときも JSON で返す（ギャラリーはあとで送り直す）
    if (!lock.tryLock(20000)) return json({ ok: false, error: "busy" });
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const given = Array.isArray(body.records) ? body.records.slice(0, MAX_ITEMS) : [];
    // 形のおかしいものは捨てる。送り直されても同じなので、受け取ったことにする
    const now = new Date();
    const rows = given.map((r) => rowOf(r, now)).filter(Boolean);
    if (rows.length) {
      if (!allowed(rows.length)) return json({ ok: false, error: "too many" });
      const log = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_LOG);
      if (!log) return json({ ok: false, error: "setup を先に実行してください" });
      append(log, rows);
    }
    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** 送られた1件を、シートの1行にする。形がおかしければ null */
function rowOf(r, now) {
  if (!r || typeof r !== "object") return null;
  const has = (table, key) => typeof key === "string" && Object.hasOwn(table, key);
  if (!has(KINDS, r.kind) || !has(DEVICES, r.device)) return null;
  if (!/^(samples\/)?[a-z0-9][a-z0-9-]{1,39}$/.test(r.work)) return null;
  if (!/^[0-9a-f]{16}$/.test(r.mark) || !/^[0-9a-f]{16}$/.test(r.id)) return null;
  const play = r.kind === "play";
  if (play && !has(ENDS, r.end)) return null;
  const whole = (v, min, max) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
  // 時計が大きくずれた端末は、受け取った時刻にする
  const at = Number(r.startedAt);
  const startedAt =
    at > now.getTime() - 60 * DAY && at < now.getTime() + 60000 ? new Date(at) : now;
  const finished = r.end === "done" || r.end === "timeup";
  return [
    now,
    startedAt,
    play ? Math.max(0, Math.min(600, Math.round((Number(r.sec) || 0) * 10) / 10)) : "",
    play && finished ? whole(r.stars, 0, 3) : "",
    play ? whole(r.round, 1, 10000) : "",
    play ? whole(r.total, 1, 100000) : "",
    KINDS[r.kind],
    r.work,
    Number.isInteger(r.ver) && r.ver > 0 ? String(r.ver) : "",
    play ? ENDS[r.end] : "",
    play && finished ? (r.cleared === true ? "はい" : "いいえ") : "",
    DEVICES[r.device],
    r.mark,
    r.id,
    VERSION,
  ];
}

/** この1時間に受け取った数が、上限の中か */
function allowed(count) {
  const cache = CacheService.getScriptCache();
  const key = `rate-${Math.floor(Date.now() / 3600000)}`;
  const used = Number(cache.get(key)) || 0;
  if (used + count > RATE_ALL) return false;
  cache.put(key, String(used + count), 3600);
  return true;
}

function append(sheet, rows) {
  const last = sheet.getLastRow();
  room(sheet, last + rows.length, LOG_HEADERS.length);
  sheet
    .getRange(last + 1, TEXT_FROM, rows.length, LOG_HEADERS.length - TEXT_FROM + 1)
    .setNumberFormat("@");
  sheet.getRange(last + 1, 1, rows.length, LOG_HEADERS.length).setValues(rows);
}

/** シートの行と列が足りなければ足す */
function room(sheet, rows, cols) {
  const lackRows = rows - sheet.getMaxRows();
  if (lackRows > 0) sheet.insertRowsAfter(sheet.getMaxRows(), lackRows);
  const lackCols = cols - sheet.getMaxColumns();
  if (lackCols > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), lackCols);
}

// ---------------- 集計する ----------------

/** 1時間ごとに動く: 「分析」と「詳細な分析」を作り直す */
function analyze() {
  const works = readWorks(); // 読めなければ、ここで止まる（前の分析が残る）
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const log = book.getSheetByName(SHEET_LOG);
  const count = log.getLastRow() - 1;
  const rows = count > 0 ? log.getRange(2, 1, count, LOG_HEADERS.length).getValues() : [];
  const { short, full } = tables(works, rows.map(recordOf));
  write(book.getSheetByName(SHEET_SHORT), SHORT, short);
  write(book.getSheetByName(SHEET_FULL), FULL, full);
}

/** 公開している作品の一覧（ビルドが作る works.json）: [{ key, title, author, ver }] */
function readWorks() {
  const site = PropertiesService.getScriptProperties().getProperty("SITE_URL") || SITE_URL;
  const url = `${site.replace(/\/*$/, "/")}works.json`;
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200)
    throw new Error(`作品の一覧を読めませんでした（${res.getResponseCode()}）: ${url}`);
  return JSON.parse(res.getContentText()).works;
}

/** シートの1行 → 計算に使う形 */
function recordOf(row) {
  const [, startedAt, sec, stars, round, total, kind, work, ver, end, cleared, device, mark, id] =
    row;
  return {
    at: new Date(startedAt).getTime(),
    sec: Number(sec) || 0,
    stars: Number(stars) || 0,
    round: Number(round),
    total: Number(total),
    kind,
    work: String(work),
    ver: String(ver),
    finished: end === ENDS.done || end === ENDS.timeup,
    timeUp: end === ENDS.timeup,
    error: end === ENDS.error,
    cleared: cleared === "はい",
    device,
    mark: String(mark),
    id: String(id),
  };
}

function groupBy(list, keyOf) {
  const map = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

/**
 * 同じ番号の記録を1件にする。画面が隠れたときに「途中でやめた」と送り、戻って続きを遊ぶと同じ番号で送り直すため。
 * 終わりまで行ったものを優先し、どれも途中なら、長く遊んだほうを使う
 */
function unique(plays) {
  const ended = (p) => (p.finished || p.error ? 1 : 0);
  return [...groupBy(plays, (p) => p.id).values()].map((same) =>
    same.reduce((a, b) => ((ended(b) - ended(a) || b.sec - a.sec) > 0 ? b : a)),
  );
}

/**
 * 同じ端末が続けて遊んだ分をまとめる。数えた回が終わってから3分以内に始めた分が、同じまとまりになる。
 * 続けて遊んでも、3分は延びない
 */
function bundle(plays) {
  const bundles = [];
  for (const mine of groupBy(plays, (p) => p.mark).values()) {
    let now = null;
    let until = 0;
    for (const p of mine.sort((a, b) => a.at - b.at || a.total - b.total)) {
      if (!now || p.at > until) {
        now = [];
        until = p.at + p.sec * 1000 + BUNDLE_MS;
        bundles.push(now);
      }
      now.push(p);
    }
  }
  return bundles.map((all) => {
    const [first] = all;
    const finished = all.find((p) => p.finished) || null;
    const error = all.some((p) => p.error);
    return {
      first,
      finished,
      error,
      // 途中でやめた割合に使うのは、ギャラリーで開いて最初の回から始まるまとまりだけ
      opening: first.round === 1 && (finished !== null || !error),
      quit: !finished && !error,
      replayed: all.length > 1,
    };
  });
}

/** 今いいねを付けている端末の数。端末ごとに、いちばん新しい操作を見る */
function countLikes(likes) {
  return [...groupBy(likes, (l) => l.mark).values()].filter(
    (mine) => mine.reduce((a, b) => (b.at >= a.at ? b : a)).kind === KINDS.like,
  ).length;
}

const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
/** 割合や平均。数が少ないうちは出さない */
const enough = (list, calc) =>
  list.length === 0 ? "" : list.length < ENOUGH ? `まだ少ない（${list.length}件）` : calc(list);
const share = (list, test) => enough(list, (all) => all.filter(test).length / all.length);

/** まとまりから、シートに出す数字を計算する。firstOnly なら、時間と星は、その端末ではじめての回だけで計算する */
function numbers(bundles, firstOnly) {
  const openings = bundles.filter((b) => b.opening);
  const done = (
    firstOnly
      ? bundles.map((b) => b.first).filter((p) => p.finished)
      : bundles.map((b) => b.finished)
  ).filter(Boolean);
  const seconds = done.map((p) => p.sec).sort((a, b) => a - b);
  return {
    quit: share(openings, (b) => b.quit),
    sec: enough(seconds, mean),
    longSec: enough(seconds, (all) => all[Math.ceil(all.length * 0.9) - 1]),
    stars: enough(done, (all) => mean(all.map((p) => p.stars))),
    cleared: share(done, (p) => p.cleared),
    replayed: share(
      openings.filter((b) => b.first.finished),
      (b) => b.replayed,
    ),
    quitSec: enough(
      openings.filter((b) => b.quit),
      (all) => mean(all.map((b) => b.first.sec)),
    ),
    timeUp: share(done, (p) => p.timeUp),
    star0: share(done, (p) => p.stars === 0),
    star1: share(done, (p) => p.stars === 1),
    star2: share(done, (p) => p.stars === 2),
    star3: share(done, (p) => p.stars === 3),
    errors: bundles.filter((b) => b.error).length,
  };
}

const reach = (bundles) => ({
  plays: bundles.length,
  devices: new Set(bundles.map((b) => b.first.mark)).size,
});

/** 作品の一覧と記録から、2つのシートの中身を作る */
function tables(works, records) {
  const byWork = groupBy(records, (r) => r.work);
  const short = [];
  const full = [];
  const all = works.map((work) => {
    const mine = byWork.get(work.key) || [];
    const bundles = bundle(unique(mine.filter((r) => r.kind === KINDS.play)));
    return { work, bundles, likes: countLikes(mine.filter((r) => r.kind !== KINDS.play)) };
  });
  all.sort((a, b) => b.bundles.length - a.bundles.length);
  for (const { work, bundles, likes } of all) {
    const name = { title: clean(work.title), author: clean(work.author) };
    // 回数・いいね・端末は、全部の ver の合計。ほかの数字は、直す前の結果が混ざらないよう、今の ver だけ
    const ver = work.ver ? String(work.ver) : "";
    const isNow = (b) => b.first.ver === ver;
    const { plays, devices } = reach(bundles);
    const total = {
      ...name,
      ...numbers(bundles.filter(isNow), false),
      plays,
      devices,
      likes,
      likeRate:
        devices === 0 ? "" : devices < ENOUGH ? `まだ少ない（${devices}件）` : likes / devices,
    };
    short.push(total);
    full.push({ ...total, part: "全体" });

    const isFirst = (b) => b.first.total === 1;
    const isPc = (b) => b.first.device === DEVICES.pc;
    for (const [part, test, firstOnly] of [
      ["はじめての回", isFirst, true],
      ["PC ではじめての回", (b) => isFirst(b) && isPc(b), true],
      ["PC", isPc, false],
      ["スマホ", (b) => !isPc(b), false],
    ]) {
      const some = bundles.filter(test);
      if (some.length)
        full.push({ ...name, part, ...numbers(some.filter(isNow), firstOnly), ...reach(some) });
    }
    const vers = bundles.map((b) => Number(b.first.ver)).filter((v) => v && v < Number(ver));
    if (vers.length) {
      const last = Math.max(...vers);
      const some = bundles.filter((b) => Number(b.first.ver) === last);
      full.push({ ...name, part: `前の ver（${last}）`, ...numbers(some, false), ...reach(some) });
    }
  }
  return { short, full };
}

// ---------------- 書き出す ----------------

const COUNT = "0";
const PERCENT = "0%";
const DECIMAL = "0.0";
// [数字の名前, 見出し, 数字の出し方]
const WORK = [
  ["title", "作品", "@"],
  ["author", "作者", "@"],
];
const MAIN = [
  ["plays", "遊ばれた回数", COUNT],
  ["likes", "いいね", COUNT],
  ["quit", "途中でやめた割合", PERCENT],
  ["sec", "平均プレイ時間（秒）", DECIMAL],
  ["longSec", "長めに見た時間（秒）", DECIMAL],
  ["stars", "平均の星", DECIMAL],
  ["cleared", "クリアした割合", PERCENT],
];
const SHORT = [...WORK, ...MAIN];
const FULL = [
  ...WORK,
  ["part", "区分", "@"],
  ...MAIN,
  ["devices", "遊んだ端末の数", COUNT],
  ["likeRate", "いいねの割合", PERCENT],
  ["replayed", "もう一度遊んだ割合", PERCENT],
  ["quitSec", "やめるまでの時間（秒）", DECIMAL],
  ["timeUp", "時間切れで終わった割合", PERCENT],
  ["star0", "星0", PERCENT],
  ["star1", "星1", PERCENT],
  ["star2", "星2", PERCENT],
  ["star3", "星3", PERCENT],
  ["errors", "エラーで止まった回数", COUNT],
];

function write(sheet, columns, items) {
  const values = [
    columns.map(([, label]) => label),
    ...items.map((item) => columns.map(([name]) => (item[name] === undefined ? "" : item[name]))),
  ];
  sheet.clearContents();
  room(sheet, values.length, columns.length);
  if (items.length)
    sheet
      .getRange(2, 1, items.length, columns.length)
      .setNumberFormats(items.map(() => columns.map(([, , format]) => format)));
  sheet.getRange(1, 1, values.length, columns.length).setValues(values);
  sheet.getRange(1, 1, 1, columns.length).setFontWeight("bold");
  sheet.setFrozenRows(1);
  const time = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy/MM/dd HH:mm");
  sheet.getRange(1, 1).setNote(`${time} に集計`);
}

/** 式として動かないようにする（= + - @ で始まる文字の先頭に ' を付ける） */
function clean(v) {
  const s = String(v === undefined || v === null ? "" : v).slice(0, 100);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
