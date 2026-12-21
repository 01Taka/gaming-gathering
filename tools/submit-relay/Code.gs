// ワンクリック提出の中継（Google Apps Script のウェブアプリ）。
// 制作ページの「🚀 提出する」と作品の移動を受け、作品の鍵を確かめてから、
// GitHub に作品を置き、GitHub Actions の「作品の提出」を動かす（action: submit / move / status / report）。
// GitHub のトークンを持つので、改善案のシート（tools/feedback-sheet）とは別の、管理者だけが開けるスプレッドシートに付ける。
// 使い方は同じフォルダの README.md を見てください。

const SHEET_KEYS = "作品の鍵";
const SHEET_LOG = "提出の記録";
// 作品の鍵: メンバーID＋作品ID ごとに1行。鍵そのものは残さず、ハッシュだけを残す
const KEY_HEADERS = [
  "メンバーID",
  "作品ID",
  "鍵のハッシュ",
  "学籍番号",
  "登録日時",
  "最後に使った日時",
];
const LOG_HEADERS = [
  "受付日時",
  "受付番号",
  "種類",
  "メンバーID",
  "作品ID",
  "移動元",
  "学籍番号",
  "状態",
  "結果",
  "PR",
  "結果の日時",
];
const MAX_TEXT = 4000;

// 提出の決まり（apps/studio/member-id.js・rules.js と同じ）
const MEMBER_ID_RE = /^(?=.*-)[a-z0-9][a-z0-9-]{2,39}$/;
const GAME_ID_RE = /^[a-z0-9][a-z0-9-]{1,29}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
const MAX_CODE = 200 * 1024;
// 送りすぎ防止（1時間あたり）
const RATE_PER_MEMBER = 12;
const RATE_ALL = 120;

/** 最初に1回だけ手で実行する: シートと見出しを作る（何度実行してもよい） */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  // textColumns: ID が日付や数字に変わらないように、文字のまま入れる列（例: 作品ID「1-2」）
  for (const [name, headers, textColumns] of [
    [SHEET_KEYS, KEY_HEADERS, ["A:B", "D:D"]],
    [SHEET_LOG, LOG_HEADERS, ["B:G"]],
  ]) {
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    for (const a1 of textColumns) sheet.getRange(a1).setNumberFormat("@");
  }
}

/** 動いているかの確認用（ブラウザで URL を開くと ok と出る） */
function doGet() {
  return json({ ok: true });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return json(fail("invalid", "JSON ではありません"));
  }
  // 結果の問い合わせは読むだけなので、順番待ちをしない
  if (body.action === "status") return json(handleStatus(body));

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === "submit") return json(handleSubmit(body));
    if (body.action === "move") return json(handleMove(body));
    if (body.action === "report") return json(handleReport(body));
    return json(fail("invalid", "知らない action です"));
  } catch (err) {
    console.error(err);
    return json(
      fail("server", "受け付けの途中で問題が起きました。しばらくしてからもう一度試してください。"),
    );
  } finally {
    lock.releaseLock();
  }
}

// ---------------- ワンクリック提出 ----------------

/**
 * 提出: { action: "submit", passphrase, studentId, memberId, gameId, key, title, code }
 * はじめての メンバーID＋作品ID なら鍵を登録し、2回目からは鍵が合わないと断る。
 */
