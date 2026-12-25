// ギャラリーから作品へのコメントを受け取り、作者だけに見せる（Google Apps Script のウェブアプリ）。
// 使い方は同じフォルダの README.md を見てください。
// シートは管理者だけが開けるようにする。編集者は、このコードを書き換えられるうえ、だれ宛てのコメントも読める。

// このファイルの版（日付。同じ日に2回変えたら 2026-12-25.2 のようにする）。中身を変えたら、かならず変える
const VERSION = "2026-12-25";

const SITE_URL = "https://p-kenn.github.io/gaming-gathering/"; // スクリプト プロパティ SITE_URL があれば、そちらを使う

const SHEET_COMMENTS = "コメント";
const SHEET_BLOCKED = "止める端末";
const SHEET_KEYS = "作品の鍵"; // 提出の中継のスプレッドシートにある。読むだけで、書き込まない
// 列の順番で読み書きする。並べ替えたり、途中に足したりしない（足すなら右はし）
const HEADERS = [
  "受信日時",
  "状態", // 表示 / 作者が消した / 管理者が消した。「表示」のものだけが作者に見える
  "種類",
  "コメント",
  "タイトル", // 管理者が読むため（照合には使わない）
  "作者", // 書いたときの、作者のメンバーID
  "作品ID",
  "作品の ver",
  "遊んだ結果",
  "端末の種類",
  "書いた人", // 名乗ったメンバーID（本人かは確かめていない）。なければ空
  "端末の目印", // でたらめな文字。作者には返さない
  "コメントの番号", // 送り直しで二重にならないように
  "鍵のハッシュ", // 書いたときの、作品の鍵のハッシュ。作者には返さない
  "Apps Script の版",
];
const COL = Object.fromEntries(HEADERS.map((name, i) => [name, i]));
const SHOWN = "表示";
const HIDDEN_BY_AUTHOR = "作者が消した";
const HIDDEN_BY_ADMIN = "管理者が消した";
// 種類の言葉は、apps/site/comment-kinds.ts と同じ
const KINDS = {
  good: "おもしろかった",
  idea: "こうするともっと良くなりそう",
  bug: "うまく動かなかった",
};
const DEVICES = { pc: "PC", phone: "スマホ" };

const MAX_TEXT = 200;
const MAX_WORKS = 100; // 1回に読める作品の数
const MAX_LIST = 50; // 1つの作品で返すコメントの数（新しいものから）
const HOUR = 60 * 60 * 1000;
// 送りすぎ防止
const RATE_DEVICE = 10; // 1つの端末から、1時間に
const RATE_WORK = 5; // 1つの端末から同じ作品へ、24時間に
const RATE_ALL = 200; // 全部で、1時間に

const MEMBER_ID_RE = /^(?=.*-)[a-z0-9][a-z0-9-]{2,39}$/;
const GAME_ID_RE = /^[a-z](?=[a-z0-9]*\d)[a-z0-9]{7}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
const MARK_RE = /^[0-9a-f]{16}$/;

/** 最初に1回だけ手で実行する（何度実行してもよい）: シートを作る */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const comments = book.getSheetByName(SHEET_COMMENTS) || book.insertSheet(SHEET_COMMENTS);
  if (comments.getMaxColumns() < HEADERS.length)
    comments.insertColumnsAfter(
      comments.getMaxColumns(),
      HEADERS.length - comments.getMaxColumns(),
    );
  comments.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight("bold");
  comments.setFrozenRows(1);
  comments
    .getRange("B2:B")
    .setDataValidation(
      SpreadsheetApp.newDataValidation()
        .requireValueInList([SHOWN, HIDDEN_BY_AUTHOR, HIDDEN_BY_ADMIN], true)
        .build(),
    );
  const blocked = book.getSheetByName(SHEET_BLOCKED) || book.insertSheet(SHEET_BLOCKED);
  blocked
    .getRange(1, 1, 1, 2)
    .setValues([["端末の目印", "メモ"]])
    .setFontWeight("bold");
  blocked.getRange("A:A").setNumberFormat("@");
  blocked.setFrozenRows(1);
}

