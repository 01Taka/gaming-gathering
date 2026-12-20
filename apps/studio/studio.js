// 制作ページ本体。コードの貼り付け・実行・素材・下書き保存・提出用ZIPをまとめて扱う。
import {
  ASSET_NAME_RE,
  ASSET_TYPES,
  extOf,
  formatSize,
  GAME_ID_RE,
  LIMITS,
  readMeta,
  STUDENT_ID_RE,
  suggestAssetName,
  checkPackage,
  parseRequest,
} from "./rules.js";
import { addHistory, listHistory, loadDraft, saveDraft } from "./store.js";
import { makeZip, readZip } from "./zip.js";

const site = window.GG_SITE || { repo: "", samples: [], games: [] };
const $ = (id) => document.getElementById(id);

/** 下書き。ブラウザに自動保存される */
let draft = {
  version: 1,
  code: "",
  assets: [], // { name, ext, size, dataUrl }
  studentId: "",
  gameId: "",
};

/** 最後の実行の様子 */
const runState = { frame: null, ok: null, changedSinceRun: true, error: null, timer: 0 };

// ---------------- 共通 ----------------

function toast(text) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 2600);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast("コピーしました");
}

function download(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToDataUrl(bytes, mime) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes], { type: mime }));
  });
}

// ---------------- 保存 ----------------

let saveTimer = 0;
let savePending = false;
async function saveNow() {
  clearTimeout(saveTimer);
  savePending = false;
  try {
    await saveDraft({ ...draft, updatedAt: Date.now() });
    $("save-status").textContent = "このブラウザに保存しました";
  } catch (err) {
    console.error(err);
    $("save-status").textContent = "保存できませんでした（ZIPで保存してください）";
  }
}
function scheduleSave() {
  $("save-status").textContent = "保存中…";
  savePending = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
// ページを閉じる直前の変更も保存する
window.addEventListener("pagehide", () => {
  if (savePending) saveNow();
});

// ---------------- タブ ----------------

function showTab(name) {
  for (const btn of document.querySelectorAll("[data-tab]")) {
    btn.setAttribute("aria-selected", String(btn.dataset.tab === name));
  }
  for (const panel of document.querySelectorAll(".panel")) {
    panel.hidden = panel.id !== `tab-${name}`;
  }
  if (name === "submit") renderChecks();
}

// ---------------- コード欄 ----------------

const codeEl = $("code");
const gutterEl = $("gutter");

function updateGutter() {
  const lines = codeEl.value.split("\n").length;
  let text = "";
  for (let i = 1; i <= lines; i++) text += i + "\n";
  gutterEl.textContent = text;
  gutterEl.scrollTop = codeEl.scrollTop;
  const meta = readMeta(codeEl.value);
  const ver = meta.ver !== null ? ` ver ${meta.ver}` : "";
  $("code-meta").textContent = meta.title ? `「${meta.title}」${ver} ${lines}行` : `${lines}行`;
}

function setCode(code) {
  codeEl.value = code;
  draft.code = code;
  runState.changedSinceRun = true;
  updateGutter();
  scheduleSave();
  refreshHistory();
}

/** ChatGPT の答えを丸ごと貼ったときは、```js … ``` の中だけを取り出す */
function extractCode(text) {
  const m = /```[a-zA-Z]*\s*\n([\s\S]*?)```/.exec(text);
  return (m ? m[1] : text).replace(/\s+$/, "") + "\n";
}

function gotoLine(line) {
  showTab("code");
  const lines = codeEl.value.split("\n");
  let start = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) start += lines[i].length + 1;
  const end = start + (lines[line - 1] ?? "").length;
  codeEl.focus();
  codeEl.setSelectionRange(start, end);
  codeEl.scrollTop = Math.max(0, (line - 5) * 20);
}

// ---------------- AIが「できない」と答えたとき ----------------

let lastRequest = null;

function showRequest(req) {
  lastRequest = req;
  stopGame();
  hideError();
  $("request-student").textContent = req.student || req.raw;
  $("request-box").hidden = false;
  showTab("code");
}

function hideRequest() {
  $("request-box").hidden = true;
}

function requestText(req) {
  const meta = readMeta(draft.code);
  return [
    "【機能の相談】",
    `学籍番号: ${draft.studentId || "(未入力)"}`,
    `作品: ${meta.title || "(なし)"}（${gameIdOf() || "作品IDなし"}）`,
    "",
    req.raw,
  ].join("\n");
}