function handleSubmit(body) {
  const conf = config();
  if (!conf.ready)
    return fail("setup", "ワンクリック提出の準備ができていません（部員に知らせてください）");
  const bad = checkPassphrase(conf, body.passphrase);
  if (bad) return bad;

  const memberId = String(body.memberId || "");
  const gameId = String(body.gameId || "");
  const key = String(body.key || "");
  const code = typeof body.code === "string" ? body.code : "";
  if (!MEMBER_ID_RE.test(memberId)) return fail("invalid", "メンバーIDが正しくありません");
  if (!GAME_ID_RE.test(gameId)) return fail("invalid", "作品IDが正しくありません");
  if (!KEY_RE.test(key)) return fail("invalid", "作品の鍵が正しくありません");
  if (!code.trim() || !/GG\s*\.\s*defineGame\s*\(/.test(code))
    return fail("invalid", "game.js に GG.defineGame( がありません");
  if (code.length > MAX_CODE) return fail("invalid", "game.js が大きすぎます");
  const limited = rateLimit(memberId);
  if (limited) return limited;

  const hash = sha256(key);
  const keys = keySheet();
  const row = findKeyRow(keys, memberId, gameId);
  const first = !row;
  if (row && row.hash !== hash) {
    return fail(
      "key",
      `メンバーID ${memberId} の作品「${gameId}」は、別のパソコンかブラウザから提出されています。` +
        "前に提出したブラウザで出し直すか、そのときのバックアップZIPを読み込んでください。" +
        "学籍番号を入れ間違えたかもしれないときは、右上から学籍番号を確かめてください。",
    );
  }

  const ticket = newTicket();
  const branch = `inbox/${ticket}`;
  const payload = {
    memberId,
    gameId,
    title: clean(body.title, 100),
    code,
  };
  const base = defaultBranch(conf);
  const sha = gh(conf, "get", `/git/ref/heads/${base}`).object.sha;
  gh(conf, "post", "/git/refs", { ref: `refs/heads/${branch}`, sha });
  try {
    gh(conf, "put", "/contents/submission.json", {
      message: `提出の受け付け ${ticket}`,
      content: Utilities.base64Encode(JSON.stringify(payload), Utilities.Charset.UTF_8),
      branch,
    });
    dispatch(conf, base, { mode: "submit", ticket, member: memberId, game: gameId, from: "" });
  } catch (err) {
    try {
      gh(conf, "delete", `/git/refs/heads/${branch}`);
    } catch (_e) {
      // 消せなくても受付の失敗として返す
    }
    throw err;
  }

  // 受け付けられたときだけ鍵を残す
  if (first) {
    keys.appendRow([memberId, gameId, hash, clean(body.studentId, 30), new Date(), new Date()]);
  } else {
    keys.getRange(row.index, 6).setValue(new Date());
  }
  logSheet().appendRow([
    new Date(),
    ticket,
    "提出",
    memberId,
    gameId,
    "",
    clean(body.studentId, 30),
    "受付",
    "",
    "",
    "",
  ]);
  return { ok: true, ticket, first };
}

/**
 * 作品の移動（学籍番号を直したとき）:
 * { action: "move", passphrase, studentId, fromMemberId, memberId, gameId, key }
 * 前のIDの鍵が合えば、GitHub Actions で作品のフォルダを新しいIDへ移す。鍵は結果が届いたときに移す。
 */
function handleMove(body) {
  const conf = config();
  if (!conf.ready)
    return fail("setup", "ワンクリック提出の準備ができていません（部員に知らせてください）");
  const bad = checkPassphrase(conf, body.passphrase);
  if (bad) return bad;

  const from = String(body.fromMemberId || "");
  const to = String(body.memberId || "");
  const gameId = String(body.gameId || "");
  const key = String(body.key || "");
  if (!MEMBER_ID_RE.test(from) || !MEMBER_ID_RE.test(to) || from === to)
    return fail("invalid", "メンバーIDが正しくありません");
  if (!GAME_ID_RE.test(gameId)) return fail("invalid", "作品IDが正しくありません");
  if (!KEY_RE.test(key)) return fail("invalid", "作品の鍵が正しくありません");
  const limited = rateLimit(to);
  if (limited) return limited;

  const hash = sha256(key);
  const keys = keySheet();
  const fromRow = findKeyRow(keys, from, gameId);
  const toRow = findKeyRow(keys, to, gameId);
  // もう移してある（結果を受け取る前にページを閉じた、など）: 移さずに「変更なし」で返す
  if (!fromRow && toRow && toRow.hash === hash) {
    const ticket = newTicket();
    logSheet().appendRow([
      new Date(),
      ticket,
      "移動",
      to,
      gameId,
      from,
      clean(body.studentId, 30),
      "same",
      "もう移してあります",
      "",
      new Date(),
    ]);
    return { ok: true, ticket };
  }
  // 前のIDでの提出のチェックがまだ終わっていないと、その PR が移動のあとにできてしまう
  if (waitingSubmit(from, gameId))
    return fail(
      "busy",
      "前の提出のチェックがまだ終わっていません。1〜3分待ってから、もう一度試してください。",
    );
  if (!fromRow)
    return fail(
      "notfound",
      `メンバーID ${from} で提出した「${gameId}」の記録が見つかりません。部員に相談してください。`,
    );
  if (fromRow.hash !== hash)
    return fail("key", `「${gameId}」は、このブラウザから提出した作品ではないので移せません。`);
  if (toRow && toRow.hash !== hash)
    return fail(
      "conflict",
      `メンバーID ${to} には、もう同じ作品ID「${gameId}」の作品があります。部員に相談してください。`,
    );

  const ticket = newTicket();
  dispatch(conf, defaultBranch(conf), { mode: "move", ticket, member: to, game: gameId, from });
  logSheet().appendRow([
    new Date(),
    ticket,
    "移動",
    to,
    gameId,
    from,
    clean(body.studentId, 30),
    "受付",
    "",
    "",
    "",
  ]);
  return { ok: true, ticket };
}

/** 結果の問い合わせ: { action: "status", ticket } */
function handleStatus(body) {
  const ticket = String(body.ticket || "");
  if (!/^t[0-9a-z]{6,20}$/.test(ticket))
    return fail("invalid", `受付番号が正しくありません（受け取った値: "${clean(ticket, 40)}"）`);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_LOG);
  const found = sheet && findLogRow(sheet, ticket);
  if (!found) return fail("notfound", "受付番号が見つかりません");
  const r = found.values;
  return { ok: true, ticket, state: String(r[7]), message: String(r[8]), prUrl: String(r[9]) };
}

