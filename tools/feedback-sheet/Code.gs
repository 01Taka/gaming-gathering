// 制作ページから送られる「AIの改善案」と「できない」答えを受け取って、このスプレッドシートにためる。
// 使い方は同じフォルダの README.md を見てください。

const SHEET_INBOX = "受信";
const SHEET_SUMMARY = "要望の一覧";
const OLD_SUMMARY = "要望の集計"; // 前の版の名前（setup で名前を変える）
// 列は見出しの名前で探す。部員が列を並べ替えたり隠したりしても動く（見出しの文字だけは変えない）。
// setup はこの順に並べ直す（知らない列は右へ）。左から「何を作るか → なぜ → どの作品か → 元の文」の順
const HEADERS = [
  "受信日時",
  "状態", // 部員が選ぶ: 未対応 / 対応中 / 対応済み / 見送り
  "種類", // 改善案 / できない
  "ほしい機能", // あれば楽になる API の案
  "妥協した点・作れない理由", // 改善案なら妥協した点、できない なら作れない理由
  "やりたいこと", // 生徒が作りたかったこと
  "使い方の例", // できない だけ
  "対応メモ", // 部員が自由に書く
  "タイトル",
  "作品ID",
  "メンバーID",
  "ver",
  "エンジン", // 送ったときのエンジンのバージョン（「できない」が今もできないかを見分ける）
  "本文", // AI が書いたそのまま（取り出しに失敗したときの元）
  "目印", // 二重送信を見分ける
];
// 前の版にあって、今は使わない列（setup で中身ごと消す）
const DROPPED_HEADERS = ["要望の目印"];
// 文字のまま入れる列（目印などが数や日付に変わると、重複の確認が効かなくなる）
const TEXT_HEADERS = ["目印", "作品ID", "メンバーID", "ver", "エンジン"];
const STATES = ["未対応", "対応中", "対応済み", "見送り"];
// 本文の中の見出し（「やりたいこと: …」など）と、入れる列
const FIELDS = [
  ["やりたいこと", "やりたいこと"],
  ["妥協した点", "妥協した点・作れない理由"],
  ["作れない理由", "妥協した点・作れない理由"],
  ["ほしい機能", "ほしい機能"],
  ["使い方の例", "使い方の例"],
];
const MAX_ITEMS = 20;
const MAX_TEXT = 4000;

/** 最初に1回だけ手で実行する（列を変えた版に更新したときも1回）: シートと見出し・一覧の式を作る */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const inbox = book.getSheetByName(SHEET_INBOX) || book.insertSheet(SHEET_INBOX);
  // 前の版の列を消し、足りない列を足してから、決まった順に並べ直す
  for (const name of DROPPED_HEADERS) {
    const at = headerRow(inbox).indexOf(name);
    if (at >= 0) inbox.deleteColumn(at + 1);
  }
  ensureHeaders(inbox);
  HEADERS.forEach((name, i) => {
    const at = headerRow(inbox).indexOf(name) + 1;
    if (at !== i + 1) inbox.moveColumns(inbox.getRange(1, at, 1, 1), i + 1);
  });
  const cols = ensureHeaders(inbox);
  inbox.getRange(1, 1, 1, inbox.getLastColumn()).setFontWeight("bold");
  inbox.setFrozenRows(1);
  const rows = inbox.getMaxRows();
  for (const name of TEXT_HEADERS) inbox.getRange(1, cols[name], rows, 1).setNumberFormat("@");
  // 状態の列は選ぶだけにする
  inbox
    .getRange(2, cols["状態"], rows - 1, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATES, true).build());
  const last = inbox.getLastRow();
  if (last > 1) {
    // 前の版で状態が空のまま入った行は 未対応 にそろえる
    const range = inbox.getRange(2, cols["状態"], last - 1, 1);
    range.setValues(range.getValues().map((r) => [r[0] === "" ? "未対応" : r[0]]));
    // 前の版で入った行は、本文から「やりたいこと」などを取り出して埋める（空の欄だけ）
    const texts = inbox.getRange(2, cols["本文"], last - 1, 1).getValues();
    for (const [name, column] of FIELDS) {
      const cells = inbox.getRange(2, cols[column], last - 1, 1);
      const now = cells.getValues();
      cells.setValues(
        now.map((r, i) => [r[0] !== "" ? r[0] : clean(fieldsOf(String(texts[i][0]))[name], 1000)]),
      );
    }
  }
  const summary =
    book.getSheetByName(SHEET_SUMMARY) ||
    (book.getSheetByName(OLD_SUMMARY) && book.getSheetByName(OLD_SUMMARY).setName(SHEET_SUMMARY)) ||
    book.insertSheet(SHEET_SUMMARY);
  summary.clear();
  // 対応が済んでいない要望を、新しい順に。列を範囲で指すので、受信の列を並べ替えても合ったまま
  const col = (name) => `${SHEET_INBOX}!${letter(cols[name])}2:${letter(cols[name])}`;
  const pick = [
    "ほしい機能",
    "妥協した点・作れない理由",
    "やりたいこと",
    "種類",
    "状態",
    "タイトル",
    "受信日時",
  ];
  const labels = pick.map((name, i) => `Col${i + 1} '${name}'`).join(", ");
  const at = (name) => `Col${pick.indexOf(name) + 1}`;
  summary
    .getRange("A1")
    .setFormula(
      `=QUERY({${pick.map(col).join(", ")}}, "select ${pick.map(at).join(", ")} where ${at("受信日時")} is not null and (${at("状態")} is null or ${at("状態")} = '未対応' or ${at("状態")} = '対応中') order by ${at("受信日時")} desc label ${labels}", 0)`,
    );
  summary.setFrozenRows(1);
}