/** 設定を確かめる: エディタで選んで「実行」し、実行ログを見る。何も書き込まない */
function checkSetup() {
  if (!prop("COMMENT_PASSPHRASE"))
    throw new Error("スクリプト プロパティ COMMENT_PASSPHRASE がありません");
  commentSheet();
  const keys = readKeys();
  const works = fetchWorks();
  const ready = works.filter((w) => keys.has(`${w.member}\n${w.key}`)).length;
  console.log(
    `OK: コメントを受け付けられます（公開中 ${works.length} 本、鍵のある作品 ${ready} 本）`,
  );
}

// ---------------- 受け取る ----------------

/** 動いているかの確認用（ブラウザで URL を開くと、版が出る） */
function doGet() {
  return json({ ok: true, version: VERSION });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return json(fail("invalid", "JSON ではありません"));
  }
  const failed = (err) => {
    console.error(err);
    return json(fail("server", "コメントの受け口で問題が起きました。部員に知らせてください。"));
  };
  // 読むだけなら、順番待ちをしない
  if (body.action === "list") {
    try {
      return json(handleList(body));
    } catch (err) {
      return failed(err);
    }
  }
  const lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(20000))
      return json(fail("busy", "混み合っています。少し待ってから、もう一度送ってください。"));
    if (body.action === "add") return json(handleAdd(body));
    if (body.action === "hide") return json(handleHide(body));
    return json(fail("invalid", "知らない action です"));
  } catch (err) {
    return failed(err);
  } finally {
    SpreadsheetApp.flush(); // 書き込みを済ませてから、次の人に順番をゆずる
    lock.releaseLock();
  }
}

/**
 * 書く: { action: "add", passphrase, id, author, gameId, kind, text, ver, result, device, mark, from }
 * author は作者のメンバーID、from は書いた人が名乗るメンバーID（なければ ""）
 */
function handleAdd(body) {
  const passphrase = prop("COMMENT_PASSPHRASE");
  if (!passphrase) return fail("setup", "コメントの準備ができていません（部員に知らせてください）");
  const given = String(body.passphrase || "").trim();
  if (given !== passphrase)
    return fail("passphrase", given ? "合言葉が違います" : "サークルの合言葉を入れてください");

  const { id, author, gameId, kind, device, mark } = body;
  const from = String(body.from || "");
  const text = plain(body.text);
  if (
    !test(MARK_RE, id) ||
    !test(MARK_RE, mark) ||
    !test(MEMBER_ID_RE, author) ||
    !test(GAME_ID_RE, gameId) ||
    !has(KINDS, kind) ||
    !has(DEVICES, device) ||
    (from && !MEMBER_ID_RE.test(from))
  )
    return fail("invalid", "コメントの形が正しくありません");
  if (!text) return fail("invalid", "コメントを書いてください");
  if (text.length > MAX_TEXT) return fail("invalid", `コメントは ${MAX_TEXT} 文字までです`);

  const sheet = commentSheet();
  const rows = readRows(sheet);
  // 届いたのに返事だけが届かず、送り直したもの
  if (rows.some((r) => String(r[COL["コメントの番号"]]) === id)) return { ok: true, id };

  const full = fail("rate", "コメントが多すぎます。時間をあけてから、もう一度送ってください。");
  if (isBlocked(mark)) return full; // 止められていると分かると、目印を作り直されてしまう
  const now = Date.now();
  const recent = (ms) => rows.filter((r) => now - new Date(r[COL["受信日時"]]).getTime() < ms);
  const mine = (r) => String(r[COL["端末の目印"]]) === mark;
  if (
    recent(HOUR).length >= RATE_ALL ||
    recent(HOUR).filter(mine).length >= RATE_DEVICE ||
    recent(24 * HOUR).filter((r) => mine(r) && String(r[COL["作品ID"]]) === gameId).length >=
      RATE_WORK
  )
    return full;

  const work = findWork(author, gameId);
  if (!work) return fail("notfound", "この作品には、まだコメントを送れません");
  const values = {
    受信日時: new Date(now),
    状態: SHOWN,
    種類: KINDS[kind],
    コメント: safe(text),
    タイトル: safe(plain(work.title).slice(0, 100)),
    作者: author,
    作品ID: gameId,
    "作品の ver": Number.isInteger(body.ver) && body.ver > 0 ? String(body.ver) : "",
    遊んだ結果: resultText(body.result),
    端末の種類: DEVICES[device],
    書いた人: from,
    端末の目印: mark,
    コメントの番号: id,
    鍵のハッシュ: readKeys().get(`${author}\n${gameId}`) || "",
    "Apps Script の版": VERSION,
  };
  const at = sheet.getLastRow() + 1;
  if (at > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);
  // 目印や ver が、数や日付に変わらないように
  sheet.getRange(at, 3, 1, HEADERS.length - 2).setNumberFormat("@");
  sheet.getRange(at, 1, 1, HEADERS.length).setValues([HEADERS.map((name) => values[name])]);
  return { ok: true, id };
}

