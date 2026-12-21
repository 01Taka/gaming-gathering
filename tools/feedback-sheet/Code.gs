// 制作ページから送られる「AIの改善案」と「できない」答えを受け取って、このスプレッドシートにためる。
// 使い方は同じフォルダの README.md を見てください。

const SHEET_INBOX = "受信";
const SHEET_SUMMARY = "要望の集計";
const HEADERS = [
  "受信日時",
  "目印",
  "種類",
  "作品ID",
  "タイトル",
  "メンバーID",
  "ver",
  "ほしい機能",
  "本文",
  "要望の目印",
  "対応メモ",
];
const MAX_ITEMS = 20;
const MAX_TEXT = 4000;

/** 最初に1回だけ手で実行する: シートと見出し・集計の式を作る */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const inbox = book.getSheetByName(SHEET_INBOX) || book.insertSheet(SHEET_INBOX);
  inbox.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight("bold");
  inbox.setFrozenRows(1);
  const summary = book.getSheetByName(SHEET_SUMMARY) || book.insertSheet(SHEET_SUMMARY);
  summary
    .getRange("A1")
    .setFormula(
      `=QUERY(${SHEET_INBOX}!A2:K, "select H, count(B), max(A) where H <> '' group by H order by count(B) desc label H 'ほしい機能', count(B) '件数', max(A) '最後に届いた日時'", 0)`,
    );
}

/** 動いているかの確認用（ブラウザで URL を開くと ok と出る） */
function doGet() {
  return json({ ok: true });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const inbox = book.getSheetByName(SHEET_INBOX);
    if (!inbox) return json({ ok: false, error: "setup を先に実行してください" });

    const last = inbox.getLastRow();
    const known = new Set(
      last > 1
        ? inbox
            .getRange(2, 2, last - 1, 1)
            .getValues()
            .map((r) => String(r[0]))
        : [],
    );
    const accepted = [];
    const duplicate = [];
    const rows = [];
    for (const it of items) {
      const fp = clean(it.fp, 64);
      if (!/^[0-9a-f]{8,64}$/.test(fp)) continue;
      if (known.has(fp)) {
        duplicate.push(fp);
        continue;
      }
      known.add(fp);
      accepted.push(fp);
      rows.push([
        new Date(),
        fp,
        it.kind === "request" ? "できない" : "改善案",
        clean(it.gameId, 40),
        clean(it.title, 100),
        // 学籍番号は受け取らない（このシートは部員みんなが見る）。前の版の制作ページが送ってきても捨てる
        clean(it.memberId, 40),
        clean(it.ver, 10),
        clean(it.wanted, 500),
        clean(it.text, MAX_TEXT),
        clean(it.wantedFp, 64),
        "",
      ]);
    }
    if (rows.length) inbox.getRange(last + 1, 1, rows.length, HEADERS.length).setValues(rows);
    return json({ ok: true, accepted, duplicate });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** 文字の長さをそろえ、式として動かないようにする（= + - @ で始まる文字の先頭に ' を付ける） */
function clean(v, max) {
  const s = String(v === undefined || v === null ? "" : v).slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