/**
 * GitHub Actions からの結果: { action: "report", secret, ticket, state, message, prUrl }
 * state は ok（PR を作った）/ same（変更なし）/ ng（チェックで止めた）/ error（途中で失敗）
 */
function handleReport(body) {
  const conf = config();
  if (!conf.secret || body.secret !== conf.secret) return fail("secret", "secret が違います");
  const sheet = logSheet();
  const found = findLogRow(sheet, String(body.ticket || ""));
  if (!found) return fail("notfound", "受付番号が見つかりません");
  const state = ["ok", "same", "ng", "error"].includes(body.state) ? body.state : "error";
  sheet
    .getRange(found.index, 8, 1, 4)
    .setValues([[state, clean(body.message, MAX_TEXT), clean(body.prUrl, 300), new Date()]]);
  // 移動が済んだら、鍵も新しいメンバーIDに移す
  const r = found.values;
  if (String(r[2]) === "移動" && (state === "ok" || state === "same")) {
    moveKey(String(r[5]), String(r[3]), String(r[4]));
  }
  return { ok: true };
}

function moveKey(from, to, gameId) {
  const keys = keySheet();
  const fromRow = findKeyRow(keys, from, gameId);
  if (!fromRow) return;
  if (findKeyRow(keys, to, gameId)) keys.deleteRow(fromRow.index);
  else keys.getRange(fromRow.index, 1).setValue(to);
}

// ---------------- 下回り ----------------

/**
 * スクリプトのプロパティ（プロジェクトの設定 → スクリプト プロパティ）から読む。
 * GitHub への認証は2通り（両方あれば GitHub App を使う）:
 *   ・GitHub App（おすすめ）: GITHUB_APP_ID と GITHUB_APP_PRIVATE_KEY。人に結びつかず、1時間で切れるトークンを毎回もらう
 *   ・トークン: GITHUB_TOKEN（Fine-grained トークン）。組織に移すまでの仮の使い方
 */
function config() {
  const p = PropertiesService.getScriptProperties();
  const repo = (p.getProperty("GITHUB_REPO") || "").trim();
  const appId = (p.getProperty("GITHUB_APP_ID") || "").trim();
  const privateKey = p.getProperty("GITHUB_APP_PRIVATE_KEY") || "";
  const token = (p.getProperty("GITHUB_TOKEN") || "").trim();
  const auth = appId && privateKey ? "app" : token ? "token" : "";
  return {
    repo,
    auth,
    appId,
    privateKey,
    token,
    secret: p.getProperty("RELAY_SECRET") || "",
    passphrase: (p.getProperty("SUBMIT_PASSPHRASE") || "").trim(),
    ready: Boolean(auth && /^[\w.-]+\/[\w.-]+$/.test(repo)),
  };
}