function openRequestForm(req) {
  if (!site.repo) {
    copyText(requestText(req));
    return;
  }
  const params = new URLSearchParams({
    template: "request-feature.yml",
    title: `[相談] ${req.summary || "できないこと"}`,
    "student-id": draft.studentId,
    "game-id": gameIdOf(),
    student: req.student.slice(0, 2000),
    developer: req.developer.slice(0, 4000),
  });
  window.open(`https://github.com/${site.repo}/issues/new?${params}`, "_blank", "noopener");
}

/** 貼り付けた文章を処理する。AIの「できない」答えならコードは変えずに相談欄を出す */
function handlePasted(text) {
  const req = parseRequest(text);
  if (req) {
    showRequest(req);
    return false;
  }
  hideRequest();
  setCode(extractCode(text));
  return true;
}

// ---------------- バージョン ----------------

/** 履歴の作品名。作品ID がなければタイトル、それもなければ「(名前なし)」でまとめる */
function historyKey() {
  const meta = readMeta(draft.code);
  return gameIdOf() || meta.title || "(名前なし)";
}

let historyItems = [];

async function refreshHistory() {
  try {
    historyItems = await listHistory(historyKey());
  } catch {
    historyItems = [];
  }
  const select = $("history-select");
  select.textContent = "";
  if (historyItems.length === 0) {
    const opt = document.createElement("option");
    opt.textContent = "（実行するとここに残ります）";
    opt.value = "";
    select.append(opt);
  }
  for (const h of historyItems) {
    const opt = document.createElement("option");
    opt.value = String(h.seq);
    const time = new Date(h.savedAt).toLocaleString("ja-JP", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    opt.textContent = `${h.ver !== null ? `ver ${h.ver}` : "ver なし"}　${h.title || ""}（${time}）`;
    select.append(opt);
  }
  $("history-restore").disabled = historyItems.length === 0;
  $("history-resume").disabled = historyItems.length === 0;
}

async function rememberVersion() {
  const meta = readMeta(draft.code);
  if (!draft.code.trim() || parseRequest(draft.code)) return;
  try {
    const added = await addHistory({
      gameId: historyKey(),
      ver: meta.ver,
      title: meta.title,
      code: draft.code,
    });
    if (added) refreshHistory();
  } catch (err) {
    console.error(err);
  }
}

function selectedHistory() {
  const seq = Number($("history-select").value);
  return historyItems.find((h) => h.seq === seq);
}

function resumeText(h) {
  const next = h.ver !== null ? h.ver + 1 : 2;
  // 説明書の最後の「準備OKと返事して」の行は、再開用の指示とぶつかるので外す
  const guide = guideText
    .split("\n")
    .filter((line) => !line.startsWith("ここまでが説明書です"))
    .join("\n")
    .trimEnd();
  return [
    guide,
    "",
    "ここまでが説明書です。",
    "",
    "---",
    "",
    `## ここから再開してください（ver ${h.ver ?? "?"}）`,
    "",
    `下の game.js（ver ${h.ver ?? "?"}）から作業を再開します。まず内容を確認して「ver ${h.ver ?? "?"} から再開します。どう直しますか？」とだけ返事してください。次に game.js を出力するときは ver を ${next} にしてください。`,
    "",
    "```js",
    h.code.trimEnd(),
    "```",
    ...(assetNamesText() ? ["", assetNamesText()] : []),
  ].join("\n");
}

// ---------------- 実行 ----------------

function stopGame() {
  clearTimeout(runState.timer);
  if (runState.frame) runState.frame.remove();
  runState.frame = null;
  $("play-status").textContent = "";
}

function runGame() {
  const req = parseRequest(draft.code);
  if (req) {
    showRequest(req);
    return;
  }
  hideRequest();
  rememberVersion();
  stopGame();
  hideError();
  runState.ok = null;
  runState.changedSinceRun = false;
  $("stage").querySelector(".stage-empty")?.remove();

  const frame = document.createElement("iframe");
  // allow-same-origin を付けないので、ゲームのコードは制作ページの下書きなどに触れない
  frame.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
  frame.setAttribute("allow", "autoplay; gamepad");
  frame.title = "ゲーム画面";
  // ビルド番号（?v=...）を引き継いで、古い play.html がキャッシュから使われないようにする
  frame.src = "play.html" + new URL(import.meta.url).search;
  runState.frame = frame;
  $("stage").append(frame);
  $("play-status").textContent = "読み込み中…";

  runState.timer = setTimeout(() => {
    if (runState.frame === frame && runState.ok === null) {
      showError({
        title: "ゲームが始まりませんでした",
        message:
          "10秒たってもゲームが始まりませんでした。コードの中に、終わらないくり返し（while など）がないか確認してください。",
      });
    }
  }, 10000);
}

window.addEventListener("message", (e) => {
  const frame = runState.frame;
  if (!frame || e.source !== frame.contentWindow) return;
  const msg = e.data || {};
  if (msg.source === "gg-play" && msg.type === "hello") {
    const assets = {};
    for (const a of draft.assets) assets[a.name] = a.dataUrl;
    frame.contentWindow.postMessage(
      {
        source: "gg-studio",
        type: "run",
        code: draft.code,
        assets,
        debug: $("debug-toggle").checked,
      },
      "*",
    );
    frame.focus();
    return;
  }
  if (msg.source !== "gg") return;
  if (msg.type === "snapshot") {
    if (!msg.data || msg.data.phase === "title" || msg.data.phase === "countdown") {
      toast("ゲームが始まってから押してください");
    } else {
      copyText(snapshotText(msg.data));
    }
    return;
  }
  if (msg.type === "ready") {
    runState.ok = true;
    $("play-status").textContent = `「${msg.title}」を実行中`;
    frame.focus();
  } else if (msg.type === "error") {
    runState.ok = false;
    showError({
      title: msg.line ? `エラー（${msg.line} 行目）` : "エラー",
      // 埋め込み実行のせいで付く、生徒には関係ない前置きを外す
      message: String(msg.message || "")
        .replace(/^Uncaught /, "")
        .replace(/Failed to execute 'appendChild' on 'Node': /, ""),
      line: msg.line,
    });
  }
});

const PHASE_NAMES = {
  play: "プレイ中",
  ending: "終わった直後",
  result: "結果画面",
  error: "エラーで停止",
};

/** 画面の状態を、AIに貼れる文章にする */
function snapshotText(data) {
  const objects = (data.objects || []).slice(0, 60);
  const lines = [
    `ゲームを動かしている途中の画面の状態です（開始から ${data.time} 秒、${PHASE_NAMES[data.phase] || data.phase}）。`,
    "これを手がかりに、下の「困っていること」の原因を考えて、直した game.js の全文を出力してください。",
    "",
    "困っていること: （ここに書いてください）",
    "",
    "## 画面にある物（作った順。layer が大きいほど手前、同じ layer なら後に作ったほうが手前）",
    "当たり判定は、それぞれの物を囲む四角（円どうしは円）で、下の大きさがそのまま判定の大きさです。",
  ];
  for (const o of objects) {
    const hidden = !o.visible ? "・非表示" : o.alpha < 1 ? `・alpha ${o.alpha}` : "";
    lines.push(
      `#${o.no} ${o.label}  位置(${o.x}, ${o.y}) 大きさ ${o.w}×${o.h} layer ${o.layer}${hidden}`,
    );
  }
  if ((data.objects || []).length > objects.length) {
    lines.push(`…ほか ${data.objects.length - objects.length} 個`);
  }
  const notes = objects.flatMap((o) => o.notes.map((n) => `- #${o.no} ${o.label}: ${n}`));
  lines.push("", "## 自動で気づいたこと", ...(notes.length ? notes : ["- 特になし"]));
  return lines.join("\n");
}

function showError(err) {
  runState.ok = false;
  runState.error = err;
  clearTimeout(runState.timer);
  $("play-status").textContent = "エラーで止まりました";
  $("error-title").textContent = err.title;
  $("error-message").textContent = err.message;
  $("goto-line").hidden = !err.line;
  $("error-box").hidden = false;
  showTab("code");
}

function hideError() {
  runState.error = null;
  $("error-box").hidden = true;
}

function errorTextForAi() {
  const err = runState.error;
  if (!err) return "";
  const lines = [
    "game.js を実行したら次のエラーが出ました。原因を直した game.js の全文を、1つのコードブロックで出力してください。",
    "",
    `エラー: ${err.message}`,
  ];
  if (err.line) {
    lines.push(`場所: ${err.line} 行目`);
    const text = draft.code.split("\n")[err.line - 1];
    if (text !== undefined) lines.push(`その行: ${text.trim()}`);
  }
  return lines.join("\n");
}

// ---------------- 素材 ----------------

function assetSnippet(a) {
  if (ASSET_TYPES[a.ext]?.kind === "image") {
    return `g.add.image({ x: 640, y: 360, name: "${a.name}" })`;
  }
  return `g.sound.play("${a.name}")  /  g.music.play("${a.name}")`;
}

function uniqueName(base) {
  let name = base || "sozai";
  if (!draft.assets.some((a) => a.name === name)) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name.slice(0, 28)}${i}`;
    if (!draft.assets.some((a) => a.name === candidate)) return candidate;
  }
}

async function addFiles(files) {
  const problems = [];
  for (const file of files) {
    const ext = extOf(file.name);
    const type = ASSET_TYPES[ext];
    if (!type) {
      problems.push(`${file.name}: この種類のファイルは使えません`);
      continue;
    }
    const limit = type.kind === "image" ? LIMITS.image : LIMITS.sound;
    if (file.size > limit) {
      problems.push(`${file.name}: 大きすぎます（上限 ${formatSize(limit)}）`);
      continue;
    }
    if (draft.assets.length >= LIMITS.assetCount) {
      problems.push(`素材は ${LIMITS.assetCount} 個までです`);
      break;
    }
    const dataUrl = await bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), type.mime);
    const suggested = suggestAssetName(file.name);
    const base = ASSET_NAME_RE.test(suggested)
      ? suggested
      : type.kind === "image"
        ? "image"
        : "sound";
    draft.assets.push({ name: uniqueName(base), ext, size: file.size, dataUrl });
  }
  if (problems.length) alert(problems.join("\n"));
  renderAssets();
  scheduleSave();
}

function renderAssets() {
  const list = $("asset-list");
  list.textContent = "";
  for (const a of draft.assets) {
    const kind = ASSET_TYPES[a.ext]?.kind;
    const li = document.createElement("li");
    li.className = "asset";

    let thumb;
    if (kind === "image") {
      thumb = document.createElement("img");
      thumb.src = a.dataUrl;
      thumb.alt = "";
    } else {
      thumb = document.createElement("div");
      thumb.textContent = "🔊";
    }
    thumb.classList.add("thumb");

    const info = document.createElement("div");
    info.className = "info";
    const nameRow = document.createElement("div");
    nameRow.className = "name-row";
    const label = document.createElement("span");
    label.textContent = "名前";
    const input = document.createElement("input");
    input.value = a.name;
    input.setAttribute("aria-label", "素材の名前");
    const ext = document.createElement("span");
    ext.className = "meta";
    ext.textContent = `.${a.ext}・${formatSize(a.size)}`;
    nameRow.append(label, input, ext);
    const code = document.createElement("code");
    code.textContent = assetSnippet(a);
    info.append(nameRow, code);

    input.addEventListener("input", () => {
      const v = input.value.trim();
      const ok = ASSET_NAME_RE.test(v) && !draft.assets.some((o) => o !== a && o.name === v);
      input.classList.toggle("bad", !ok);
      input.title = ok ? "" : "半角の小文字・数字・_ - で、ほかの素材と違う名前にしてください";
      if (ok) {
        a.name = v;
        code.textContent = assetSnippet(a);
        runState.changedSinceRun = true;
        scheduleSave();
      }
    });

    const actions = document.createElement("div");
    actions.className = "actions";
    if (kind === "sound") {
      const play = document.createElement("button");
      play.type = "button";
      play.textContent = "▶";
      play.title = "聞いてみる";
      play.addEventListener("click", () => new Audio(a.dataUrl).play());
      actions.append(play);
    }
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "使い方をコピー";
    copy.addEventListener("click", () => copyText(assetSnippet(a)));
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "削除";
    del.addEventListener("click", () => {
      if (!confirm(`素材「${a.name}」を削除しますか？`)) return;
      draft.assets = draft.assets.filter((o) => o !== a);
      runState.changedSinceRun = true;
      renderAssets();
      scheduleSave();
    });
    actions.append(copy, del);

    li.append(thumb, info, actions);
    list.append(li);
  }
  const total = draft.assets.reduce((n, a) => n + a.size, 0);
  $("asset-total").textContent = draft.assets.length
    ? `${draft.assets.length} 個・合計 ${formatSize(total)}（上限 ${formatSize(LIMITS.total)}）`
    : "まだ素材はありません。素材がなくても、絵文字と図形でゲームは作れます。";
}

function assetNamesText() {
  const images = draft.assets.filter((a) => ASSET_TYPES[a.ext]?.kind === "image");
  const sounds = draft.assets.filter((a) => ASSET_TYPES[a.ext]?.kind === "sound");
  if (!images.length && !sounds.length) return "";
  const lines = ["## 素材一覧（このゲームで使える自作の素材）", ""];
  if (images.length) {
    lines.push(
      `- 画像: ${images.map((a) => a.name).join(", ")}（g.add.image({ x, y, name: "名前", w, h }) で使う）`,
    );
  }
  if (sounds.length) {
    lines.push(
      `- 音: ${sounds.map((a) => a.name).join(", ")}（効果音は g.sound.play("名前")、BGM は g.music.play("名前")）`,
    );
  }
  lines.push("", "ここにない名前の画像や音は使わないでください。");
  return lines.join("\n");
}

// ---------------- 説明書 ----------------

let guideText = "";
async function loadGuide() {
  try {
    const res = await fetch("guide.md");
    guideText = await res.text();
    $("guide-text").textContent = guideText;
  } catch {
    $("guide-text").textContent = "説明書を読み込めませんでした。ページを再読み込みしてください。";
  }
}

// ---------------- 提出・バックアップ ----------------

/** 作品ID。コードの id（AIが決める）を優先し、なければ手で入れたもの */
function gameIdOf() {
  const id = readMeta(draft.code).id;
  return GAME_ID_RE.test(id) ? id : draft.gameId;
}

/** 作品IDの欄: コードに id があれば自動で入れて、書き換えられないようにする */
function syncGameIdField() {
  const id = readMeta(draft.code).id;
  const input = $("game-id");
  const fromCode = GAME_ID_RE.test(id);
  input.readOnly = fromCode;
  input.value = fromCode ? id : draft.gameId;
  $("game-id-note").textContent = fromCode
    ? "コードの id から自動で入ります（AIが決めた名前）。"
    : "コードに id がないので、半角の小文字・数字・- で2〜30文字で入れてください。";
}

function packageFiles() {
  const meta = readMeta(draft.code);
  const files = [{ name: "game.js", data: draft.code }];
  for (const a of draft.assets) {
    files.push({ name: `assets/${a.name}.${a.ext}`, data: dataUrlToBytes(a.dataUrl) });
  }
  files.push({
    name: "gg.json",
    data: JSON.stringify(
      { format: 1, title: meta.title, author: draft.studentId, id: gameIdOf() },
      null,
      2,
    ),
  });
  return files;
}

function renderChecks() {
  const meta = readMeta(draft.code);
  const items = [];
  const add = (state, text) => items.push({ state, text });

  if (!draft.code.trim()) add("ng", "コードがありません");
  else if (!/GG\s*\.\s*defineGame\s*\(/.test(draft.code))
    add("ng", "コードに GG.defineGame( がありません");
  else add("ok", meta.title ? `タイトル「${meta.title}」` : "コードがあります");

  if (runState.ok === true && !runState.changedSinceRun) add("ok", "エラーなしで動きました");
  else if (runState.ok === false) add("ng", "最後の実行でエラーが出ています");
  else add("warn", "変更してからまだ実行していません（提出前に一度遊んでみてください）");

  if (!STUDENT_ID_RE.test(draft.studentId)) add("ng", "学籍番号を入れてください（半角英数字）");
  else if (meta.author && meta.author !== draft.studentId) {
    add("warn", `コードの author（${meta.author}）が学籍番号と違います`);
  } else add("ok", "学籍番号");

  syncGameIdField();
  const gameId = gameIdOf();
  if (!GAME_ID_RE.test(gameId))
    add("ng", "作品IDを入れてください（半角の小文字・数字・- で2〜30文字）");
  else add("ok", `作品ID: ${gameId}`);

  const total = draft.assets.reduce((n, a) => n + a.size, 0) + draft.code.length;
  if (total > LIMITS.total) add("ng", `全体が大きすぎます（${formatSize(total)}）`);

  const ul = $("checks");
  ul.textContent = "";
  for (const item of items) {
    const li = document.createElement("li");
    li.className = item.state;
    li.textContent = item.text;
    ul.append(li);
  }
  return items;
}

function downloadSubmission() {
  const items = renderChecks();
  const blocking = items.filter((i) => i.state === "ng");
  if (blocking.length) {
    alert("提出の前に直すところがあります:\n" + blocking.map((i) => "・" + i.text).join("\n"));
    return;
  }
  download(`${draft.studentId}-${gameIdOf()}.zip`, makeZip(packageFiles()), "application/zip");
}

function openForm() {
  if (!site.repo) {
    alert("提出フォームの場所が設定されていません（管理者向け: config.js の repo）");
    return;
  }
  const meta = readMeta(draft.code);
  const params = new URLSearchParams({
    template: "submit-game.yml",
    title: `[提出] ${meta.title || gameIdOf() || "作品"}`,
    "student-id": draft.studentId,
    "game-id": gameIdOf(),
  });
  window.open(`https://github.com/${site.repo}/issues/new?${params}`, "_blank", "noopener");
}

