// ワンクリック提出の中継（Google Apps Script のウェブアプリ）。
// 制作ページの「🚀 提出する」・作品の移動・自信作の付け替えを受け、作品の鍵を確かめてから、
// GitHub に作品を置き、GitHub Actions の「作品の提出」を動かす（action: submit / move / favorite / status / report）。
// GitHub には GitHub App として入る。その秘密鍵を持つので、改善案のシート（tools/feedback-sheet）とは別の、管理者だけが開けるスプレッドシートに付ける。
// 使い方は同じフォルダの README.md を見てください。

// この Code.gs の版（日付。同じ日に2回目なら "2026-12-25.2"）。中身を変えたら必ず変える（忘れると PR のチェックで止まる）。
// 「提出の記録」の右端と、ウェブアプリの URL を開いた画面に出るので、本番で動いている版が分かる
const VERSION = "2026-12-25";

const SHEET_KEYS = "作品の鍵";
const SHEET_LOG = "提出の記録";
// 作品の鍵: メンバーID＋作品ID ごとに1行。鍵そのものは残さず、ハッシュだけを残す
// 学籍番号は残さない（taka01）
const KEY_HEADERS = [
  "メンバーID",
  "作品ID",
  "鍵のハッシュ",
  "登録日時",
  "最後に使った日時",
  "タイトル", // 部員が読むため（照合には使わない）
];
const LOG_HEADERS = [
  "受付日時",
  "受付番号",
  "種類",
  "メンバーID",
  "作品ID",
  "移動元",
  "チェックの状態", // 受付 → ok / same（変更なし）/ ng（チェックで止めた）/ error（途中で失敗）
  "チェックのメッセージ", // 自動チェック（GitHub Actions）が返した文。ng の理由・注意・失敗のわけ。生徒の画面にも出る
  "PR",
  "チェックが終わった日時",
  "タイトル", // 部員が読むため（照合には使わない）
  "起動テスト", // 提出のとき、ゲームを実際に動かしたチェックの結果（空 = まだ）: OK / 固まった / 起動できない / とばした
  "中継の版", // 受け付けたときの VERSION（空 = 版を付ける前）
];
// 起動テストの結果（GitHub Actions から）と、シートに書く言葉
const LAUNCH_LABELS = {
  ok: "OK",
  hang: "固まった",
  "boot-error": "起動できない",
  skipped: "とばした",
};
const MAX_TEXT = 4000;

// 提出の決まり（packages/shared/src と同じ）
const MEMBER_ID_RE = /^(?=.*-)[a-z0-9][a-z0-9-]{2,39}$/;
const GAME_ID_RE = /^[a-z](?=[a-z0-9]*\d)[a-z0-9]{7}$/;
const KEY_RE = /^[0-9a-f]{64}$/;
const MAX_CODE = 200 * 1024;
// サムネイル（JPEG の data URL。300 KB まで）。中身は GitHub Actions が確かめる
const COVER_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_COVER = 420 * 1024;
// 自信作の付け替えで、1回に送れる作品の数（5本を全部入れ替えると10）
const MAX_MARKS = 20;
// 送りすぎ防止（1時間あたり）
const RATE_PER_MEMBER = 12;
const RATE_ALL = 120;

/** 最初に1回だけ手で実行する: シートと見出しを作る（何度実行してもよい） */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  // textColumns: ID が日付や数字に変わらないように、文字のまま入れる列（例: 作品ID「1-2」、中継の版）
  for (const [name, headers, textColumns] of [
    [SHEET_KEYS, KEY_HEADERS, ["A:C"]],
    [SHEET_LOG, LOG_HEADERS, ["B:F", "M:M"]],
  ]) {
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    for (const a1 of textColumns) sheet.getRange(a1).setNumberFormat("@");
  }
}