/** 設定を確かめる（Apps Script のエディタで選んで「実行」し、実行ログを見る） */
function checkGitHub() {
  const conf = config();
  if (!conf.ready) {
    throw new Error(
      "GITHUB_REPO と、GITHUB_APP_ID・GITHUB_APP_PRIVATE_KEY（または GITHUB_TOKEN）を入れてください",
    );
  }
  CacheService.getScriptCache().remove(TOKEN_CACHE);
  const repo = gh(conf, "get", `/repos/${conf.repo}`);
  console.log(`認証: ${conf.auth === "app" ? "GitHub App" : "トークン"}`);
  console.log(`リポジトリ: ${repo.full_name}（既定のブランチ: ${repo.default_branch}）`);
  gh(conf, "get", "/actions/workflows/submission.yml");
  console.log("ワークフロー「作品の提出」: 見つかりました");
  console.log("OK: 提出を受け付けられます");
}

// ---------------- GitHub への認証 ----------------

const TOKEN_CACHE = "githubAppToken";

/** GitHub の API に使うトークン。GitHub App なら、インストールのトークンをもらって50分まで使い回す */
function authToken(conf) {
  if (conf.auth !== "app") return conf.token;
  const cache = CacheService.getScriptCache();
  const cached = cache.get(TOKEN_CACHE);
  if (cached) return cached;

  const jwt = appJwt(conf);
  const installation = ghFetch(
    jwt,
    "get",
    `https://api.github.com/repos/${conf.repo}/installation`,
  );
  // このリポジトリだけ・提出に要る権限だけのトークンにする
  const res = ghFetch(
    jwt,
    "post",
    `https://api.github.com/app/installations/${installation.id}/access_tokens`,
    {
      repositories: [conf.repo.split("/")[1]],
      permissions: { contents: "write", actions: "write" },
    },
  );
  const left = (new Date(res.expires_at).getTime() - Date.now()) / 1000;
  const ttl = Math.max(60, Math.min(50 * 60, Math.floor(left - 5 * 60)));
  cache.put(TOKEN_CACHE, res.token, ttl);
  return res.token;
}

/** GitHub App として名乗るための JWT（RS256、10分まで） */
function appJwt(conf) {
  const now = Math.floor(Date.now() / 1000);
  const enc = (obj) =>
    base64Url(Utilities.base64EncodeWebSafe(JSON.stringify(obj), Utilities.Charset.UTF_8));
  const input = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iat: now - 60, exp: now + 9 * 60, iss: conf.appId })}`;
  const signature = Utilities.computeRsaSha256Signature(input, pkcs8Pem(conf.privateKey));
  return `${input}.${base64Url(Utilities.base64EncodeWebSafe(signature))}`;
}

function base64Url(s) {
  return s.replace(/=+$/, "");
}

/**
 * GitHub からダウンロードした秘密鍵（.pem）を、Apps Script が読める形（PKCS#8）にする。
 * GitHub の鍵は「BEGIN RSA PRIVATE KEY」（PKCS#1）なので、決まった形の箱に入れ直す。
 * スクリプト プロパティに貼ったとき改行が消えたり \n になったりしても読めるようにする。
 */
function pkcs8Pem(pem) {
  const text = String(pem).replace(/\\n/g, "\n");
  const m = /-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]*?)-----END (RSA )?PRIVATE KEY-----/.exec(
    text,
  );
  if (!m)
    throw new Error(
      "GITHUB_APP_PRIVATE_KEY が秘密鍵（-----BEGIN ... PRIVATE KEY-----）の形ではありません",
    );
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, "");
  let der = Utilities.base64Decode(body).map((b) => b & 0xff);
  if (m[1]) {
    // PKCS#8 = SEQUENCE { INTEGER 0, SEQUENCE { OID rsaEncryption, NULL }, OCTET STRING { PKCS#1 } }
    const version = [0x02, 0x01, 0x00];
    const algorithm = [
      0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
    ];
    const octets = [0x04, ...derLength(der.length), ...der];
    const inner = [...version, ...algorithm, ...octets];
    der = [0x30, ...derLength(inner.length), ...inner];
  }
  const b64 = Utilities.base64Encode(der.map((b) => (b > 127 ? b - 256 : b)));
  const lines = b64.match(/.{1,64}/g).join("\n");
  return `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----\n`;
}

function derLength(n) {
  if (n < 0x80) return [n];
  const bytes = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  return [0x80 | bytes.length, ...bytes];
}

/** 認証つきで GitHub の API を呼ぶ（失敗したら例外） */
function ghFetch(token, method, url, body) {
  const options = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    muteHttpExceptions: true,
  };
  if (body !== undefined) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(body);
  }
  const res = UrlFetchApp.fetch(url, options);
  const status = res.getResponseCode();
  const text = res.getContentText();
  if (status >= 300) {
    const err = new Error(
      `${method} ${url.replace("https://api.github.com", "")}: ${status} ${text.slice(0, 300)}`,
    );
    err.status = status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

function checkPassphrase(conf, given) {
  if (!conf.passphrase) return null;
  const v = String(given || "").trim();
  if (v === conf.passphrase) return null;
  return fail("passphrase", v ? "合言葉が違います" : "提出には、サークルの合言葉が必要です");
}

function rateLimit(memberId) {
  const cache = CacheService.getScriptCache();
  const count = (name) => Number(cache.get(name) || 0);
  const mine = `rate:${memberId}`;
  if (count(mine) >= RATE_PER_MEMBER || count("rate:all") >= RATE_ALL) {
    return fail("rate", "提出が多すぎます。1時間ほどあけてから、もう一度試してください。");
  }
  cache.put(mine, String(count(mine) + 1), 3600);
  cache.put("rate:all", String(count("rate:all") + 1), 3600);
  return null;
}

function gh(conf, method, path, body) {
  const url = path.startsWith("/repos/")
    ? `https://api.github.com${path}`
    : `https://api.github.com/repos/${conf.repo}${path}`;
  try {
    return ghFetch(authToken(conf), method, url, body);
  } catch (err) {
    // 覚えていた App のトークンが使えなくなっていたら（取り消しなど）、もらい直して1回だけやり直す
    if (conf.auth !== "app" || err.status !== 401) throw err;
    CacheService.getScriptCache().remove(TOKEN_CACHE);
    return ghFetch(authToken(conf), method, url, body);
  }
}