function downloadBackup() {
  const date = new Date().toISOString().slice(0, 10);
  download(
    `backup-${gameIdOf() || "game"}-${date}.zip`,
    makeZip(packageFiles()),
    "application/zip",
  );
}

async function importZip(file) {
  let result;
  try {
    result = checkPackage(await readZip(await file.arrayBuffer()));
  } catch (err) {
    alert(`ZIPを読み込めませんでした: ${err.message}`);
    return;
  }
  if (result.code === null) {
    alert("このZIPには game.js が入っていません");
    return;
  }
  if (!confirm("今の下書きを、このZIPの中身で置き換えますか？")) return;

  const assets = [];
  for (const a of result.assets) {
    if (!ASSET_TYPES[a.ext]) continue;
    assets.push({
      name: a.name,
      ext: a.ext,
      size: a.data.length,
      dataUrl: await bytesToDataUrl(a.data, ASSET_TYPES[a.ext].mime),
    });
  }
  draft.assets = assets;
  const files = await readZip(await file.arrayBuffer());
  const metaFile = files.find((f) => f.name.endsWith("gg.json"));
  if (metaFile) {
    try {
      const meta = JSON.parse(new TextDecoder().decode(metaFile.data));
      if (typeof meta.author === "string") draft.studentId = meta.author;
      if (typeof meta.id === "string") draft.gameId = meta.id;
    } catch {
      // gg.json が読めなくても続ける
    }
  }
  $("student-id").value = draft.studentId;
  setCode(result.code);
  syncGameIdField();
  renderAssets();
  if (result.errors.length)
    alert("読み込みましたが、直すところがあります:\n" + result.errors.join("\n"));
  showTab("code");
  runGame();
}