/** 動いているかの確認用（ブラウザで URL を開くと、ok と動いている版が出る） */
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
  // 結果の問い合わせは読むだけなので、順番待ちをしない
  if (body.action === "status") {
    try {
      return json(handleStatus(body));
    } catch (err) {
      console.error(err);
      return json(fail("server", "結果を調べられませんでした"));
    }
  }

  const lock = LockService.getScriptLock();
  try {
    // 混んでいて待ちきれなかったときも JSON で返す（HTML のエラーページにしない）
    if (!lock.tryLock(20000))
      return json(fail("busy", "混み合っています。少し待ってから、もう一度試してください。"));
    if (body.action === "submit") return json(handleSubmit(body));
    if (body.action === "move") return json(handleMove(body));
    if (body.action === "favorite") return json(handleFavorite(body));
    if (body.action === "report") return json(handleReport(body));
    if (body.action === "launch") return json(handleLaunch(body));
    return json(fail("invalid", "知らない action です"));
  } catch (err) {
    console.error(err);
    return json(
      fail("server", "受け付けの途中で問題が起きました。しばらくしてからもう一度試してください。"),
    );
  } finally {
    // シートへの書き込みを済ませてから、次の人に順番をゆずる（次の人が古い行を読まないように）
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

// ---------------- ワンクリック提出 ----------------

/**
 * 提出: { action: "submit", ticket?, passphrase, memberId, gameId, key, title, code, cover? }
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
  // おかしなサムネイルは、ないのと同じにする
  const sent = typeof body.cover === "string" ? body.cover : "";
  const cover = sent.length <= MAX_COVER && COVER_RE.test(sent) ? sent : "";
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

  const ticket = takeTicket(body.ticket);
  const branch = `inbox/${ticket}`;
  const payload = {
    memberId,
    gameId,
    title: clean(body.title, 100),
    code,
    ...(cover ? { cover } : {}),
  };
  const base = defaultBranch(conf);
  putInbox(conf, base, branch, `提出の受け付け ${ticket}`, payload);
  try {
    dispatch(conf, base, { mode: "submit", ticket, member: memberId, game: gameId, from: "" });
  } catch (err) {
    dropBranch(conf, branch);
    throw err;
  }

  // 受け付けられたときだけ鍵を残す
  if (first) {
    keys.appendRow([memberId, gameId, hash, new Date(), new Date(), clean(body.title, 100)]);
  } else {
    keys.getRange(row.index, 5, 1, 2).setValues([[new Date(), clean(body.title, 100)]]);
  }
  addLog({
    受付番号: ticket,
    種類: "提出",
    メンバーID: memberId,
    作品ID: gameId,
    タイトル: clean(body.title, 100),
  });
  return { ok: true, ticket, first, cover: Boolean(cover) };
}

/**
 * 作品の移動（学籍番号を直したとき）:
 * { action: "move", ticket?, passphrase, fromMemberId, memberId, gameId, key, title }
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
    const ticket = takeTicket(body.ticket);
    addLog({
      受付番号: ticket,
      種類: "移動",
      メンバーID: to,
      作品ID: gameId,
      移動元: from,
      チェックの状態: "same",
      チェックのメッセージ: "もう移してあります",
      チェックが終わった日時: new Date(),
      タイトル: clean(body.title, 100),
    });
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

  const ticket = takeTicket(body.ticket);
  dispatch(conf, defaultBranch(conf), { mode: "move", ticket, member: to, game: gameId, from });
  addLog({
    受付番号: ticket,
    種類: "移動",
    メンバーID: to,
    作品ID: gameId,
    移動元: from,
    タイトル: clean(body.title, 100),
  });
  return { ok: true, ticket };
}

/**
 * 自信作の付け替え: { action: "favorite", ticket?, passphrase, memberId, works: [{ gameId, key, on }] }
 * works は変える作品だけ。どの作品も鍵が合うときだけ受け付ける。何本まで付けられるかは GitHub Actions が確かめる
 */
function handleFavorite(body) {
  const conf = config();
  if (!conf.ready)
    return fail("setup", "ワンクリック提出の準備ができていません（部員に知らせてください）");
  const bad = checkPassphrase(conf, body.passphrase);
  if (bad) return bad;

  const memberId = String(body.memberId || "");
  if (!MEMBER_ID_RE.test(memberId)) return fail("invalid", "メンバーIDが正しくありません");
  const works = Array.isArray(body.works) ? body.works : [];
  if (!works.length || works.length > MAX_MARKS)
    return fail("invalid", "自信作の指定が正しくありません");
  const keys = keySheet();
  const marks = [];
  for (const work of works) {
    const gameId = String((work && work.gameId) || "");
    const key = String((work && work.key) || "");
    if (!GAME_ID_RE.test(gameId) || !KEY_RE.test(key))
      return fail("invalid", "自信作の指定が正しくありません");
    const row = findKeyRow(keys, memberId, gameId);
    if (!row || row.hash !== sha256(key))
      return fail(
        "key",
        `作品「${gameId}」は、このブラウザから提出した作品ではないので変えられません。`,
      );
    marks.push(`${gameId}:${work.on === true ? "on" : "off"}`);
  }
  const limited = rateLimit(memberId);
  if (limited) return limited;

  const ticket = takeTicket(body.ticket);
  dispatch(conf, defaultBranch(conf), {
    mode: "favorite",
    ticket,
    member: memberId,
    game: String(works[0].gameId),
    from: "",
    marks: marks.join(","),
  });
  addLog({
    受付番号: ticket,
    種類: "自信作",
    メンバーID: memberId,
    作品ID: marks.join(","),
  });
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
  const col = (name) => String(r[LOG_HEADERS.indexOf(name)]);
  return {
    ok: true,
    ticket,
    state: col("チェックの状態"),
    message: col("チェックのメッセージ"),
    prUrl: col("PR"),
    // 起動テストの結果（"" はまだ）。提出だけ
    ...(col("種類") === "提出" ? { launch: launchState(col("起動テスト")) } : {}),
  };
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
    .getRange(found.index, 7, 1, 4)
    .setValues([[state, clean(body.message, MAX_TEXT), clean(body.prUrl, 300), new Date()]]);
  // 移動が済んだら、鍵も新しいメンバーIDに移す
  const r = found.values;
  if (String(r[2]) === "移動" && (state === "ok" || state === "same")) {
    moveKey(String(r[5]), String(r[3]), String(r[4]));
  }
  return { ok: true };
}

/** シートの言葉 → 起動テストの結果（制作ページに返す形） */
function launchState(label) {
  for (const [state, text] of Object.entries(LAUNCH_LABELS)) if (text === label) return state;
  return "";
}

/**
 * 起動テストの結果（GitHub Actions から。PR を作ったあとに届く）:
 * { action: "launch", secret, ticket, state: ok | hang | boot-error | skipped, message }
 */
function handleLaunch(body) {
  const conf = config();
  if (!conf.secret || body.secret !== conf.secret) return fail("secret", "secret が違います");
  const sheet = logSheet();
  const found = findLogRow(sheet, String(body.ticket || ""));
  if (!found) return fail("notfound", "受付番号が見つかりません");
  const label = LAUNCH_LABELS[body.state] || LAUNCH_LABELS.skipped;
  sheet.getRange(found.index, LOG_HEADERS.indexOf("起動テスト") + 1).setValue(label);
  // 止める結果や注意は、チェックのメッセージの後ろに足す（生徒の画面にも出る）
  const extra = String(body.message || "").trim();
  if (extra) {
    const col = LOG_HEADERS.indexOf("チェックのメッセージ") + 1;
    const now = String(found.values[col - 1] || "").trim();
    sheet
      .getRange(found.index, col)
      .setValue(clean([now, extra].filter(Boolean).join("\n"), MAX_TEXT));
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

/** スクリプトのプロパティ（プロジェクトの設定 → スクリプト プロパティ）から読む */
function config() {
  const p = PropertiesService.getScriptProperties();
  const appId = (p.getProperty("GITHUB_APP_ID") || "").trim();
  const privateKey = (p.getProperty("GITHUB_APP_PRIVATE_KEY") || "").trim();
  const repo = (p.getProperty("GITHUB_REPO") || "").trim();
  return {
    appId,
    privateKey,
    repo,
    secret: p.getProperty("RELAY_SECRET") || "",
    passphrase: (p.getProperty("SUBMIT_PASSPHRASE") || "").trim(),
    ready: Boolean(appId && privateKey && /^[\w.-]+\/[\w.-]+$/.test(repo)),
  };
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

// ---------------- GitHub ----------------

const GITHUB_API = "https://api.github.com";

/**
 * 設定を確かめる: Apps Script のエディタで選んで「実行」し、実行ログを見る。
 * 本物の提出と同じように inbox/ のブランチにファイルを置いてみて、すぐ消す（作品や main は変えない）。
 * スクリプト プロパティを入れたあと・変えたあとに使う
 */
function checkGitHub() {
  const conf = config();
  if (!conf.ready)
    throw new Error(
      "スクリプト プロパティの GITHUB_APP_ID・GITHUB_APP_PRIVATE_KEY・GITHUB_REPO（持ち主/リポジトリ名）を入れてください",
    );
  CacheService.getScriptCache().remove(tokenCacheKey(conf));
  // Contents と Actions の書き込みの権限が足りなければ、ここで止まる
  appToken(conf);
  console.log("GitHub App: 入れました（Contents と Actions の書き込み）");
  const repo = gh(conf, "get", `/repos/${conf.repo}`);
  console.log(`リポジトリ: ${repo.full_name}（既定のブランチ: ${repo.default_branch}）`);
  gh(conf, "get", "/actions/workflows/submission.yml");
  console.log("ワークフロー「作品の提出」: 見つかりました");
  const branch = `inbox/check-${newTicket()}`;
  putInbox(conf, repo.default_branch, branch, "設定の確認", {});
  gh(conf, "delete", `/git/refs/heads/${branch}`);
  console.log("ファイルの書き込み: できました（確認用のブランチは消しました）");
  if (!conf.secret)
    throw new Error("RELAY_SECRET が空です。このままだと、チェックの結果を受け取れません");
  console.log("OK: 提出を受け付けられます");
}

/** このリポジトリの API を呼ぶ */
function gh(conf, method, path, body) {
  const full = path.startsWith("/repos/") ? path : `/repos/${conf.repo}${path}`;
  try {
    return ghFetch(appToken(conf), method, full, body);
  } catch (err) {
    // 覚えていたトークンが使えなくなっていたら（App を入れ直したなど）、もらい直して1回だけやり直す
    if (err.status !== 401) throw err;
    CacheService.getScriptCache().remove(tokenCacheKey(conf));
    return ghFetch(appToken(conf), method, full, body);
  }
}

function ghFetch(token, method, path, body) {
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
  const res = UrlFetchApp.fetch(GITHUB_API + path, options);
  const status = res.getResponseCode();
  const text = res.getContentText();
  if (status >= 300) {
    const err = new Error(`${method} ${path}: ${status} ${text.slice(0, 300)}`);
    err.status = status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

/** App やリポジトリを変えたら、前のトークンを使わない */
function tokenCacheKey(conf) {
  return `appToken:${conf.appId}:${conf.repo}`;
}

/**
 * GitHub App のトークン。このリポジトリだけ・提出に要る権限だけに絞ってもらう。
 * 1時間で切れるので、50分まで使い回す
 */
function appToken(conf) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(tokenCacheKey(conf));
  if (cached) return cached;

  const jwt = appJwt(conf);
  const installation = explain(
    {
      401: "GITHUB_APP_ID か GITHUB_APP_PRIVATE_KEY が違います",
      404: `GitHub App が ${conf.repo} にインストールされていないか、GITHUB_REPO が違います`,
    },
    () => ghFetch(jwt, "get", `/repos/${conf.repo}/installation`),
  );
  const { token } = explain(
    {
      403: "GitHub App が止められています（Suspended）。App の Install 画面を見てください",
      422: "GitHub App の権限が足りません。Contents と Actions を Read and write にして、インストール先で承認してください",
    },
    () =>
      ghFetch(jwt, "post", `/app/installations/${installation.id}/access_tokens`, {
        repositories: [conf.repo.split("/")[1]],
        permissions: { contents: "write", actions: "write" },
      }),
  );
  cache.put(tokenCacheKey(conf), token, 50 * 60);
  return token;
}

/** 設定の間違いでよく出るエラーに、直し方を付ける（実行ログで管理者が読む） */
function explain(hints, call) {
  try {
    return call();
  } catch (err) {
    if (hints[err.status]) err.message = `${hints[err.status]}\n${err.message}`;
    throw err;
  }
}

/** GitHub App として名乗るための署名（JWT、RS256）。期限は GitHub の決まりで10分まで */
function appJwt(conf) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (v) => Utilities.base64EncodeWebSafe(v).replace(/=+$/, "");
  const head = encode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  // 時計のずれにそなえて、1分前に作ったことにする
  const claims = encode(JSON.stringify({ iat: now - 60, exp: now + 9 * 60, iss: conf.appId }));
  const input = `${head}.${claims}`;
  return `${input}.${encode(Utilities.computeRsaSha256Signature(input, pkcs8Pem(conf.privateKey)))}`;
}

/**
 * GitHub の秘密鍵（.pem）を、Apps Script が読める形にする。
 * GitHub の鍵は PKCS#1（BEGIN RSA PRIVATE KEY）、Apps Script が読むのは PKCS#8（BEGIN PRIVATE KEY）なので、外側の入れ物を足す。
 * スクリプト プロパティに貼ると改行が消えることがあるので、改行も付け直す
 */
function pkcs8Pem(pem) {
  const m = /-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END (?:RSA )?PRIVATE KEY-----/.exec(
    pem.replace(/\\n/g, "\n"),
  );
  if (!m)
    throw new Error(
      "GITHUB_APP_PRIVATE_KEY は、.pem の中身を -----BEGIN から -----END 〜 KEY----- まで丸ごと貼ってください",
    );
  let base64 = m[2].replace(/\s/g, "");
  if (m[1]) {
    const key = Utilities.base64Decode(base64);
    // SEQUENCE { INTEGER 0, SEQUENCE { OID rsaEncryption, NULL }, OCTET STRING { もとの鍵 } }
    const rsa = [0x30, 13, 0x06, 9, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0];
    const der = derBlock(0x30, [0x02, 1, 0, ...rsa, ...derBlock(0x04, key)]);
    // Apps Script のバイトは -128〜127
    base64 = Utilities.base64Encode(der.map((b) => (b > 127 ? b - 256 : b)));
  }
  return `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g).join("\n")}\n-----END PRIVATE KEY-----\n`;
}

/** DER の1かたまり: 種類・長さ・中身 */
function derBlock(tag, content) {
  const n = content.length;
  const length = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return [tag, ...length, ...content];
}

function defaultBranch(conf) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get("defaultBranch");
  if (cached) return cached;
  const name = gh(conf, "get", `/repos/${conf.repo}`).default_branch;
  cache.put("defaultBranch", name, 6 * 3600);
  return name;
}

/** 受け付けた中身を、base から作った branch に submission.json として置く。失敗したらブランチを残さない */
function putInbox(conf, base, branch, message, payload) {
  const sha = gh(conf, "get", `/git/ref/heads/${base}`).object.sha;
  gh(conf, "post", "/git/refs", { ref: `refs/heads/${branch}`, sha });
  try {
    gh(conf, "put", "/contents/submission.json", {
      message,
      content: Utilities.base64Encode(JSON.stringify(payload), Utilities.Charset.UTF_8),
      branch,
    });
  } catch (err) {
    dropBranch(conf, branch);
    throw err;
  }
}

/** 失敗のあとかたづけ。消せなくても、もとの失敗のほうを知らせる */
function dropBranch(conf, branch) {
  try {
    gh(conf, "delete", `/git/refs/heads/${branch}`);
  } catch (err) {
    console.error(err);
  }
}

function dispatch(conf, ref, inputs) {
  gh(conf, "post", "/actions/workflows/submission.yml/dispatches", { ref, inputs });
}

// ---------------- シート ----------------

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

/** 「提出の記録」に1行足す。values は見出し → 値（書かない列は空） */
function addLog(values) {
  const row = { 受付日時: new Date(), チェックの状態: "受付", 中継の版: VERSION, ...values };
  logSheet().appendRow(LOG_HEADERS.map((name) => (name in row ? row[name] : "")));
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

/** 受付番号の行を探す。結果の問い合わせで何度も呼ばれるので、まず受付番号の列だけを新しい順に読む */
function findLogRow(sheet, ticket) {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const tickets = sheet.getRange(2, 2, last - 1, 1).getValues();
  for (let i = tickets.length - 1; i >= 0; i--) {
    if (String(tickets[i][0]) !== ticket) continue;
    const index = i + 2;
    return { index, values: sheet.getRange(index, 1, 1, LOG_HEADERS.length).getValues()[0] };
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
      String(r[6]) === "受付" &&
      new Date(r[0]).getTime() > since,
  );
}

/**
 * 制作ページが決めた受付番号を使う（返事が届かなかったとき、その番号で受け付けられたかを聞けるように）。
 * 形が違う・もう使われている・送られてこない（前の制作ページ）ときは、ここで作る
 */
function takeTicket(asked) {
  const ticket = String(asked || "");
  if (/^t[0-9a-z]{6,20}$/.test(ticket) && !findLogRow(logSheet(), ticket)) return ticket;
  return newTicket();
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