function defaultBranch(conf) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get("defaultBranch");
  if (cached) return cached;
  const name = gh(conf, "get", `/repos/${conf.repo}`).default_branch;
  cache.put("defaultBranch", name, 6 * 3600);
  return name;
}

function dispatch(conf, ref, inputs) {
  gh(conf, "post", "/actions/workflows/submission.yml/dispatches", { ref, inputs });
}

function keySheet() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_KEYS);
  if (!sheet) throw new Error("setup を先に実行してください（作品の鍵のシートがありません）");
  return sheet;
}

function logSheet() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_LOG);
  if (!sheet) throw new Error("setup を先に実行してください（提出の記録のシートがありません）");
  return sheet;
}

/** @returns {{ index: number, hash: string } | null} index はシートの行番号 */
function findKeyRow(sheet, memberId, gameId) {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const rows = sheet.getRange(2, 1, last - 1, 3).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === memberId && String(rows[i][1]) === gameId) {
      return { index: i + 2, hash: String(rows[i][2]) };
    }
  }
  return null;
}

function findLogRow(sheet, ticket) {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const rows = sheet.getRange(2, 1, last - 1, LOG_HEADERS.length).getValues();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][1]) === ticket) return { index: i + 2, values: rows[i] };
  }
  return null;
}

/** メンバーID＋作品ID の提出で、30分以内に受け付けて結果がまだ届いていないものがあるか */
function waitingSubmit(memberId, gameId) {
  const sheet = logSheet();
  const last = sheet.getLastRow();
  if (last < 2) return false;
  const first = Math.max(2, last - 199);
  const rows = sheet.getRange(first, 1, last - first + 1, LOG_HEADERS.length).getValues();
  const since = Date.now() - 30 * 60 * 1000;
  return rows.some(
    (r) =>
      String(r[2]) === "提出" &&
      String(r[3]) === memberId &&
      String(r[4]) === gameId &&
      String(r[7]) === "受付" &&
      new Date(r[0]).getTime() > since,
  );
}

function newTicket() {
  return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function sha256(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map((b) => ((b + 256) % 256).toString(16).padStart(2, "0"))
    .join("");
}

function fail(code, message) {
  return { ok: false, code, message };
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