async function loadSample(path) {
  const res = await fetch(`../${path}/game.js`);
  if (!res.ok) throw new Error(`サンプルを読み込めませんでした（${res.status}）`);
  return res.text();
}

// ---------------- 起動 ----------------

async function init() {
  for (const btn of document.querySelectorAll("[data-tab]")) {
    btn.addEventListener("click", () => showTab(btn.dataset.tab));
  }

  for (const s of site.samples) {
    const opt = document.createElement("option");
    opt.value = s.path;
    opt.textContent = s.title;
    $("sample-select").append(opt);
  }

  const saved = await loadDraft().catch(() => undefined);
  if (saved && typeof saved.code === "string") {
    draft = { ...draft, ...saved };
  } else if (site.samples[0]) {
    draft.code = await loadSample(site.samples[0].path).catch(() => "");
  }
  codeEl.value = draft.code;
  $("student-id").value = draft.studentId;
  syncGameIdField();
  updateGutter();
  renderAssets();
  showTab("code");
  refreshHistory();
  loadGuide();

  codeEl.addEventListener("input", () => {
    draft.code = codeEl.value;
    runState.changedSinceRun = true;
    updateGutter();
    scheduleSave();
  });
  codeEl.addEventListener("scroll", () => {
    gutterEl.scrollTop = codeEl.scrollTop;
  });
  codeEl.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    // AIの「できない」答えを貼ったときは、コードを変えずに相談欄を出す
    if (parseRequest(text)) {
      e.preventDefault();
      showRequest(parseRequest(text));
      return;
    }
    // 答えを丸ごと貼ったときだけ、コードの部分を取り出す
    if (
      text.includes("```") &&
      codeEl.selectionStart === 0 &&
      codeEl.selectionEnd === codeEl.value.length
    ) {
      e.preventDefault();
      setCode(extractCode(text));
    }
  });
  codeEl.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      codeEl.setRangeText("  ", codeEl.selectionStart, codeEl.selectionEnd, "end");
      codeEl.dispatchEvent(new Event("input"));
    }
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      runGame();
    }
  });

  $("paste-run").addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) throw new Error("empty");
      if (handlePasted(text)) runGame();
    } catch {
      showTab("code");
      codeEl.focus();
      codeEl.select();
      toast("Ctrl + V で貼り付けてから「↻ 最初から」を押してください");
    }
  });
  $("sample-select").addEventListener("change", async (e) => {
    const path = e.target.value;
    e.target.value = "";
    if (!path) return;
    if (!confirm("今のコードをサンプルで置き換えますか？（素材はそのままです）")) return;
    setCode(await loadSample(path));
    runGame();
  });

  $("run").addEventListener("click", runGame);
  $("history-restore").addEventListener("click", () => {
    const h = selectedHistory();
    if (!h) return;
    if (!confirm(`ver ${h.ver ?? "なし"} のコードに戻しますか？（今のコードも履歴に残っています）`))
      return;
    setCode(h.code);
    runGame();
  });
  $("history-resume").addEventListener("click", () => {
    const h = selectedHistory();
    if (h) copyText(resumeText(h));
  });
  $("debug-toggle").addEventListener("change", (e) => {
    runState.frame?.contentWindow?.postMessage(
      { source: "gg-studio", type: "debug", on: e.target.checked },
      "*",
    );
    runState.frame?.focus();
  });
  $("snapshot").addEventListener("click", () => {
    if (!runState.frame) {
      toast("「📋 貼り付けて実行」でゲームを動かしてから押してください");
      return;
    }
    runState.frame.contentWindow.postMessage({ source: "gg-studio", type: "snapshot" }, "*");
  });
  $("fullscreen").addEventListener("click", () => {
    $("stage")
      .requestFullscreen?.()
      .then(() => runState.frame?.focus());
  });
  $("request-open").addEventListener("click", () => lastRequest && openRequestForm(lastRequest));
  $("request-copy").addEventListener(
    "click",
    () => lastRequest && copyText(requestText(lastRequest)),
  );
  $("request-close").addEventListener("click", hideRequest);
  $("copy-error").addEventListener("click", () => copyText(errorTextForAi()));
  $("goto-line").addEventListener(
    "click",
    () => runState.error?.line && gotoLine(runState.error.line),
  );

  $("copy-guide").addEventListener("click", () => {
    const extra = assetNamesText();
    copyText(extra ? `${guideText.trimEnd()}\n\n${extra}\n` : guideText);
  });
  $("copy-asset-names").addEventListener("click", () => {
    const text = assetNamesText();
    if (!text) toast("まだ素材がありません");
    else copyText(`${text}\n\nこの素材を使うように game.js を直して、全文を出力してください。`);
  });

  const drop = $("drop");
  $("asset-input").addEventListener("change", (e) => {
    addFiles([...e.target.files]);
    e.target.value = "";
  });
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    addFiles([...e.dataTransfer.files]);
  });

  $("student-id").addEventListener("input", (e) => {
    draft.studentId = e.target.value.trim();
    renderChecks();
    scheduleSave();
  });
  $("game-id").addEventListener("input", (e) => {
    if (e.target.readOnly) return;
    draft.gameId = e.target.value.trim();
    renderChecks();
    scheduleSave();
  });
  $("download-zip").addEventListener("click", downloadSubmission);
  $("open-form").addEventListener("click", openForm);
  $("backup-zip").addEventListener("click", downloadBackup);
  $("import-zip").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) importZip(file);
  });
  $("reset").addEventListener("click", async () => {
    if (
      !confirm(
        "コードと素材を消して、はじめから作りますか？\n（先に「ZIPで保存」しておくと元に戻せます）",
      )
    ) {
      return;
    }
    draft.assets = [];
    renderAssets();
    setCode(site.samples[0] ? await loadSample(site.samples[0].path).catch(() => "") : "");
    stopGame();
  });
}

init();