function headerRow(sheet) {
  const width = Math.max(sheet.getLastColumn(), 1);
  return sheet
    .getRange(1, 1, 1, width)
    .getValues()[0]
    .map((v) => String(v).trim());
}

/** 1行目の見出しを読み、ない見出しを右はしに足す。見出し → 列番号（1から） */
function ensureHeaders(sheet) {
  const width = Math.max(sheet.getLastColumn(), 1);
  const row = sheet
    .getRange(1, 1, 1, width)
    .getValues()[0]
    .map((v) => String(v).trim());
  const cols = {};
  row.forEach((name, i) => {
    if (name && !cols[name]) cols[name] = i + 1;
  });
  // 前の版の見出しを今の名前に（F列が「学籍番号」だったころのシート）
  if (!cols["メンバーID"] && cols["学籍番号"]) {
    sheet.getRange(1, cols["学籍番号"]).setValue("メンバーID");
    cols["メンバーID"] = cols["学籍番号"];
  }
  let next = row.every((n) => !n) ? 1 : row.length + 1;
  for (const name of HEADERS) {
    if (cols[name]) continue;
    sheet.getRange(1, next).setValue(name);
    cols[name] = next++;
  }
  return cols;
}

/** 列番号 → 列の文字（1 → A、27 → AA） */
function letter(n) {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** 本文から「やりたいこと: …」などを取り出す。見出しの後ろから、次の見出しの前まで（使い方の例は数行あってよい） */
function fieldsOf(text) {
  const names = FIELDS.map((f) => f[0]);
  const re = new RegExp(`(?:^|\\n|/)\\s*[-・*]?\\s*(${names.join("|")})\\s*[:：]`, "g");
  const marks = [];
  let m;
  while ((m = re.exec(text))) marks.push({ name: m[1], from: m.index + m[0].length, at: m.index });
  const out = {};
  marks.forEach((mk, i) => {
    if (out[mk.name] !== undefined) return;
    const to = i + 1 < marks.length ? marks[i + 1].at : text.length;
    out[mk.name] = text
      .slice(mk.from, to)
      .replace(/^[ \t]+|\s+$/g, "")
      .replace(/\s*\/$/, "");
  });
  return out;
}

/** 動いているかの確認用（ブラウザで URL を開くと ok と出る） */
function doGet() {
  return json({ ok: true });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    // 混んでいて待ちきれなかったときも JSON で返す（制作ページはあとで送り直す）
    if (!lock.tryLock(20000)) return json({ ok: false, error: "busy" });
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const items = Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : [];
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const inbox = book.getSheetByName(SHEET_INBOX);
    if (!inbox) return json({ ok: false, error: "setup を先に実行してください" });

    const cols = ensureHeaders(inbox);
    const width = inbox.getLastColumn();
    const last = inbox.getLastRow();
    const known = new Set(
      last > 1
        ? inbox
            .getRange(2, cols["目印"], last - 1, 1)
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
      const text = String(it.text === undefined || it.text === null ? "" : it.text);
      const parts = fieldsOf(text);
      const values = {
        受信日時: new Date(),
        状態: "未対応",
        種類: it.kind === "request" ? "できない" : "改善案",
        タイトル: clean(it.title, 100),
        ほしい機能: clean(parts["ほしい機能"] || it.wanted, 500),
        本文: clean(text, MAX_TEXT),
        作品ID: clean(it.gameId, 40),
        // 学籍番号は受け取らない（このシートは部員みんなが見る）。前の版の制作ページが送ってきても捨てる
        メンバーID: clean(it.memberId, 40),
        ver: clean(it.ver, 10),
        エンジン: clean(it.engine, 20),
        目印: fp,
      };
      for (const [name, column] of FIELDS) {
        if (column !== "ほしい機能" && parts[name]) values[column] = clean(parts[name], 1000);
      }
      const row = new Array(width).fill("");
      for (const name of Object.keys(values)) row[cols[name] - 1] = values[name];
      rows.push(row);
    }
    if (rows.length) inbox.getRange(last + 1, 1, rows.length, width).setValues(rows);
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