/** 遊んだ結果: { cleared, timeUp, stars }。最後まで遊んでいなければ null */
function resultText(result) {
  if (!result || typeof result !== "object") return "途中まで";
  const stars = Math.max(0, Math.min(3, Math.round(Number(result.stars) || 0)));
  const end = result.timeUp === true ? "時間切れ" : result.cleared === true ? "クリア" : "失敗";
  return `${end} ★${stars}`;
}

// ---------------- 作者に見せる ----------------

/**
 * 読む: { action: "list", works: [{ memberId, gameId, key }] }
 * 鍵の合う作品の分だけを返す: { ok, works: [{ gameId, comments }] }
 */
function handleList(body) {
  const works = Array.isArray(body.works) ? body.works.slice(0, MAX_WORKS) : [];
  const keys = readKeys();
  const mine = works.map((w) => ownerOf(keys, w)).filter(Boolean);
  if (!mine.length) return { ok: true, works: [] };
  const rows = readRows(commentSheet());
  return {
    ok: true,
    works: mine.map((owner) => ({
      gameId: owner.gameId,
      comments: rows
        .filter((r) => r[COL["状態"]] === SHOWN && isFor(owner, r))
        .slice(-MAX_LIST)
        .reverse()
        .map(commentOf),
    })),
  };
}

/** 消す: { action: "hide", memberId, gameId, key, id }。行は残し、作者に見せなくする */
function handleHide(body) {
  const owner = ownerOf(readKeys(), body);
  if (!owner) return fail("key", "このブラウザから提出した作品ではないので、消せません");
  const sheet = commentSheet();
  const rows = readRows(sheet);
  const i = rows.findIndex((r) => String(r[COL["コメントの番号"]]) === body.id && isFor(owner, r));
  if (i < 0) return fail("notfound", "コメントが見つかりません");
  // 管理者が消したものは、そのままにする
  if (rows[i][COL["状態"]] === SHOWN)
    sheet.getRange(i + 2, COL["状態"] + 1).setValue(HIDDEN_BY_AUTHOR);
  return { ok: true, id: body.id };
}

/** 作品の鍵を確かめる。合えば { memberId, gameId, hash }、合わなければ null */
function ownerOf(keys, work) {
  const { memberId, gameId, key } = work || {};
  if (!test(MEMBER_ID_RE, memberId) || !test(GAME_ID_RE, gameId) || !test(KEY_RE, key)) return null;
  const hash = sha256(key);
  return keys.get(`${memberId}\n${gameId}`) === hash ? { memberId, gameId, hash } : null;
}

/**
 * その作者へのコメントか。作品ID だけでは決めない（ほかの人が、同じ作品ID で提出できるため）。
 * 作者のIDを変えたあとは鍵のハッシュが、鍵をなくして作り直したあとはメンバーIDが合う
 */
function isFor({ memberId, gameId, hash }, row) {
  return (
    String(row[COL["作品ID"]]) === gameId &&
    (String(row[COL["作者"]]) === memberId || String(row[COL["鍵のハッシュ"]]) === hash)
  );
}

/** 作者に返す形。端末の目印と鍵のハッシュは返さない */
function commentOf(r) {
  const kind = Object.keys(KINDS).find((name) => KINDS[name] === r[COL["種類"]]);
  return {
    id: String(r[COL["コメントの番号"]]),
    at: new Date(r[COL["受信日時"]]).getTime(),
    kind: kind || "good",
    text: String(r[COL["コメント"]]).replace(/^'(?=[=+\-@])/, ""), // safe で付けた ' を外す
    ver: String(r[COL["作品の ver"]]),
    result: String(r[COL["遊んだ結果"]]),
    device: String(r[COL["端末の種類"]]),
    from: String(r[COL["書いた人"]]),
  };
}

// ---------------- 下回り ----------------

const prop = (name) => (PropertiesService.getScriptProperties().getProperty(name) || "").trim();

function commentSheet() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_COMMENTS);
  if (!sheet) throw new Error("setup を先に実行してください（コメントのシートがありません）");
  return sheet;
}

function readRows(sheet) {
  const count = sheet.getLastRow() - 1;
  return count > 0 ? sheet.getRange(2, 1, count, HEADERS.length).getValues() : [];
}

function isBlocked(mark) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BLOCKED);
  const count = sheet ? sheet.getLastRow() - 1 : 0;
  if (count < 1) return false;
  return sheet
    .getRange(2, 1, count, 1)
    .getValues()
    .some(([v]) => String(v).trim() === mark);
}

/** 提出の中継の「作品の鍵」: 「メンバーID・作品ID」→ 鍵のハッシュ */
function readKeys() {
  const place = prop("KEY_SHEET");
  if (!place) throw new Error("スクリプト プロパティ KEY_SHEET がありません");
  const book = place.startsWith("https://")
    ? SpreadsheetApp.openByUrl(place)
    : SpreadsheetApp.openById(place);
  const sheet = book.getSheetByName(SHEET_KEYS);
  if (!sheet) throw new Error(`KEY_SHEET に「${SHEET_KEYS}」のシートがありません`);
  const count = sheet.getLastRow() - 1;
  const rows = count > 0 ? sheet.getRange(2, 1, count, 3).getValues() : [];
  return new Map(rows.map(([member, gameId, hash]) => [`${member}\n${gameId}`, String(hash)]));
}

/** 公開中の作品か。10分覚えておき、見つからなければ読み直す（公開されたばかりのことがある） */
function findWork(member, gameId) {
  const find = (works) => works.find((w) => w.member === member && w.key === gameId);
  const cache = CacheService.getScriptCache();
  const saved = cache.get("works");
  const found = saved && find(JSON.parse(saved));
  if (found) return found;
  const works = fetchWorks();
  try {
    cache.put("works", JSON.stringify(works), 600);
  } catch (err) {
    console.warn(err); // 大きすぎて覚えられないときは、毎回読む
  }
  return find(works);
}

/** 公開している作品の一覧（ビルドが作る works.json） */
function fetchWorks() {
  const url = `${(prop("SITE_URL") || SITE_URL).replace(/\/*$/, "/")}works.json`;
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200)
    throw new Error(`作品の一覧を読めませんでした（${res.getResponseCode()}）: ${url}`);
  return JSON.parse(res.getContentText())
    .works.filter((w) => w.member)
    .map(({ key, member, title }) => ({ key, member, title }));
}

const test = (re, v) => typeof v === "string" && re.test(v);
const has = (table, key) => typeof key === "string" && Object.hasOwn(table, key);

/** 改行のほかの、見えない文字を消す */
function plain(v) {
  return String(v === undefined || v === null ? "" : v)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
}

/** 式として動かないようにする（= + - @ で始まる文字の先頭に ' を付ける） */
const safe = (s) => (/^[=+\-@]/.test(s) ? "'" + s : s);

function sha256(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map((b) => ((b + 256) % 256).toString(16).padStart(2, "0"))
    .join("");
}

function fail(code, message) {
  return { ok: false, code, message };
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
