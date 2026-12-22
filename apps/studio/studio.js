// 制作ページ本体。コードの貼り付け・実行・素材・下書き保存・提出用ZIPをまとめて扱う。
import {
  ASSET_TYPES,
  checkPackage,
  CONTROL_KINDS,
  CONTROLS,
  controlsText,
  controlsWith,
  dropSetup,
  extOf,
  formatSize,
  GAME_ID_RE,
  hideAssets,
  hideMeta,
  linesAround,
  LIMITS,
  newGameId,
  parseNotes,
  parseRequest,
  mergeStandIns,
  parseSetup,
  readAssets,
  readMeta,
  sanitizeSlug,
  setAssets,
  setMetaFields,
  titleColors,
  workFolderName,
} from "./rules.js";
import { enqueue, feedbackEnabledBySite, flush, makeItem } from "./feedback.js";
import {
  addHistory,
  deleteOwnAsset,
  deleteProject,
  getSetting,
  giveOwnIds,
  listHistory,
  listOwnAssets,
  putHistory,
  listProjects,
  readEverything,
  writeRestored,
  newProjectKey,
  saveOwnAsset,
  saveProject,
  setSetting,
} from "./store.js";
import {
  BACKUP_MARK,
  BACKUP_MAX_BYTES,
  backupDue,
  backupFiles,
  planRestore,
  readBackup,
} from "./backup.js";
import { parse } from "./acorn.js";
import { guardLoops, loopMessage } from "./loop-guard.js";
import { makeSmallZip, makeZip, readZip } from "./zip.js";
import { MEMBER_ID_RE, toMemberId } from "./member-id.js";
import {
  buildAssetSyncPrompt,
  buildPrompt,
  assetJobsText,
  buildThumbPrompt,
  PURPOSES,
  purposeById,
  visibleFields,
} from "./prompts.js";
import {
  codeHash,
  isMerged,
  isPending,
  isSameAsLast,
  newWorkKey,
  oneClickEnabled,
  sendMove,
  sendSubmit,
  submitStage,
  waitResult,
  WORK_KEY_RE,
} from "./submit.js";
import {
  BUILTIN_SE,
  builtinSeIn,
  cellRect,
  detectGrid,
  GENRES,
  gridSize,
  libraryIdsIn,
  OWN_ID_RE,
  ownIdsIn,
  unknownLibraryIdsIn,
  compactAssetLines,
  sortLibrary,
} from "./library.js";
import { absorbAssets, foldersOf, LABEL_MAX, newOwnId, uniqueLabel } from "./own-assets.js";

const site = window.GG_SITE || { repo: "", samples: [], games: [] };
const $ = (id) => document.getElementById(id);

/** 今開いている作品。ブラウザに自動保存される（学籍番号だけは全作品共通の設定） */
let draft = {
  key: "",
  code: "",
  assetTold: 1, // AI に伝わっている、素材の割り当ての番号（コードの assetVer と違えば、まだ伝わっていない）
  assetJobs: [], // 確定した素材の変更のうち、AI にやってほしいこと。コードを貼り付けたら空にする { from?, to, where }
  library: [], // 取り込んだライブラリ素材の ID
  gameId: "", // コードに id がないときだけ使う作品ID
  requests: [], // AI の「できない」答え（#GG-REQUEST）{ text: 開発者向け, student: 生徒向け, summary: できないこと, ver, engine, at }
  purpose: "", // 開発エディタで選んでいる状況
  prompts: {}, // 開発エディタの入力欄（状況ごと） { [状況]: { [欄]: 文字 } }
  // ワンクリック提出: 作品の鍵（はじめて提出したときに作る）、どのIDで提出したか、最後の提出の結果
  submitKey: "",
  submittedAs: null, // { memberId, gameId }
  toldBoth: false, // 「マウスとキーの両方を使います」のお知らせを出した
  lastSubmit: null, // { kind: "submit" | "move", ticket, state, launch?, merged?, message, prUrl, at, gameId, memberId?, codeHash?, from?, to? }
  studentId: "", // 学籍番号（このブラウザの中だけ。公開される場所には出さない）
  memberId: "", // メンバーID（作者として公開される名前。学籍番号から自動で決まる）
};

/** このブラウザに保存されている作品（一覧の表示用） */
let projects = [];

/** 最後の実行の様子 */
const runState = {
  frame: null,
  ok: null,
  changedSinceRun: true,
  error: null,
  timer: 0,
  titleChanged: false, // サムネイルを変えたあと、まだ動かし直していない
  looped: false, // 終わらないくり返しを止めた
  code: "", // 今プレイ画面で動かしているコード
  playSeq: null, // 古い版を試しに遊んでいるときは、その履歴の番号（最新なら null）
  snapshotFor: "", // 画面の状態をどこに使うか（"bug" なら「ゲームがバグった」の欄に入れる）
};

// ---------------- 共通 ----------------

/**
 * 画面の下に出す短いお知らせ。溜まらないように、ふつうのお知らせと注意（warn）を1つずつだけ出す
 * （新しいものが出たら、前のものは消す）。注意は、ふつうのお知らせでは消えない。押すとすぐ消える
 */
function toast(text, ms = 2600, { warn = false } = {}) {
  let box = document.querySelector(".toasts");
  if (!box) {
    box = document.createElement("div");
    box.className = "toasts";
    document.body.append(box);
  }
  box.querySelector(warn ? ".toast.warn" : ".toast:not(.warn)")?.remove();
  const el = document.createElement("div");
  el.className = warn ? "toast warn" : "toast";
  el.textContent = text;
  el.title = "押すと消えます";
  el.addEventListener("click", () => el.remove());
  box.append(el);
  setTimeout(() => el.remove(), ms);
}

/** 制作ページでコピーした文章（「貼り付けて実行」で取り違えに気づくため） */
const copiedByStudio = [];

async function copyText(text, kind = "other") {
  copiedByStudio.unshift({ text: text.trim(), kind });
  copiedByStudio.length = Math.min(copiedByStudio.length, 20);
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
    const { key, code, library, gameId, requests, purpose, prompts } = draft;
    const { submitKey, submittedAs, lastSubmit, basedOn, copyOf, toldBoth, assetTold, assetJobs } =
      draft;
    if (!key) return;
    await saveProject({
      key,
      code,
      library,
      gameId,
      requests,
      purpose,
      prompts,
      submitKey,
      submittedAs,
      lastSubmit,
      toldBoth,
      assetTold,
      assetJobs,
      basedOn,
      ...(copyOf ? { copyOf } : {}),
    });
    $("save-status").textContent = "このブラウザに保存しました";
    projects = await listProjects();
    renderProjects();
  } catch (err) {
    console.error(err);
    $("save-status").textContent =
      "保存できませんでした（「保存・提出」からバックアップしてください）";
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
  if (name === "submit") {
    renderChecks();
    refreshBackupInfo();
  }
  if (name === "prompt") renderPrompt();
  if (name === "library") {
    renderLibrary();
    // ほかのタブで足した素材も出す
    refreshOwnAssets()
      .then(renderLibrary)
      .catch(() => {});
  } else stopAutoplay();
}

/** 右側の表示（ゲーム｜コード｜メッセージ｜サムネイル）を切り替える */
function showView(name) {
  for (const btn of document.querySelectorAll("[data-view]")) {
    btn.setAttribute("aria-selected", String(btn.dataset.view === name));
  }
  for (const view of document.querySelectorAll(".view")) {
    view.hidden = view.id !== `view-${name}`;
  }
  if (name === "message") $("message-dot").hidden = true;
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
  // 「新しい作品を作る」のあとは、はじめてコードを貼ったときに作品を作る
  if (!draft.key && code.trim()) {
    draft.key = newProjectKey();
    setSetting("lastProject", draft.key).catch(() => {});
  }
  codeEl.value = code;
  draft.code = code;
  runState.changedSinceRun = true;
  updateGutter();
  updateEmptyState();
  scheduleSave();
  refreshHistory();
}

/** 「開発者向け」は、中に出すものがあるときだけ見せる */
function updateDevSection() {
  $("dev-section").hidden = $("ideas-box").hidden && $("send-feedback-row").hidden;
}

/** コードが空のあいだは「新しく作る」以外の状況と「最初から」を押せなくする */
function updateEmptyState() {
  const empty = !draft.code.trim();
  $("run").disabled = empty;
  for (const btn of document.querySelectorAll("#purpose-list .purpose")) {
    btn.disabled = empty && btn.dataset.purpose !== "new";
  }
}

/** ゲームの画面に「貼り付けて実行」の案内を出す（コードがないとき） */
function showStageEmpty() {
  stopGame();
  hideError();
  const stage = $("stage");
  stage.textContent = "";
  const p = document.createElement("p");
  p.className = "stage-empty";
  p.textContent = "AIのコードをコピーして「📋 貼り付けて実行」を押すと、ここでゲームが動きます";
  stage.append(p);
}

/** ChatGPT の答えを丸ごと貼ったときは、```js … ``` の中だけを取り出す */
function extractCode(text) {
  const blocks = [...text.matchAll(/```[a-zA-Z]*\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  // コードブロックがいくつかあれば、ゲームのコードが入っているもの
  return (
    (blocks.find((b) => /GG\s*\.\s*defineGame/.test(b)) ?? blocks[0] ?? text).replace(/\s+$/, "") +
    "\n"
  );
}

function gotoLine(line) {
  showView("code");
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
  updateMessageEmpty();
  showView("message");
  recordRequest(req);
}

/** 「できない」答えを作品に残し、開発者に送る */
async function recordRequest(req) {
  const text = (req.developer || req.raw).trim();
  if (!text) return;
  const key = text.replace(/\s+/g, " ");
  if (!draft.requests.some((r) => r.text.replace(/\s+/g, " ") === key)) {
    draft.requests.push({
      text,
      student: req.student || "", // メッセージ欄のログに出す（生徒向けの説明）
      summary: req.summary,
      ver: readMeta(draft.code).ver,
      engine: site.engineVersion || "", // このときのエンジンのバージョン
      at: Date.now(),
    });
    scheduleSave();
    renderIdeas();
    renderMessageLog();
  }
  await sendFeedback([{ kind: "request", text, ver: readMeta(draft.code).ver }]);
}

// ---------------- 開発者への自動送信 ----------------

/** 改善案・できないことを送信待ちに入れて送る（同じものは二度送らない） */
async function sendFeedback(list) {
  if (!feedbackEnabledBySite()) return;
  try {
    const meta = readMeta(draft.code);
    const items = [];
    for (const o of list) {
      items.push(
        await makeItem({
          kind: o.kind,
          gameId: draft.gameId,
          title: meta.title,
          // 送り先は部員みんなで見るシートなので、学籍番号は送らずメンバーIDだけにする
          // （連絡が要るときは、管理者が提出の中継のシートで学籍番号を引ける）
          memberId: draft.memberId,
          ver: o.ver,
          text: o.text,
        }),
      );
    }
    await enqueue(items);
    await flush();
  } catch (err) {
    console.warn(err);
  }
}

function hideRequest() {
  $("request-box").hidden = true;
  updateMessageEmpty();
}

function updateMessageEmpty() {
  $("message-empty").hidden = !$("request-box").hidden || !$("message-log").hidden;
}

/**
 * メッセージ欄のログ: AI のメッセージ（#GG-NOTES の「メッセージ」）と「できない」答えを、
 * 今の作品の全部の版から新しい順に出す
 */
function renderMessageLog() {
  const list = $("message-log");
  list.textContent = "";
  const entries = [];
  for (const h of historyItems) {
    const items = h.notes?.messages ?? [];
    if (items.length) entries.push({ kind: "message", at: h.savedAt ?? 0, ver: h.ver, items });
  }
  for (const r of draft.requests ?? []) {
    const text = r.student || (r.summary ? `できないこと: ${r.summary}` : r.text);
    entries.push({ kind: "request", at: r.at ?? 0, ver: r.ver, text });
  }
  entries.sort((a, b) => b.at - a.at);
  for (const e of entries) {
    const li = document.createElement("li");
    li.className = e.kind;
    const meta = document.createElement("p");
    meta.className = "meta";
    const hasVer = e.ver !== null && e.ver !== undefined;
    meta.textContent = [
      e.kind === "request" ? "🚫 AIの答え: 今のエンジンではできない" : "💬 AIからのメッセージ",
      hasVer ? (e.kind === "request" ? `ver ${e.ver} のあと` : `ver ${e.ver}`) : "",
      e.at
        ? new Date(e.at).toLocaleString("ja-JP", {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "",
    ]
      .filter(Boolean)
      .join("・");
    li.append(meta);
    if (e.items) {
      const ul = document.createElement("ul");
      for (const t of e.items) {
        const item = document.createElement("li");
        item.textContent = t;
        ul.append(item);
      }
      li.append(ul);
    } else {
      const pre = document.createElement("pre");
      pre.textContent = e.text;
      li.append(pre);
    }
    list.append(li);
  }
  list.hidden = !entries.length;
  updateMessageEmpty();
}

function requestText(req) {
  const meta = readMeta(draft.code);
  return [
    "【機能の相談】",
    `メンバーID: ${draft.memberId || "(未入力)"}`,
    `作品: ${meta.title || "(なし)"}（${draft.gameId || "作品IDなし"}）`,
    "",
    req.raw,
  ].join("\n");
}

function openRequestForm(req) {
  if (!site.repo) {
    copyText(requestText(req), "request");
    return;
  }
  const params = new URLSearchParams({
    template: "request-feature.yml",
    title: `[相談] ${req.summary || "できないこと"}`,
    "member-id": draft.memberId,
    "game-id": draft.gameId,
    student: req.student.slice(0, 2000),
    developer: req.developer.slice(0, 4000),
  });
  window.open(`https://github.com/${site.repo}/issues/new?${params}`, "_blank", "noopener");
}

/** 貼り付けた文章を処理する。AIの「できない」答えならコードは変えずに相談欄を出す */
/** AI に送る文章の目印（読み込み直したあとでも見分けられるように） */
const THUMB_MARK = "game.js は出さないでください。\n\n## 今のタイトル画面";
const PROMPT_MARKS = [
  "ここまでが説明書です",
  "game.js を実行したら次のエラーが出ました",
  "メモ（#GG-NOTES）付きで1つのコードブロックで出力してください",
  "のコードは使いません。",
];

/**
 * 「貼り付けて実行」で、明らかに AI の答えではないものを貼ろうとしていないか調べる。
 * @returns {string | null} 取り違えていそうなら、部員に見せる文章
 */
function pasteMistake(text, { needCode = true } = {}) {
  const t = text.trim();
  const copied = copiedByStudio.find((c) => c.text === t);
  const kind = copied?.kind ?? (PROMPT_MARKS.some((m) => t.includes(m)) ? "prompt" : null);
  const howTo =
    "ChatGPT の答えのコードの右上にある「コピー」ボタンを押してから、もう一度「📋 貼り付けて実行」を押してください。";
  if (kind === "prompt" || kind === "error")
    return [
      "今コピーされているのは、制作ページで作った「AI に送る文章」です。",
      "先に ChatGPT に貼り付けて送り、返ってきた答えのコードをコピーするのを忘れていませんか？",
      "",
      howTo,
    ].join("\n");
  if (kind === "request")
    return [
      "今コピーされているのは、部員に送る「できないこと」の相談文です。",
      "AI の答えのコードをコピーするのを忘れていませんか？",
      "",
      howTo,
    ].join("\n");
  if (needCode && !/GG\s*\.\s*defineGame/.test(extractCode(text)))
    return [
      kind === "asset"
        ? "今コピーされているのは、素材を使うためのコードの一部です。"
        : "今コピーされているものは、ゲームのコード（GG.defineGame）ではないようです。",
      "AI の答えのコードをコピーするのを忘れていませんか？",
      "",
      howTo,
      "（自分でコードを書き換えたいときは「コード」画面で直接書いてください）",
    ].join("\n");
  return null;
}

function warnPasteMistake(message) {
  return ask(message, [{ label: "わかった（貼り付けをやめる）", value: "ok", primary: true }]);
}

async function handlePasted(text) {
  // 自分で作った文章（説明書には #GG-REQUEST の書き方も入っている）を先に見分ける
  const own = pasteMistake(text, { needCode: false });
  if (own) {
    await warnPasteMistake(own);
    return false;
  }
  const req = parseRequest(text);
  if (req) {
    showRequest(req);
    return false;
  }
  if (parseSetup(text) && !/GG\s*\.\s*defineGame/.test(text)) {
    await warnPasteMistake(
      "これは、サムネイル（名前・説明・色）の答えです。\n右側の「サムネイル」のタブにある「AIの答えを貼り付ける」に貼ってください。",
    );
    if (draft.code.trim()) showView("thumb");
    return false;
  }
  const mistake = pasteMistake(text);
  if (mistake) {
    await warnPasteMistake(mistake);
    return false;
  }
  hideRequest();
  const key = draft.key;
  const code = extractCode(text);
  // ほかの作品を開いたまま、「新しく作る」の答えを貼ることもある
  const forNew = !draft.code.trim() || readMeta(code).id === pendingId;
  // 「新しく作る」で作ったコードをはじめて貼ったら、次は効果音などを入れることが多いので「素材に関する依頼」を開く
  const first = currentPurpose().id === "new";
  const placed = await placePastedCode(dropSetup(code), parseSetup(text) ?? {});
  if (placed) clearSentForm({ key, created: forNew && draft.key !== key });
  if (placed && first && draft.code.trim()) {
    draft.purpose = "assets";
    scheduleSave();
    showTab("prompt");
    toast("動いたら、次は「素材に関する依頼」で効果音を入れてみましょう");
  }
  return placed;
}

// ---------------- バージョン ----------------

/** バージョンは作品ごとに残す */
function historyKey() {
  return draft.key;
}

let historyItems = [];

async function refreshHistory() {
  try {
    historyItems = await listHistory(historyKey());
    for (const h of historyItems) {
      if (h.notes === undefined) h.notes = parseNotes(h.code);
      // メッセージの見出しができる前に記録した版は、ここで読み直す
      else if (h.notes && !h.notes.messages) h.notes.messages = parseNotes(h.code)?.messages ?? [];
    }
  } catch {
    historyItems = [];
  }
  const select = $("play-version");
  const keep = runState.playSeq;
  select.textContent = "";
  const latest = document.createElement("option");
  latest.value = "";
  const curVer = readMeta(draft.code).ver;
  latest.textContent = `最新${curVer !== null ? `（ver ${curVer}）` : ""}`;
  select.append(latest);
  for (const h of historyItems) {
    if (h.code === draft.code) continue; // 最新と同じものは「最新」として出す
    const opt = document.createElement("option");
    opt.value = String(h.seq);
    opt.textContent = versionLabel(h);
    if (brokenVersion(h)) opt.className = "broken";
    select.append(opt);
  }
  select.value = keep !== null && historyItems.some((h) => h.seq === keep) ? String(keep) : "";
  if (select.value === "") runState.playSeq = null;
  renderPlayBanner();
  renderIdeas();
  renderMessageLog();
  if (draft.purpose === "revert") renderPurposeForm();
  else updatePromptPreview(); // コードが入ると「まだコードがありません」が消える
}

/** バージョン一覧に出す名前（⚠ バグあり・🔧 バグを直した版の印つき） */
function versionLabel(h) {
  const time = new Date(h.savedAt).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const mark = brokenVersion(h)
    ? "⚠ バグあり　"
    : h.notes?.bugfixOf !== null && h.notes?.bugfixOf !== undefined
      ? "🔧 "
      : "";
  return `${mark}${h.ver !== null ? `ver ${h.ver}` : "ver なし"}　${h.title || ""}（${time}）`;
}

/** 古い版を試しに遊んでいるときの帯 */
function renderPlayBanner() {
  const h = playingHistory();
  $("play-banner").hidden = !h;
  if (!h) return;
  const cur = readMeta(draft.code).ver;
  $("play-banner-text").textContent =
    `ver ${h.ver ?? "なし"} を試しに遊んでいます（最新は ver ${cur ?? "なし"}）。作品のコードは最新のままです。`;
  renderHistoryNotes();
}

function playingHistory() {
  return runState.playSeq === null
    ? undefined
    : historyItems.find((h) => h.seq === runState.playSeq);
}

/** 後のバージョンのメモで「この ver のバグを直した」と書かれていれば、その修正の内容を返す */
function brokenVersion(h) {
  if (h.ver === null || h.ver === undefined) return "";
  const fix = historyItems.find(
    (o) => o !== h && o.notes?.bugfixOf === h.ver && (o.ver === null || o.ver > h.ver),
  );
  if (!fix) return "";
  const what = fix.notes.bugfix;
  return `ver ${fix.ver ?? "?"} で直したバグ${what ? `: ${what}` : ""}`;
}

/** 選んでいるバージョンのメモ（変更点・バグ修正）を見せる */
function renderHistoryNotes() {
  const box = $("history-notes");
  const h = playingHistory();
  box.textContent = "";
  const notes = h?.notes;
  const broken = h ? brokenVersion(h) : "";
  if (!h || (!notes?.changes.length && !notes?.bugfix && !broken)) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  if (broken) {
    const p = document.createElement("p");
    p.className = "broken";
    p.textContent = `⚠ この版にはバグがあります（${broken}）`;
    box.append(p);
  }
  if (notes?.bugfixes?.length) {
    const p = document.createElement("p");
    p.textContent = `🔧 ver ${notes.bugfixOf ?? "?"} のバグ修正:`;
    const ul = document.createElement("ul");
    for (const c of notes.bugfixes) {
      const li = document.createElement("li");
      li.textContent = c;
      ul.append(li);
    }
    box.append(p, ul);
  }
  if (notes?.changes.length) {
    const p = document.createElement("p");
    p.textContent =
      notes.prev !== null && notes.prev !== undefined
        ? `ver ${notes.prev} → ver ${h.ver ?? "なし"} の変更点:`
        : `ver ${h.ver ?? "なし"} の変更点:`;
    const ul = document.createElement("ul");
    for (const c of notes.changes) {
      const li = document.createElement("li");
      li.textContent = c;
      ul.append(li);
    }
    box.append(p, ul);
  }
}

/** この作品のすべてのバージョンから、AIの改善案を集める（同じ文は1回だけ） */
function collectIdeas() {
  const seen = new Map();
  const sources = [...historyItems].reverse(); // 古い順
  const current = parseNotes(draft.code);
  if (current) sources.push({ ver: readMeta(draft.code).ver, notes: current });
  for (const h of sources) {
    for (const idea of h.notes?.ideas ?? []) {
      const key = idea.replace(/\s+/g, " ").trim();
      if (!seen.has(key)) seen.set(key, { text: idea, vers: [] });
      const entry = seen.get(key);
      if (h.ver !== null && h.ver !== undefined && !entry.vers.includes(h.ver))
        entry.vers.push(h.ver);
    }
  }
  for (const r of draft.requests ?? []) {
    const key = `request:${r.text.replace(/\s+/g, " ").trim()}`;
    if (!seen.has(key)) seen.set(key, { text: r.text, vers: [], request: true });
    const entry = seen.get(key);
    if (r.ver !== null && r.ver !== undefined && !entry.vers.includes(r.ver))
      entry.vers.push(r.ver);
  }
  return [...seen.values()];
}

function renderIdeas() {
  const ideas = collectIdeas();
  $("ideas-box").hidden = ideas.length === 0;
  updateDevSection();
  $("ideas-summary").textContent = `AIからの改善案・相談（開発者向け）${ideas.length} 件`;
  const list = $("ideas-list");
  list.textContent = "";
  for (const idea of ideas) {
    const li = document.createElement("li");
    const ver = document.createElement("span");
    ver.className = "meta";
    ver.textContent = [
      idea.request ? "できなかったこと（#GG-REQUEST）" : "",
      idea.vers.length ? `ver ${idea.vers.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("・");
    const text = document.createElement("pre");
    text.textContent = idea.text;
    li.append(ver, text);
    list.append(li);
  }
}

async function rememberVersion() {
  const meta = readMeta(draft.code);
  if (!draft.code.trim() || parseRequest(draft.code)) return;
  try {
    // どの版をもとにしたかは制作ページが覚えている（AI には書かせない）
    const basePrev = draft.basedOn?.ver === meta.ver ? draft.basedOn.prev : null;
    const notes = parseNotes(draft.code, basePrev);
    // 名前・説明・色などを作品の欄で直しただけなら、同じ版の記録を書き換える（版は増やさない）
    const same = historyItems.find(
      (h) => h.ver !== null && h.ver === meta.ver && sameExceptNames(h.code, draft.code),
    );
    let added;
    if (same) {
      if (same.code !== draft.code) {
        await putHistory({ ...same, title: meta.title, code: draft.code });
        added = true;
      }
    } else {
      added = await addHistory({
        gameId: historyKey(),
        ver: meta.ver,
        title: meta.title,
        code: draft.code,
        notes,
        engine: site.engineVersion || "", // このときのエンジンのバージョン
      });
    }
    if (added) {
      await refreshHistory();
      refreshBackupInfo();
      askPersist();
      // 新しいメッセージが来たら、メッセージのタブに印を付ける（画面は切り替えない）
      const tab = document.querySelector('[data-view="message"]');
      const onMessage = tab?.getAttribute("aria-selected") === "true";
      if (notes?.messages?.length && !onMessage) $("message-dot").hidden = false;
    }
    const ideas = notes?.ideas ?? [];
    sendFeedback(ideas.map((text) => ({ kind: "idea", text, ver: meta.ver })));
  } catch (err) {
    console.error(err);
  }
}

/** 作品ID・名前・説明・色・素材の割り当てなど、画面で変えられる項目だけが違う（中身は同じ版） */
function sameExceptNames(a, b) {
  const blank = (code) => hideMeta(setMetaFields(hideAssets(code), { gameId: "" }));
  return blank(a) === blank(b);
}

// ---------------- 開発エディタ（プロンプトエディタ） ----------------

/** いちばん大きい ver + 1（前の版に戻って作るときも、ver が重ならないように） */
function nextVer() {
  const vers = historyItems.map((h) => h.ver).filter((v) => typeof v === "number");
  const cur = readMeta(draft.code).ver;
  if (typeof cur === "number") vers.push(cur);
  return vers.length ? Math.max(...vers) + 1 : 1;
}

function currentPurpose() {
  if (!draft.code.trim()) return purposeById("new");
  if (draft.purpose) return purposeById(draft.purpose);
  return purposeById(draft.code.trim() ? "bug" : "new");
}

/** 「新しく作る」の入力は、作品に関係なく共通（作品はコードを貼ったときにできるので） */
let newPromptValues = {};

function promptValues(id) {
  if (id === "new") return newPromptValues;
  draft.prompts ??= {};
  draft.prompts[id] ??= {};
  return draft.prompts[id];
}

function savePromptValues(id) {
  if (id === "new") setSetting("newPrompt", newPromptValues).catch(() => {});
  else scheduleSave();
}

function setPromptValue(id, key, value) {
  promptValues(id)[key] = value;
  savePromptValues(id);
  updatePromptPreview();
}

/** 状況の入力欄のうち、クリアで消すもの（チェックボックスは書いた文章ではなく設定なので残す） */
function clearableFields(id) {
  return purposeById(id).fields.filter((f) => f.type !== "check");
}

/**
 * 状況の入力欄を空にする。
 * sent（コピーしたときの中身）があれば、そのあと書きかえた欄はまだ送っていないので残す
 */
function clearForm(id, sent) {
  const values = promptValues(id);
  for (const { key } of clearableFields(id)) {
    if (!sent || (values[key] ?? "") === (sent[key] ?? "")) values[key] = "";
  }
  savePromptValues(id);
  renderPurposeForm();
}

/**
 * 最後に「AIに送る文章をコピー」したフォーム { id: 状況, key: 作品, values: そのときの中身 }。
 * AI の答えを待つあいだに再読み込みしても消せるように、ブラウザに保存する
 */
let lastCopied = null;

function setLastCopied(value) {
  lastCopied = value;
  setSetting("lastCopiedForm", value).catch(() => {});
}

/**
 * 貼り付けたコードが作品に入ったら、送り終わったフォームを空にする。
 * 「新しく作る」は、作品ができたら設定に関係なく空にする（次の作品のために）
 */
function clearSentForm({ key, created }) {
  if (created) clearForm("new");
  if (lastCopied?.key !== key) return; // ほかの作品のフォームは、その作品に貼るまで待つ
  if (!created && $("auto-clear").checked) clearForm(lastCopied.id, lastCopied.values);
  setLastCopied(null);
}

function selectPurpose(id) {
  draft.purpose = id;
  scheduleSave();
  renderPrompt();
}

function renderPrompt() {
  const list = $("purpose-list");
  const current = currentPurpose();
  list.textContent = "";
  for (const p of PURPOSES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "purpose";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(p.id === current.id));
    btn.dataset.purpose = p.id;
    const label = document.createElement("strong");
    label.textContent = p.label;
    const hint = document.createElement("small");
    hint.textContent = p.hint;
    btn.title = p.detail ?? "";
    btn.append(label, hint);
    btn.addEventListener("click", () => selectPurpose(p.id));
    list.append(btn);
  }
  updateEmptyState();
  renderPurposeForm();
}

/** 補足の説明（ⓘ を押したときだけ出す） */
function infoTip(text) {
  const info = document.createElement("details");
  info.className = "info";
  const mark = document.createElement("summary");
  mark.textContent = "i";
  mark.title = "説明";
  mark.setAttribute("aria-label", "説明を見る");
  const body = document.createElement("div");
  body.className = "info-body";
  body.textContent = text;
  info.append(mark, body);
  return info;
}

function renderPurposeForm() {
  const purpose = currentPurpose();
  const values = promptValues(purpose.id);
  const form = $("purpose-form");
  form.textContent = "";
  $("assets-area").hidden = purpose.id !== "assets";
  for (const f of visibleFields(purpose, values)) {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const label = document.createElement("label");
    label.textContent = f.label + (f.required ? "" : "");
    const id = `pf-${purpose.id}-${f.key}`;
    label.htmlFor = id;
    if (f.tip) {
      const head = document.createElement("div");
      head.className = "head";
      head.append(label, infoTip(f.tip));
      wrap.append(head);
    } else wrap.append(label);

    if (f.type === "version") {
      const select = document.createElement("select");
      select.id = id;
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = historyItems.length ? "選んでください" : "（まだバージョンがありません）";
      select.append(blank);
      for (const h of historyItems) {
        const opt = document.createElement("option");
        opt.value = String(h.seq);
        opt.textContent = versionLabel(h);
        select.append(opt);
      }
      select.value = historyItems.some((h) => String(h.seq) === values[f.key]) ? values[f.key] : "";
      const warn = document.createElement("p");
      warn.className = "field-warn";
      const check = () => {
        const chosen = historyItems.find((h) => String(h.seq) === select.value);
        const playing = playingHistory();
        const msgs = [];
        if (chosen && brokenVersion(chosen))
          msgs.push(`⚠ この版にはバグがあります（${brokenVersion(chosen)}）。`);
        if (chosen && playing && playing.seq !== chosen.seq) {
          msgs.push(
            `⚠ 今プレイ画面で遊んでいるのは ver ${playing.ver ?? "なし"} ですが、選択しているバージョンは ver ${chosen.ver ?? "なし"} です。`,
          );
        }
        warn.textContent = msgs.join(" ");
        warn.hidden = msgs.length === 0;
      };
      select.addEventListener("change", () => {
        setPromptValue(purpose.id, f.key, select.value);
        check();
      });
      check();
      wrap.append(select, warn);
    } else if (f.type === "snapshot") {
      const row = document.createElement("div");
      row.className = "row";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "今の画面の状態を取り込む";
      btn.addEventListener("click", () => {
        if (!runState.frame) {
          toast("先にゲームを動かして、おかしな場面で押してください");
          return;
        }
        runState.snapshotFor = "bug";
        runState.frame.contentWindow.postMessage({ source: "gg-studio", type: "snapshot" }, "*");
      });
      const has = String(values[f.key] ?? "").trim();
      row.append(btn);
      if (has) {
        const clear = document.createElement("button");
        clear.type = "button";
        clear.textContent = "消す";
        clear.addEventListener("click", () => {
          setPromptValue(purpose.id, f.key, "");
          renderPurposeForm();
        });
        row.append(clear);
      }
      wrap.append(row);
      if (has) {
        const state = document.createElement("small");
        state.textContent = "取り込み済み（もう一度押すと取り込み直します）";
        wrap.append(state);
      }
    } else if (f.type === "check") {
      const box = document.createElement("input");
      box.type = "checkbox";
      box.id = id;
      box.checked = values[f.key] !== "off";
      box.addEventListener("change", () =>
        setPromptValue(purpose.id, f.key, box.checked ? "" : "off"),
      );
      label.classList.add("inline");
      label.prepend(box);
    } else {
      const ta = document.createElement("textarea");
      ta.id = id;
      ta.rows = 4;
      ta.placeholder = f.placeholder ?? "";
      ta.value = values[f.key] ?? "";
      ta.addEventListener("input", () => setPromptValue(purpose.id, f.key, ta.value));
      wrap.append(ta);
    }
    form.append(wrap);
  }
  // 「ChatGPT を開く」は新しいチャットになるので、新しく始めるときだけ出す
  $("open-ai").hidden = !["new", "newai"].includes(purpose.id);
  updatePromptPreview();
}

function promptResult() {
  const purpose = currentPurpose();
  const values = promptValues(purpose.id);
  const revert = historyItems.find((h) => String(h.seq) === values.ver);
  return buildPrompt(purpose.id, {
    values,
    guide: personalGuide(),
    assetsText: assetNamesText(),
    assets: readAssets(draft.code),
    jobsText: jobsText(),
    catalogText: catalogText(),
    code: draft.code,
    ver: readMeta(draft.code).ver,
    codeParses: parses(draft.code),
    newGameId: draft.code.trim() ? draft.gameId : pendingGameId(),
    history: [...historyItems].reverse(),
    requests: draft.requests ?? [],
    engineVersion: site.engineVersion || "",
    // 素材の割り当ては前の版に戻すが、番号は今のものにする（古い番号のままだと、貼り付けのときに止まる）
    revertTo: revert
      ? {
          ver: revert.ver,
          code: setAssets(revert.code, { ver: readAssets(draft.code).ver }),
        }
      : undefined,
  });
}

/** コードに文法エラーがないか（実行はしない。new Function は組み立てるだけで呼ばない） */
let parseCache = { code: null, ok: false };
function parses(code) {
  if (parseCache.code !== code) {
    let ok = false;
    try {
      new Function(code);
      ok = Boolean(code.trim());
    } catch {
      ok = false;
    }
    parseCache = { code, ok };
  }
  return parseCache.ok;
}

/** 長すぎると無料の ChatGPT で貼れないことがある（目安。実際の上限は分からない） */
const PROMPT_WARN_CHARS = 30000;

function updatePromptPreview() {
  if (!$("prompt-preview")) return;
  renderAssetNotice();
  const { text, problems } = promptResult();
  const { id } = currentPurpose();
  const values = promptValues(id);
  $("clear-form").disabled = !clearableFields(id).some((f) => values[f.key]);
  // 作品ができる前の「新しく作る」は、設定に関係なく消す
  $("auto-clear-row").hidden = !draft.code.trim();
  $("prompt-preview").textContent = text;
  // 素材がない・コードがないなど、送っても意味がないときはコピーできなくする
  $("copy-prompt").disabled = problems.length > 0;
  $("prompt-problem").textContent = problems.join("\n");
  $("prompt-problem").hidden = problems.length === 0;
  const len = text.length;
  $("prompt-length").textContent =
    len > PROMPT_WARN_CHARS
      ? `約 ${len.toLocaleString()} 文字（長いので、貼れないときは部員に相談してください）`
      : `約 ${len.toLocaleString()} 文字`;
  $("prompt-length").classList.toggle("warn", len > PROMPT_WARN_CHARS);
}

function copyPrompt() {
  if (!guideText) {
    toast("説明書を読み込み中です。少し待ってからもう一度押してください");
    return;
  }
  const { text, missing, problems } = promptResult();
  if (problems.length) {
    alert(problems.join("\n"));
    return;
  }
  if (missing.length) {
    toast(`「${missing[0]}」を書いてください`);
    $("purpose-form").querySelector("textarea, select")?.focus();
    return;
  }
  copyText(text, "prompt");
  const { id } = currentPurpose();
  setLastCopied({ id, key: draft.key, values: { ...promptValues(id) } });
  if (TELLS_ASSETS.includes(id)) assetsTold();
}

// ---------------- 作品一覧 ----------------

// ---------------- 新しい作品の作品ID ----------------

/** 「新しく作る」の依頼文に入れる作品ID。その依頼文から作品ができるまで同じ値を使う */
let pendingId = "";

function pendingGameId() {
  if (!pendingId || projects.some((p) => p.gameId === pendingId)) {
    pendingId = uniqueGameId();
    setSetting("pendingGameId", pendingId).catch(() => {});
  }
  return pendingId;
}

/** このブラウザのほかの作品とぶつからない、新しい作品ID */
function uniqueGameId() {
  const used = new Set(projects.map((p) => p.gameId));
  let id;
  do id = newGameId();
  while (used.has(id) || id === pendingId);
  return id;
}

/** 先に作った作品ID で作品ができたら、次の「新しく作る」用に作り直す */
function usePendingId(id) {
  if (id !== pendingId) return;
  pendingId = "";
  pendingGameId();
}

function renderProjects() {
  const list = $("project-list");
  list.textContent = "";
  for (const p of projects) {
    const meta = readMeta(p.code);
    const current = p.key === draft.key;
    const li = document.createElement("li");
    li.className = current ? "project current" : "project";
    const info = document.createElement("div");
    info.className = "info";
    const name = document.createElement("strong");
    name.textContent =
      meta.title || (p.code.trim() ? "（タイトルなし）" : "（まだコードがありません）");
    const sub = document.createElement("span");
    sub.className = "meta";
    const when = new Date(p.updatedAt ?? Date.now()).toLocaleString("ja-JP", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    const parts = [];
    if (meta.ver !== null) parts.push(`ver ${meta.ver}`);
    parts.push(`オリジナル素材 ${ownIdsOf(p).length} 個`, `更新 ${when}`);
    if (p.copyOf) parts.push("バックアップから足した別の版");
    sub.textContent = parts.join("・");
    info.append(name, sub);

    const actions = document.createElement("div");
    actions.className = "actions";
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.textContent = current ? "編集中" : "開く";
    if (!current) openBtn.classList.add("primary");
    const open = async () => {
      if (!current && !(await leaveAssets())) return;
      if (!current) await openProject(p);
      showTab("prompt");
    };
    openBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      open();
    });
    // カードのどこを押しても開く（編集中の作品なら開発エディタに移動する）
    li.addEventListener("click", open);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "danger-quiet";
    del.textContent = "削除";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      removeProject(p);
    });
    actions.append(openBtn, del);
    li.append(info, actions);
    list.append(li);
  }
}

async function openProject(p) {
  if (savePending) await saveNow();
  stopGame();
  hideError();
  hideRequest();
  pending = null;
  draft = {
    key: p.key,
    code: p.code ?? "",
    assetTold: p.assetTold ?? readAssets(p.code ?? "").ver,
    assetJobs: p.assetJobs ?? [],
    library: p.library ?? [],
    gameId: p.gameId ?? "",
    requests: p.requests ?? [],
    purpose: p.purpose ?? "",
    prompts: p.prompts ?? {},
    submitKey: p.submitKey ?? "",
    submittedAs: p.submittedAs ?? null,
    lastSubmit: p.lastSubmit ?? null,
    toldBoth: !!p.toldBoth,
    basedOn: p.basedOn ?? null,
    copyOf: p.copyOf,
    studentId: draft.studentId,
    memberId: draft.memberId,
  };
  // 正しい作品ID がなければ、ここで付けてコードにも書き戻す
  if (draft.code.trim() && !GAME_ID_RE.test(draft.gameId)) draft.gameId = uniqueGameId();
  if (draft.code.trim() && readMeta(draft.code).id !== draft.gameId) {
    draft.code = setMetaFields(draft.code, { gameId: draft.gameId });
    scheduleSave();
  }
  runState.playSeq = null;
  // 学籍番号を入れる前に作った作品には、ここで作者を入れる
  if (
    draft.code.trim() &&
    MEMBER_ID_RE.test(draft.memberId) &&
    !MEMBER_ID_RE.test(readMeta(draft.code).author)
  ) {
    draft.code = setMetaFields(draft.code, { author: draft.memberId });
    scheduleSave();
  }
  codeEl.value = draft.code;
  runState.changedSinceRun = true;
  runState.ok = null;
  runState.titleChanged = false;
  thumbUndo = null;
  syncGameIdField();
  updateGutter();
  renderLibrary();
  refreshHistory();
  renderProjects();
  renderPrompt();
  if (p.key) setSetting("lastProject", p.key).catch(() => {});
  renderSubmitResult();
  resumeWaiting(draft);
  // コードがあれば、開いたときにそのまま動かす（再読み込みのあとも）
  if (draft.code.trim()) runGame();
  else showStageEmpty();
}

/** 新しい作品を始める。作品として保存するのは、はじめてコードを貼ったとき */
async function startNewDraft() {
  await openProject({ key: "", purpose: "new" });
}

async function createProject({
  code = "",
  library = [],
  gameId = "",
  submitKey = "",
  submittedAs = null,
} = {}) {
  const p = { key: newProjectKey(), code, library, submitKey, submittedAs };
  p.gameId = [gameId, readMeta(code).id].find((id) => GAME_ID_RE.test(id)) ?? uniqueGameId();
  await saveProject(p);
  projects = await listProjects();
  await openProject(projects.find((o) => o.key === p.key) ?? p);
  return p;
}

async function removeProject(p) {
  const title = readMeta(p.code).title || "この作品";
  if (
    !confirm(
      `「${title}」をこのブラウザから削除しますか？\nこれまでのバージョンも消えます。元に戻せないので、必要なら先にその作品を開いて、「保存・提出」の「この作品だけ書き出す」でファイルに残してください。`,
    )
  ) {
    return;
  }
  await deleteProject(p.key);
  projects = await listProjects();
  if (p.key === draft.key) {
    if (projects[0]) await openProject(projects[0]);
    else await startNewDraft();
  } else {
    renderProjects();
  }
}

// ---------------- 貼り付けたコードの作品IDが違うとき ----------------

/** ボタンを並べた確認画面を出し、押されたボタンの値を返す */
function ask(message, choices) {
  return new Promise((resolve) => {
    const dialog = $("choice-dialog");
    $("choice-message").textContent = message;
    const box = $("choice-buttons");
    box.textContent = "";
    for (const c of choices) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = c.label;
      if (c.primary) btn.className = "primary";
      btn.addEventListener("click", () => {
        dialog.close();
        resolve(c.value);
      });
      box.append(btn);
    }
    dialog.addEventListener("cancel", () => resolve("cancel"), { once: true });
    dialog.showModal();
  });
}

/**
 * 貼り付けたコードを今の作品に入れてよいか確かめて、入れる。
 * 作品の情報（作品ID・名前・説明・色など）は制作ページが管理して、コードに書き戻す。
 * AI が決めた名前と色（#GG-SETUP）を使うのは、新しい作品のときだけ。
 * @returns {Promise<boolean>} コードを入れたら true（そのあと実行する）
 */
async function placePastedCode(code, setup) {
  // 素材の割り当てを決まった場所と形にそろえる（書いていなければ、手で変える前の番号になる）
  const pastedAssets = readAssets(code).standIns;
  code = setAssets(code, {
    standIns: mergeStandIns(pastedAssets, pastedAssets, usedOwnIds(code)).standIns,
  });
  const pasted = readMeta(code);
  const hasWork = Boolean(draft.key && draft.code.trim());
  // 今の作品の ID。まだ作品がないときは「新しく作る」の依頼文で渡した ID
  const curId = hasWork ? draft.gameId : pendingGameId();
  const newId = pasted.id;

  if (GAME_ID_RE.test(newId) && newId !== curId) {
    const existing = projects.find((p) => p.key !== draft.key && p.gameId === newId);
    // まだ作品がなく、ほかの作品のコードでもないときは、AI が ID を写し間違えたとみなして直す
    if (hasWork || existing) {
      const choice = await askIdMismatch({ newId, hasWork, existing });
      if (choice === "cancel") return false;
      if (choice === "open") {
        await openProject(existing);
        toast(
          `「${readMeta(existing.code).title || newId}」を開きました。貼り付けるときは、もう一度「貼り付けて実行」を押してください`,
        );
        return false;
      }
      if (choice === "new") {
        const id = hasWork ? uniqueGameId() : curId;
        const fixed = fillMeta(code, { id, setup, prev: readMeta(""), ver: 1 });
        if (hasWork) await createProject({ code: fixed, gameId: id });
        else putCode(fixed, id, { ver: 1, prev: null });
        usePendingId(id);
        return true;
      }
      // "import": 今の作品に取り込む（下へ）
    }
  }

  if (hasWork && !(await checkAssetVer(code))) return false;
  const notices = [];
  if (hasWork) code = keepImports(code, notices);

  const prevMeta = readMeta(draft.code);
  const ver = hasWork ? (sameAsNow(code) ? prevMeta.ver : nextVer()) : 1;
  const base = hasWork ? pasteBase() : null;
  if (hasWork && newId && newId !== curId)
    notices.push(`作品IDを ${curId} に書き換えて取り込みました`);
  const fixed = fillMeta(code, {
    id: curId,
    setup,
    prev: hasWork ? prevMeta : readMeta(""),
    ver,
    notices,
  });
  putCode(fixed, curId, ver === prevMeta.ver && hasWork ? draft.basedOn : { ver, prev: base });
  if (!hasWork) usePendingId(curId);
  return true;
}

/**
 * 素材の割り当ての番号（assetVer）が今のコードと同じか確かめる。
 * 違えば、手で変えたことが AI に伝わっていない。コードの中の素材ID も古いので、全体を入れずに AI に直してもらう
 */
async function checkAssetVer(code) {
  if (readAssets(code).ver === readAssets(draft.code).ver) return true;
  const answer = await ask(
    "素材の割り当てを変えたことが、AI に伝わっていません。このコードは古い割り当てで作られているので、貼り付けを止めました（今の作品は変わっていません）。\n\n下のボタンで文章をコピーして AI に送り、出てきたコードを貼り付けてください。",
    [
      { value: "copy", label: "AIに伝える文章をコピー", primary: true },
      { value: "cancel", label: "閉じる" },
    ],
  );
  if (answer === "copy") copyAssetSync({ blocked: true });
  return false;
}

/**
 * 貼り付けたコードの standIns を、今の取り込みに合わせる。
 * 補ったことと、AI がやり残したことは notices に足す
 */
function keepImports(code, notices) {
  const pasted = readAssets(code).standIns;
  let now = readAssets(draft.code).standIns;
  // 「前のバージョンに戻して作る」のコードなら、取り込みもその版に戻す（取り込みが今と同じなら、もう戻したあと）
  const back = currentPurpose().id === "revert" ? revertTarget() : undefined;
  const keys = (o) => Object.keys(o).sort().join();
  const reverting = Boolean(back) && keys(pasted) !== keys(now);
  if (reverting) now = readAssets(back.code).standIns;
  const used = usedOwnIds(code);
  const { standIns, restored } = mergeStandIns(pasted, now, used);
  if (restored.length)
    notices.push(
      `コードから抜けていた取り込みを補いました（${restored.map(plainName).join("、")}）`,
    );
  const undone = reverting ? [] : draft.assetJobs.filter((j) => !used.includes(j.to));
  if (undone.length)
    notices.push(
      `頼んだ素材がコードにありません（${undone.map((j) => plainName(j.to)).join("、")}）。もう一度 AI に頼んでください`,
    );
  return setAssets(code, { standIns });
}

/** 作品ID が違うときに聞く（ほかの作品を開く・新しい作品・今の作品に取り込む・キャンセル） */
function askIdMismatch({ newId, hasWork, existing }) {
  const otherTitle = existing ? readMeta(existing.code).title || newId : "";
  const curTitle = readMeta(draft.code).title || "今の作品";
  const choices = [];
  if (existing) choices.push({ value: "open", label: `「${otherTitle}」を開く`, primary: true });
  choices.push({ value: "new", label: "新しい作品として始める", primary: !existing });
  if (hasWork) choices.push({ value: "import", label: `「${curTitle}」に取り込む` });
  choices.push({ value: "cancel", label: "キャンセル" });
  const whose = existing
    ? `このブラウザにある「${otherTitle}」のコードのようです（作品ID ${newId}）。`
    : `作品ID（${newId}）が違います。`;
  const message = hasWork
    ? `貼り付けたコードは、今開いている「${curTitle}」とは別の作品のものです。${whose}どうしますか？`
    : `貼り付けたコードは、${whose}どうしますか？`;
  return ask(message, choices);
}

/** 貼り付けたコードが、制作ページが管理する項目を除いて今のコードと同じ（貼り直しただけ） */
function sameAsNow(code) {
  return sameExceptNames(code, draft.code);
}

/** 「前のバージョンに戻して作る」で選んである版 */
function revertTarget() {
  const seq = promptValues("revert").ver;
  return historyItems.find((h) => String(h.seq) === seq);
}

/** 今回のコードの元にした版: 「前のバージョンに戻して作る」ならその版、ほかは今の最新 */
function pasteBase() {
  if (currentPurpose().id === "revert") {
    const to = revertTarget();
    if (to) return to.ver;
  }
  return readMeta(draft.code).ver;
}

/** AI が名前を書かなかったときの、仮の名前（title がないとエンジンが動かない） */
const NO_TITLE = "名前のないゲーム";

/**
 * 作品の情報をコードに書き戻す。
 * 今ある作品（prev）の値をそのまま使い、コードに書いてあっても取り込まない（変えるのはサムネイルのタブ）。
 * 新しい作品では、AI の #GG-SETUP → コードに書いてある値 の順に使う
 */
function fillMeta(code, { id, setup, prev, ver, notices = [] }) {
  const pasted = readMeta(code);
  // 仮の名前のままなら、安全な名前も仮の "game" なので、あとから来た値を使う
  if (prev.title === NO_TITLE)
    prev = { ...prev, title: "", slug: prev.slug === "game" ? "" : prev.slug };
  const first = (key) => prev[key] || setup[key] || pasted[key];
  const colors = [prev, setup, pasted].find((o) => o.colorTop && o.colorBottom) ?? {};
  const title = first("title");
  const author = [prev.author, draft.memberId].find((a) => MEMBER_ID_RE.test(a));
  if (!title) notices.push("名前がまだありません。右側の「サムネイル」のタブで付けてください");
  if ([pasted.title, setup.title].some((t) => prev.title && t && t !== prev.title))
    notices.push(
      `名前は「${prev.title}」のままにしました。変えるときは「サムネイル」のタブで直してください`,
    );
  if (notices.length) toast(notices.join("。"), 8000, { warn: true });
  return setMetaFields(code, {
    gameId: id,
    ver,
    author: author ?? (pasted.author || prev.author || "未入力"),
    title: title || NO_TITLE,
    slug: sanitizeSlug(first("slug")),
    howToPlay: first("howToPlay") || undefined,
    colorTop: colors.colorTop,
    colorBottom: colors.colorBottom,
  });
}

/** コードを作品に入れる（作品がまだなければ、ここで作品ができる） */
function putCode(code, id, basedOn) {
  draft.gameId = id;
  // AI が書いた新しいコードなので、AI は今の割り当てを知っている（今のコードの貼り直しでは分からない）
  if (!sameAsNow(code)) {
    draft.assetTold = readAssets(code).ver;
    draft.assetJobs = [];
  }
  draft.basedOn = basedOn;
  setCode(code);
  syncGameIdField();
}

// ---------------- 実行 ----------------

/** 当たり判定の表示: false / true（見た目に重ねる）/ "only"（判定だけ） */
function debugMode() {
  const v = $("debug-toggle").value;
  return v === "only" ? "only" : v === "on";
}

function stopGame() {
  clearTimeout(runState.timer);
  blockedInput = null;
  $("input-hint").hidden = true;
  $("both-box").hidden = true;
  if (runState.frame) runState.frame.remove();
  runState.frame = null;
  $("play-status").textContent = "";
}

function runGame() {
  const old = playingHistory();
  const code = old ? old.code : draft.code;
  if (!code.trim()) {
    showStageEmpty();
    return;
  }
  const req = parseRequest(code);
  if (req) {
    showRequest(req);
    return;
  }
  hideRequest();
  if (!old) {
    rememberVersion();
    syncLibraryFromCode(code);
  }
  runState.code = code;
  stopGame();
  $("keys").textContent = `操作: ${controlsText(readMeta(code).controls)}`;
  hideError();
  runState.ok = null;
  runState.titleChanged = false;
  runState.looped = false;
  runState.changedSinceRun = false;
  $("stage").querySelector(".stage-empty")?.remove();
  showView("game");

  const frame = document.createElement("iframe");
  // allow-same-origin を付けないので、ゲームのコードは制作ページの下書きなどに触れない
  frame.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
  frame.setAttribute("allow", "autoplay; gamepad; clipboard-write");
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
    sendRun(frame);
    return;
  }
  if (msg.source === "gg-play" && msg.type === "loop") {
    runState.looped = true;
    showError({
      lead: `${msg.line} 行目のくり返しが終わらないので、ゲームを止めました。AIに修正を依頼しましょう。`,
      title: `くり返しが終わりません（${msg.line} 行目）`,
      message: loopMessage(msg.line, msg.loop),
      messageForAi: loopMessage(null, msg.loop),
      line: msg.line,
    });
    return;
  }
  handleGameMessage(msg);
});

/** ゲーム画面に、コードと素材（ライブラリ＋オリジナル素材での差し替え）を渡して動かす */
async function sendRun(frame) {
  const assets = await playAssets(runState.code);
  if (runState.frame !== frame) return; // 待っているあいだに動かし直した
  frame.contentWindow.postMessage(
    {
      source: "gg-studio",
      type: "run",
      code: guardLoops(runState.code, parse),
      assets,
      debug: debugMode(),
    },
    "*",
  );
  frame.focus();
}

function handleGameMessage(msg) {
  if (msg.source !== "gg") return;
  if (msg.type === "snapshot") {
    if (!msg.data || msg.data.phase === "title" || msg.data.phase === "countdown") {
      toast("ゲームが始まってから押してください");
    } else if (runState.snapshotFor === "bug") {
      setPromptValue("bug", "snapshot", snapshotBody(msg.data));
      renderPurposeForm();
      toast("画面の状態を取り込みました");
    }
    runState.snapshotFor = "";
    return;
  }
  if (msg.type === "blocked-input") {
    // いちばん新しいものを出す。作品のコードが使おうとしている操作を優先する
    if (!Object.hasOwn(CONTROL_KINDS, msg.kind) || (blockedInput?.used && !msg.used)) return;
    blockedInput = { kind: msg.kind, used: !!msg.used };
    $("input-hint").hidden = false;
    return;
  }
  if (msg.type === "ready") {
    runState.ok = true;
    tellBoth();
    $("play-status").textContent = `「${msg.title}」を実行中`;
    runState.frame?.focus();
  } else if (msg.type === "error") {
    if (runState.looped) return; // くり返しを止めたときのエラー。もう行番号つきで出している
    runState.ok = false;
    showError({
      title: msg.line ? `エラー（${msg.line} 行目）` : "エラー",
      code: msg.code,
      // 埋め込み実行のせいで付く、生徒には関係ない前置きを外す
      message: String(msg.message || "")
        .replace(/^Uncaught /, "")
        .replace(/Failed to execute 'appendChild' on 'Node': /, ""),
      line: msg.line,
    });
  }
}

/** この作品では効かない操作（エンジンが、3回押されたときに知らせる） */
let blockedInput = null;

function openInputDialog() {
  if (!blockedInput) return;
  const { kind, used } = blockedInput;
  const name = CONTROL_KINDS[kind];
  const now = controlsText(readMeta(runState.code).controls);
  $("input-title").textContent = `${name}は、この作品では効きません`;
  $("input-reason").textContent = used
    ? `この作品が使う操作は「${now}」と書かれています。でも、コードの中では${name}も使おうとしています。AIが操作を書き忘れたのかもしれません。`
    : `この作品が使う操作は「${now}」だけです。${name}を使わないように作られているので、問題ではありません。`;
  $("input-advice").textContent = used
    ? "修正依頼をコピーして、AIに送ってください。"
    : `まちがえて押しただけなら、何もしなくて大丈夫です。${name}も使えるようにしたいときだけ、修正依頼をコピーしてAIに送ってください。`;
  $("input-dialog").showModal();
}

function inputTextForAi() {
  const { kind, used } = blockedInput;
  const name = CONTROL_KINDS[kind];
  const now = readMeta(runState.code).controls;
  const next = controlsWith(now, kind);
  const ask = used
    ? `${name}を押しても効きません。コードでは${name}を使おうとしていますが、controls が "${now}" なので効かないようです。${name}が必要なゲームなら controls を "${next}" に変えてください。なくても遊べるなら、controls はそのままにして、${name}を使うコードと説明を消してください。`
    : `${name}でも操作できるようにしたいです。controls を "${next}" に変えて、${name}を使った操作を足してください。何に使うかは、このゲームに合うように決めてください。`;
  return `${ask}\n\n直した game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。`;
}

/** マウスとキーの両方を使う作品は文化祭で選ばれにくいので、作品ごとに最初の1回だけ知らせる */
function tellBoth() {
  const { controls } = readMeta(runState.code);
  // controls のない前の作品と、前の版を試しに遊んでいるときは知らせない
  if (draft.toldBoth || playingHistory() || !Object.hasOwn(CONTROLS, controls)) return;
  const kinds = CONTROLS[controls];
  if (!kinds.includes("mouse") || kinds.length < 2) return;
  $("both-box").hidden = false;
  draft.toldBoth = true;
  scheduleSave();
}

const BOTH_TEXT_FOR_AI = `文化祭で遊んでもらいやすいように、マウスだけ、またはキーボードだけで遊べるゲームにしてください。どちらにするかは、このゲームのおもしろさが残るほうを選んでください。controls も、いちばん少ないものに書き直してください。

直した game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。`;

const PHASE_NAMES = {
  play: "プレイ中",
  ending: "終わった直後",
  result: "結果画面",
  error: "エラーで停止",
};

/** 画面の状態を、AIに貼れる文章にする */
function snapshotBody(data) {
  const objects = (data.objects || []).slice(0, 60);
  const lines = [
    `## おかしな場面の画面の状態（開始から ${data.time} 秒、${PHASE_NAMES[data.phase] || data.phase}）`,
    "",
    "### 画面にある物（作った順。layer が大きいほど手前、同じ layer なら後に作ったほうが手前）",
    "「大きさ」は見た目、「当たり判定」はぶつかったかを調べるときに使う形と大きさです（hitbox で変えられます）。",
  ];
  for (const o of objects) {
    const hidden = !o.visible ? "・非表示" : o.alpha < 1 ? `・alpha ${o.alpha}` : "";
    const physics = o.physics ? ` ${o.physics}` : "";
    lines.push(
      `#${o.no} ${o.label}  位置(${o.x}, ${o.y}) 大きさ ${o.w}×${o.h} 当たり判定 ${o.hitbox ?? "-"} layer ${o.layer}${hidden}${physics}`,
    );
  }
  if ((data.objects || []).length > objects.length) {
    lines.push(`…ほか ${data.objects.length - objects.length} 個`);
  }
  const notes = objects.flatMap((o) => o.notes.map((n) => `- #${o.no} ${o.label}: ${n}`));
  lines.push("", "### 自動で気づいたこと", ...(notes.length ? notes : ["- 特になし"]));
  return lines.join("\n");
}

/** エラーの番号ごとの一言（ゲーム画面のエラー表示と同じ） */
const ERROR_LEADS = {
  400: "コードにエラーがあり、正しく読み込めないようです。AIに修正を依頼しましょう。",
  500: "ゲームの途中でエラーが起きて、止まってしまいました。AIに修正を依頼しましょう。",
};

function showError(err) {
  runState.ok = false;
  runState.error = err;
  clearTimeout(runState.timer);
  $("play-status").textContent = "エラーで止まりました";
  const code = err.code === 400 ? 400 : 500;
  $("error-code").textContent = String(code);
  $("error-lead").textContent = err.lead ?? ERROR_LEADS[code];
  $("error-title").textContent = err.title;
  $("error-message").textContent = err.message;
  $("goto-line").hidden = !err.line;
  $("error-box").hidden = false;
  renderAssetNotice();
  showTab("prompt");
  // ゲーム画面のエラー表示の「修正依頼をコピー」でも、同じ文章（版の番号つき）をコピーできるようにする
  runState.frame?.contentWindow?.postMessage(
    { source: "gg-studio", type: "error-text", text: errorTextForAi() },
    "*",
  );
}

function hideError() {
  runState.error = null;
  $("error-box").hidden = true;
  renderAssetNotice();
}

function errorTextForAi() {
  const err = runState.error;
  if (!err) return "";
  const lines = [
    "game.js を実行したら次のエラーが出ました。",
    "",
    `エラー: ${err.messageForAi ?? err.message}`,
  ];
  const around = err.line ? linesAround(runState.code || draft.code, err.line) : "";
  if (around) lines.push("", "場所（→ の行。前後の行も付けています）:", "```js", around, "```");
  lines.push(
    "",
    "エラーの原因を直して、game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。直したところはメモの「バグ修正」に書いてください。",
  );
  return lines.join("\n");
}

// ---------------- 素材ライブラリ ----------------

/** library/ の素材の一覧（catalog.json）と、おすすめのサイト */
const lib = { assets: [], byId: new Map(), groups: {}, sites: {}, loaded: false, failed: false };
/** 素材エディタの表示（ライブラリ / オリジナル素材、ジャンル、さがす文字） */
const libUi = {
  mode: "library",
  genre: "icon",
  search: "",
  open: new Set(
    ["se:random", "bgm:random", "icon:random", "bg:random"].concat(
      ["se", "bgm", "icon", "bg"].map((g) => `own:${g}:all`),
    ),
  ), // 開いている小ジャンルとフォルダ（ジャンル:名前）
  editing: "", // 「✎」で開いているオリジナル素材の行
  picks: {}, // ランダムで選んだ素材 { [ジャンル]: ID[] }
};
/** ライブラリの素材の data URL（ゲーム画面に渡すため。一度読んだら覚えておく） */
const libDataUrls = new Map();
/** ライブラリを読み終わるまで待つため */
let libReady = Promise.resolve();

async function loadLibrary() {
  try {
    const [catalog, sites] = await Promise.all([
      fetch("../library/catalog.json").then((r) => (r.ok ? r.json() : Promise.reject())),
      fetch("../library/sites.json").then((r) => (r.ok ? r.json() : {})),
    ]);
    lib.assets = Array.isArray(catalog.assets) ? catalog.assets : [];
    lib.groups = catalog.groups && typeof catalog.groups === "object" ? catalog.groups : {};
    lib.sites = sites && typeof sites === "object" ? sites : {};
  } catch {
    lib.failed = true;
  }
  lib.byId = new Map(lib.assets.map((a) => [a.id, a]));
  lib.loaded = true;
  renderLibrary();
}

function libUrl(a) {
  return `../library/${a.file}`;
}

async function libDataUrl(id) {
  if (libDataUrls.has(id)) return libDataUrls.get(id);
  const a = lib.byId.get(id);
  if (!a) return null;
  try {
    const res = await fetch(libUrl(a));
    if (!res.ok) return null;
    const url = await bytesToDataUrl(
      new Uint8Array(await res.arrayBuffer()),
      res.headers.get("content-type") || ASSET_TYPES[extOf(a.file)]?.mime,
    );
    libDataUrls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

/** この作品に取り込んだ素材（コードで使われて自動で取り込んだものと、自分で取り込んだもの） */
function usableLibrary() {
  const ids = new Set((draft.library ?? []).filter((id) => lib.byId.has(id)));
  return sortLibrary([...ids].map((id) => lib.byId.get(id)));
}

/**
 * コードに出てきたライブラリの素材を、この作品に取り込む。
 * ライブラリにない素材ID（AI が作ってしまったもの）があれば知らせる
 */
async function syncLibraryFromCode(code) {
  await libReady;
  if (lib.failed) return;
  const have = new Set(draft.library ?? []);
  const added = libraryIdsIn(code, lib).filter((id) => !have.has(id));
  const missing = ownIdsIn(hideAssets(code)).filter((id) => !ownById(id));
  const unknown = [...unknownLibraryIdsIn(code, lib), ...missing];
  renderUsable(); // 使われているかどうか（🗑 を出すか）が変わる
  if (added.length) {
    draft.library = [...have, ...added];
    scheduleSave();
    renderUsable();
    updatePromptPreview();
    const names = added.map((id) => lib.byId.get(id).name);
    const shown =
      names.slice(0, 3).join("」「") + (names.length > 3 ? `」ほか ${names.length - 3} 個` : "」");
    toast(`コードで使われている素材を取り込みました:「${shown}`);
  }
  if (unknown.length) {
    toast(
      `素材一覧にない素材ID があります: ${unknown.join(", ")}。この音や画像は出ません。AI に「素材一覧にある素材IDだけを使って」と伝えてください`,
      8000,
      { warn: true },
    );
  }
}

/** ゲーム画面に渡す素材: 使えるライブラリ素材と、コードが使っているライブラリ素材・オリジナル素材 */
async function playAssets(code) {
  await libReady;
  const ids = new Set(usableLibrary().map((a) => a.id));
  for (const id of libraryIdsIn(code, lib)) ids.add(id);
  const assets = {};
  for (const id of ids) {
    const url = await libDataUrl(id);
    if (url) assets[id] = url;
  }
  for (const id of ownIdsIn(code)) {
    const a = ownById(id);
    if (a) assets[id] = a.dataUrl;
  }
  return assets;
}

/** 素材の行の、絵（音なら🔊）のボタン。押すと名前をコピーする */
function thumbButton(kind, src, name) {
  const thumb = document.createElement("button");
  thumb.type = "button";
  thumb.className = "thumb";
  thumb.title = "名前をコピー";
  if (kind === "image") {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.loading = "lazy";
    thumb.append(img);
  } else {
    thumb.textContent = "🔊";
  }
  thumb.addEventListener("click", () => copyText(name, "asset"));
  return thumb;
}

function playButton(src, name) {
  const play = document.createElement("button");
  play.type = "button";
  play.className = "icon";
  play.textContent = "▶";
  play.title = "聞いてみる";
  play.setAttribute("aria-label", `${name} を聞いてみる`);
  play.addEventListener("click", () => new Audio(src).play().catch(() => {}));
  return play;
}

/** 開発エディタの「素材に関する依頼」に出す、この作品で使える素材の一覧 */
function renderUsable() {
  const list = $("usable-list");
  if (!list) return;
  list.textContent = "";
  const usable = usableLibrary();
  const used = new Set(libraryIdsIn(draft.code, lib));
  for (const a of usable) {
    const li = document.createElement("li");
    li.className = "asset";
    li.dataset.id = a.id;
    li.append(thumbButton(a.kind, libUrl(a), a.name));
    const name = document.createElement("span");
    name.className = "asset-name";
    name.textContent = a.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = GENRES[a.genre].label;
    li.append(name, meta);
    if (a.kind === "sound") li.append(playButton(libUrl(a), a.name));
    // コードでまだ使われていない素材は、取り込みをやめられる（使われている素材は外すと AI に伝わらなくなるので出さない）
    if (!used.has(a.id)) {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "icon danger";
      del.textContent = "🗑";
      del.title = "取り込みをやめる（コードではまだ使われていません）";
      del.setAttribute("aria-label", `${a.name} の取り込みをやめる`);
      del.addEventListener("click", () => {
        dropLibrary(a.id);
        toast(`「${a.name}」の取り込みをやめました`);
      });
      li.append(del);
    }
    list.append(li);
  }
  // オリジナル素材
  const { standIns } = readAssets(draft.code);
  const own = ownIdsOf(draft);
  for (const id of own) {
    const asset = ownById(id);
    const { kind, label } = GENRES[genreOfId(id)];
    const li = document.createElement("li");
    li.className = "asset";
    li.dataset.id = id;
    if (asset) li.append(thumbButton(kind, asset.dataUrl, asset.label));
    const name = document.createElement("span");
    name.className = "asset-name";
    name.textContent = asset ? asset.label : `${id}（ファイルがありません）`;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = `${label}・提出すると${standInResult(id, standIns)}`;
    li.append(name, meta);
    if (asset && kind === "sound") li.append(playButton(asset.dataUrl, asset.label));
    list.append(li);
  }
  $("usable-count").textContent = `（${usable.length + own.length} 個）`;
  $("usable-total").textContent =
    usable.length + own.length
      ? ""
      : lib.failed
        ? "素材ライブラリを読み込めませんでした。ページを再読み込みしてください。"
        : "まだありません";
}

/** 素材エディタ全体を描き直す */
function renderLibrary() {
  for (const btn of document.querySelectorAll("[data-libmode]")) {
    btn.setAttribute("aria-checked", String(btn.dataset.libmode === libUi.mode));
  }
  $("lib-view").hidden = libUi.mode !== "library";
  $("own-view").hidden = libUi.mode !== "own";

  const tabs = $("lib-genre");
  tabs.textContent = "";
  for (const [id, g] of Object.entries(GENRES)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(id === libUi.genre));
    btn.dataset.genre = id;
    const count =
      libUi.mode === "library"
        ? lib.assets.filter((a) => a.genre === id).length
        : ownAssets.filter((a) => a.genre === id).length;
    btn.textContent = `${g.label}（${count}）`;
    btn.addEventListener("click", () => {
      stopAutoplay();
      libUi.genre = id;
      renderLibrary();
    });
    tabs.append(btn);
  }
  renderLibraryList();
  renderAssets();
}

/** ランダムで見せる数（効果音・アイコンは10選、BGM・背景は5選） */
const RANDOM_COUNT = { se: 10, icon: 10, bgm: 5, bg: 5 };
const OTHER_GROUP = "その他";

/** ジャンルの中の小ジャンル（catalog.json の groups の順。書いていないものは「その他」） */
function groupsOf(genre, assets) {
  const order = [...(lib.groups[genre] ?? [])];
  for (const a of assets) {
    const g = a.group || OTHER_GROUP;
    if (!order.includes(g)) order.push(g);
  }
  return order.filter((g) => assets.some((a) => (a.group || OTHER_GROUP) === g));
}

/** ランダムに選び直す（ジャンルごとに覚えておき、「ピックしなおす」まで同じものを見せる） */
function repick(genre) {
  const pool = lib.assets.filter((a) => a.genre === genre).map((a) => a.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  libUi.picks[genre] = pool.slice(0, RANDOM_COUNT[genre]);
}

/** ライブラリの素材1つの行 */
function libraryRow(a, imported) {
  const li = document.createElement("li");
  li.className = "asset";
  li.dataset.id = a.id;
  li.append(thumbButton(a.kind, libUrl(a), a.name));
  const info = document.createElement("div");
  info.className = "asset-info";
  const name = document.createElement("button");
  name.type = "button";
  name.className = "link asset-name";
  name.textContent = a.name;
  name.title = "素材ID をコピー";
  name.addEventListener("click", () => copyText(a.id, "asset"));
  const meta = document.createElement("span");
  meta.className = "meta";
  meta.textContent = [a.id, ...(a.tags ?? [])].join("・");
  info.append(name, meta);
  li.append(info);
  if (a.kind === "sound") li.append(playButton(libUrl(a), a.name));
  const btn = document.createElement("button");
  btn.type = "button";
  const has = imported.has(a.id);
  btn.textContent = has ? "取り込み済み（外す）" : "この作品に取り込む";
  if (!has) btn.className = "primary";
  btn.addEventListener("click", () => toggleImport(a));
  li.append(btn);
  return li;
}

/** 開いたり閉じたりできる欄。開いているかどうかを opened に key で覚えておく */
function groupDetails(key, title, opened = libUi.open) {
  const details = document.createElement("details");
  details.className = "lib-group";
  details.open = opened.has(key);
  details.addEventListener("toggle", () => {
    if (details.open) opened.add(key);
    else opened.delete(key);
  });
  const summary = document.createElement("summary");
  summary.textContent = title;
  const ul = document.createElement("ul");
  ul.className = "asset-list";
  details.append(summary, ul);
  return { details, ul };
}

/** 素材の名前・ID・タグに、さがす言葉が全部入っているか */
function matchesWords(a, words) {
  const text = [a.name, a.id, a.group ?? "", ...(a.tags ?? [])].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

/**
 * 開いたり閉じたりできる小ジャンルの欄。
 * 効果音なら「▶ 順番に再生」、ランダムの欄なら「ピックしなおす」を一番下に付ける
 */
function librarySection(key, title, assets, imported, { random = false } = {}) {
  const { details, ul } = groupDetails(`${libUi.genre}:${key}`, `${title}（${assets.length}）`);
  details.dataset.group = key;
  for (const a of assets) ul.append(libraryRow(a, imported));
  const row = document.createElement("div");
  row.className = "row";
  if (libUi.genre === "se" && assets.length) row.append(autoplayButton(key, assets));
  if (random) {
    const again = document.createElement("button");
    again.type = "button";
    again.textContent = "🎲 ピックしなおす";
    again.addEventListener("click", () => {
      stopAutoplay();
      repick(libUi.genre);
      renderLibraryList();
    });
    row.append(again);
  }
  if (row.childElementCount) details.append(row);
  return details;
}

function renderLibraryList() {
  const list = $("lib-list");
  list.textContent = "";
  const words = libUi.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const inGenre = sortLibrary(lib.assets.filter((a) => a.genre === libUi.genre));
  const imported = new Set(draft.library ?? []);
  let shownCount = 0;
  if (words.length) {
    // さがしているときは、小ジャンルに分けずに全部から出す
    const found = inGenre.filter((a) => matchesWords(a, words));
    shownCount = found.length;
    if (found.length) {
      libUi.open.add(`${libUi.genre}:search`);
      list.append(librarySection("search", "さがした結果", found, imported));
    }
  } else if (inGenre.length) {
    if (!libUi.picks[libUi.genre]) repick(libUi.genre);
    const picks = libUi.picks[libUi.genre].map((id) => lib.byId.get(id)).filter(Boolean);
    list.append(
      librarySection("random", `🎲 ランダム${RANDOM_COUNT[libUi.genre]}選`, picks, imported, {
        random: true,
      }),
    );
    for (const g of groupsOf(libUi.genre, inGenre)) {
      const assets = inGenre.filter((a) => (a.group || OTHER_GROUP) === g);
      list.append(librarySection(g, g, assets, imported));
    }
    shownCount = inGenre.length;
  }
  markPlaying();
  const empty = $("lib-empty");
  empty.hidden = shownCount > 0;
  empty.textContent = lib.failed
    ? "素材ライブラリを読み込めませんでした。ページを再読み込みしてください。"
    : !lib.loaded
      ? "読み込んでいます…"
      : inGenre.length
        ? "さがしている素材は見つかりませんでした。"
        : `${GENRES[libUi.genre].label}の素材は、まだライブラリにありません。`;
}

// ---------------- 効果音の自動再生 ----------------

/** 今の自動再生（止めるときは token を変える） */
const autoplay = { token: 0, key: "", id: "", audio: null };

function stopAutoplay() {
  autoplay.token++;
  autoplay.audio?.pause();
  autoplay.audio = null;
  autoplay.key = "";
  autoplay.id = "";
  markPlaying();
}

/** 再生中の行と、ボタンの表示をそろえる */
function markPlaying() {
  for (const li of document.querySelectorAll("#lib-list li.playing"))
    li.classList.remove("playing");
  for (const sec of document.querySelectorAll("#lib-list .lib-group")) {
    const btn = sec.querySelector(".autoplay");
    const on = autoplay.key === sec.dataset.group;
    if (btn) btn.textContent = on ? "■ 止める" : "▶ 順番に再生";
    if (on && autoplay.id) {
      const li = sec.querySelector(`li[data-id="${autoplay.id}"]`);
      li?.classList.add("playing");
      li?.scrollIntoView({ block: "nearest" });
    }
  }
}

function autoplayButton(key, assets) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "autoplay";
  btn.addEventListener("click", () => {
    if (autoplay.key === key) stopAutoplay();
    else playInOrder(key, assets);
  });
  return btn;
}

/** 効果音を1つずつ、間を少しあけて順番に鳴らす */
async function playInOrder(key, assets) {
  stopAutoplay();
  const token = autoplay.token;
  autoplay.key = key;
  for (const a of assets) {
    if (autoplay.token !== token) return;
    autoplay.id = a.id;
    markPlaying();
    const audio = new Audio(libUrl(a));
    autoplay.audio = audio;
    await new Promise((resolve) => {
      const done = () => resolve();
      audio.addEventListener("ended", done);
      audio.addEventListener("error", done);
      setTimeout(done, 5000); // 長い音でも5秒で次へ
      audio.play().catch(done);
    });
    audio.pause();
    await new Promise((r) => setTimeout(r, 400));
  }
  if (autoplay.token === token) stopAutoplay();
}

/** ライブラリの素材の取り込みをやめる */
function dropLibrary(id) {
  draft.library = (draft.library ?? []).filter((o) => o !== id);
  importsChanged();
}

/** 取り込んだ素材が変わったので、保存して描き直す */
function importsChanged() {
  runState.changedSinceRun = true;
  scheduleSave();
  renderLibrary();
}

function toggleImport(a) {
  const has = (draft.library ?? []).includes(a.id);
  if (has) {
    if (
      libraryIdsIn(draft.code, lib).includes(a.id) &&
      !confirm(
        `「${a.name}」はコードで使われています。外すと AI に伝わらなくなります。外しますか？`,
      )
    )
      return;
    dropLibrary(a.id);
    return;
  }
  draft.library = [...(draft.library ?? []), a.id];
  toast(`「${a.name}」を取り込みました。「素材に関する依頼」で使えます`);
  importsChanged();
}

// ---------------- オリジナル素材 ----------------

/** オリジナル素材（全作品で共有）。コードには ID を直接書く */
let ownAssets = [];

async function refreshOwnAssets() {
  ownAssets = await listOwnAssets();
}

function ownById(id) {
  return ownAssets.find((a) => a.id === id);
}

/** 素材ID のジャンル（se-coin → se） */
function genreOfId(id) {
  return id.slice(0, id.indexOf("-"));
}

/** コードで使っているオリジナル素材の ID（standIns に書いてあるだけのものは入れない） */
function usedOwnIds(code = draft.code) {
  return ownIdsIn(hideAssets(code));
}

/** 作品のオリジナル素材の ID: コードで使っているものと、取り込んだもの（ファイルを消したものは、使っているときだけ） */
function ownIdsOf(p) {
  const imported = Object.keys(readAssets(p.code).standIns);
  return [...new Set([...usedOwnIds(p.code), ...imported.filter((id) => ownById(id))])].sort();
}

/** 代わりの素材として使えるか（同じジャンルのライブラリの素材か、内蔵の効果音） */
function canStandIn(id, to) {
  const genre = genreOfId(id);
  if (genre === "se" && Object.hasOwn(BUILTIN_SE, to)) return true;
  return !lib.loaded || lib.failed || lib.byId.get(to)?.genre === genre;
}

/** 素材ID の見せ方（分かるものは名前で） */
function assetName(id) {
  const name = ownById(id)?.label ?? lib.byId.get(id)?.name;
  if (name) return `「${name}」`;
  return Object.hasOwn(BUILTIN_SE, id) ? `「${BUILTIN_SE[id]}」（内蔵の音）` : id;
}

/** 提出した作品でどうなるか（例「コイン」になる / 鳴らない / 透明） */
function standInResult(id, standIns) {
  const to = standIns[id];
  if (to && canStandIn(id, to)) return `${assetName(to)}になる`;
  return GENRES[genreOfId(id)].kind === "sound" ? "鳴らない" : "透明";
}

/** ファイル名から最初の名前を決める（拡張子を外すだけ） */
function labelFromFile(fileName) {
  return fileName.replace(/\.[^.]+$/, "").trim();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("画像を読み込めませんでした"));
    img.src = src;
  });
}

/** 画像の不透明さを読む関数（スプライトシートの見当を付けるため） */
function alphaReader(img) {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return (x, y) => data[(y * canvas.width + x) * 4 + 3];
}

/** コマが2つ以上ありそうな画像か */
async function looksLikeSheet(dataUrl) {
  try {
    const img = await loadImage(dataUrl);
    if (Math.max(img.naturalWidth, img.naturalHeight) > 4096) return false;
    const grid = detectGrid(alphaReader(img), img.naturalWidth, img.naturalHeight);
    const { cols, rows } = gridSize(img.naturalWidth, img.naturalHeight, grid);
    return cols * rows >= 2;
  } catch {
    return false; // 読めない画像でも、そのまま置いておく（ゲームで表示されないので気づける）
  }
}

/** 追加の画面を開く（ファイルとフォルダを選ぶ） */
function openAddOwn() {
  const genre = GENRES[libUi.genre];
  $("own-dialog-title").textContent = `${genre.label}を追加する`;
  $("own-files").value = "";
  $("own-files").accept = Object.entries(ASSET_TYPES)
    .filter(([, t]) => t.kind === genre.kind)
    .map(([ext]) => "." + ext)
    .join(",");
  $("own-folder").value = "";
  $("own-sheet").checked = false;
  $("own-sheet-row").hidden = genre.kind !== "image";
  $("own-dialog-ok").disabled = true;
  $("own-dialog").showModal();
}

/** フォルダの入力欄に出す候補（今のジャンルで使っているフォルダ） */
function renderFolderOptions() {
  const box = $("own-folders");
  box.textContent = "";
  for (const name of foldersOf(ownAssets, libUi.genre)) {
    const option = document.createElement("option");
    option.value = name;
    box.append(option);
  }
}

async function addOwnFiles(files, folder, pickCell) {
  const genre = libUi.genre;
  const kind = GENRES[genre].kind;
  const problems = [];
  const added = [];
  for (const file of files) {
    const ext = extOf(file.name);
    const type = ASSET_TYPES[ext];
    if (!type || type.kind !== kind) {
      problems.push(
        `${file.name}: ${kind === "image" ? "画像（png jpg gif webp）" : "音（mp3 ogg wav m4a）"}を選んでください`,
      );
      continue;
    }
    const limit = kind === "image" ? LIMITS.image : LIMITS.sound;
    if (file.size > limit) {
      problems.push(`${file.name}: 大きすぎます（上限 ${formatSize(limit)}）`);
      continue;
    }
    if (ownAssets.length >= LIMITS.ownCount) {
      problems.push(`${file.name}: オリジナル素材は ${LIMITS.ownCount} 個までです`);
      continue;
    }
    let data = {
      dataUrl: await bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), type.mime),
      ext,
      size: file.size,
    };
    if (
      kind === "image" &&
      (pickCell || (genre === "icon" && (await looksLikeSheet(data.dataUrl))))
    )
      data = await chooseCell(file.name, data);
    if (!data) continue; // 「追加しない」
    const asset = {
      id: newOwnId(genre),
      label: uniqueLabel(labelFromFile(file.name), ownAssets),
      ...data,
      genre,
      folder: folder.trim().slice(0, LABEL_MAX),
      addedAt: Date.now(),
    };
    try {
      await saveOwnAsset(asset);
    } catch (err) {
      console.error(err);
      problems.push(`${file.name}: 保存できませんでした（ブラウザの空きが足りないかもしれません）`);
      break;
    }
    ownAssets.push(asset);
    added.push(asset);
  }
  if (added.length) {
    libUi.open.add(ownSectionKey(genre, ALL_OWN));
    if (added[0].folder) libUi.open.add(ownSectionKey(genre, `folder:${added[0].folder}`));
    const names = added.length === 1 ? `「${added[0].label}」` : `${added.length} 個の素材`;
    toast(`${names}を追加しました。使うときは「この作品に取り込む」を押してください`, 4000);
  }
  renderLibrary();
  if (problems.length) alert(problems.join("\n"));
}

// ---------------- 素材の変更をためて、まとめて確定する ----------------

/**
 * まだ確定していない変更。なければ null。確定するまで、コードも assetVer も変えない
 * { standIns: 変えたあとの割り当て, replaces: { [新しい素材]: { from, where } }, uses: { [素材]: 使う場面 } }
 */
let pending = null;

/** 確定してある割り当て（コードで使っているのに書いていないものは null で足す） */
function baseStandIns() {
  return mergeStandIns({}, readAssets(draft.code).standIns, usedOwnIds()).standIns;
}

function nowAssets() {
  return pending ?? { standIns: baseStandIns(), replaces: {}, uses: {} };
}

/** 変更を1つためる */
function stage(change) {
  if (!draft.code.trim()) {
    toast("先に「新しく作る」でゲームを作ってください");
    return;
  }
  pending = structuredClone(nowAssets());
  change(pending);
  renderLibrary();
}

/** ためた変更（素材1つにつき1行の文） */
function pendingChanges() {
  if (!pending) return [];
  const base = baseStandIns();
  const { standIns, replaces, uses } = pending;
  const out = [];
  for (const id of new Set([...Object.keys(base), ...Object.keys(standIns)])) {
    const parts = [];
    if (!Object.hasOwn(standIns, id)) parts.push("取り込みをやめる");
    else {
      if (!Object.hasOwn(base, id)) parts.push("取り込む");
      const job = replaces[id];
      if (job)
        parts.push(`${assetName(job.from)}と置きかえる${job.where ? `（${job.where}）` : ""}`);
      else if (uses[id]?.trim()) parts.push(`使う場面: ${uses[id].trim()}`);
      if ((base[id] ?? null) !== standIns[id])
        parts.push(standIns[id] ? `代わりは${assetName(standIns[id])}` : "代わりを使わない");
    }
    if (parts.length) out.push(`${assetName(id)}: ${parts.join("、")}`);
  }
  return out;
}

/** 「変更 3件」の欄 */
function renderPending() {
  const changes = pendingChanges();
  $("asset-pending").hidden = !changes.length;
  $("asset-pending-count").textContent = `まだ確定していない変更 ${changes.length} 件`;
  const ul = $("asset-pending-list");
  ul.textContent = "";
  for (const text of changes) {
    const li = document.createElement("li");
    li.textContent = text;
    ul.append(li);
  }
}

/** ためた変更をコードに入れ、番号（assetVer）を1回だけ上げて、AI に送る文章をコピーする */
function commitAssets() {
  if (!pendingChanges().length) return;
  const { standIns, replaces, uses } = pending;
  const used = usedOwnIds();
  // ファイルを消した素材は、使っていなければここで外す
  const kept = Object.fromEntries(
    Object.entries(standIns).filter(([id]) => ownById(id) || used.includes(id)),
  );
  const jobs = Object.keys(kept).flatMap((to) => {
    if (replaces[to]) return [{ ...replaces[to], to }];
    const where = uses[to]?.trim();
    return where ? [{ to, where }] : [];
  });
  // 前に確定して、まだコードに入っていないものも残す（外した素材と、頼み直した素材の分は除く）
  const redone = new Set(jobs.map((j) => j.to));
  const before = draft.assetJobs.filter((j) => Object.hasOwn(kept, j.to) && !redone.has(j.to));
  const toLibrary = Object.values(kept).filter((id) => lib.byId.has(id));
  draft.library = [...new Set([...draft.library, ...toLibrary])];
  draft.assetJobs = [...before, ...jobs];
  // 次に貼るのは、この変更への答え。前に選んだ「戻る版」の答えとは扱わない
  promptValues("revert").ver = "";
  pending = null;
  applyCode(setAssets(draft.code, { ver: readAssets(draft.code).ver + 1, standIns: kept }));
  importsChanged();
  const next = draft.assetJobs.length
    ? "AI に送り、出てきたコードを貼り付けてください"
    : "AI に送ってください";
  copyText(assetSyncText(), "prompt").then(() =>
    toast(`確定して、文章をコピーしました。${next}`, 6000),
  );
}

/**
 * 確定していない変更があるまま、画面を離れてよいか。
 * @returns {Promise<boolean>} 離れてよければ true
 */
async function leaveAssets() {
  const changes = pendingChanges();
  if (!changes.length) return true;
  const answer = await ask(
    `素材の変更が、まだ確定していません。\n${changes.map((c) => `・${c}`).join("\n")}`,
    [
      { value: "commit", label: "確定してAIへの文章をコピー", primary: true },
      { value: "discard", label: "変更を捨てる" },
      { value: "cancel", label: "戻る" },
    ],
  );
  if (answer === "cancel") return false;
  if (answer === "commit") commitAssets();
  else discardAssets();
  return true;
}

function discardAssets() {
  pending = null;
  renderLibrary();
}

/** この作品に取り込む（AI に使ってよいと伝える）・取り込みをやめる */
function toggleOwn(id) {
  if (Object.hasOwn(nowAssets().standIns, id)) {
    stage((p) => {
      delete p.standIns[id];
      delete p.replaces[id];
      delete p.uses[id];
    });
    return;
  }
  if (canImport()) stage((p) => (p.standIns[id] = baseStandIns()[id] ?? null));
}

function canImport() {
  const count = Object.keys(nowAssets().standIns).filter((id) => ownById(id)).length;
  if (count < LIMITS.assetCount) return true;
  alert(`1つの作品に取り込めるオリジナル素材は ${LIMITS.assetCount} 個までです`);
  return false;
}

/** 提出した作品で代わりに使う素材を選ぶ */
async function chooseStandIn(a) {
  const key = draft.key;
  const to = await pickStandIn(a, nowAssets().standIns[a.id] ?? "");
  if (to === null || draft.key !== key) return;
  stage((p) => (p.standIns[a.id] = to || null));
}

/** 使っている素材の中から、この素材と置きかえるものを選ぶ */
function openReplace(a) {
  const others = [
    ...libraryIdsIn(hideAssets(draft.code), lib),
    ...(a.genre === "se" ? builtinSeIn(draft.code) : []),
    ...usedOwnIds(),
  ].filter((id) => id !== a.id && (Object.hasOwn(BUILTIN_SE, id) || genreOfId(id) === a.genre));
  if (!others.length) {
    toast(
      `この作品で使っている${GENRES[a.genre].label}はまだありません。「使う場面」に書いてください`,
      5000,
    );
    return;
  }
  const old = nowAssets().replaces[a.id];
  $("replace-title").textContent = `「${a.label}」と置きかえる`;
  const select = $("replace-from");
  select.textContent = "";
  for (const id of others) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = assetName(id);
    select.append(option);
  }
  if (old && others.includes(old.from)) select.value = old.from;
  $("replace-where").value = old?.where ?? "";
  $("replace-ok").onclick = () => {
    const from = select.value;
    stage((p) => {
      p.replaces[a.id] = { from, where: $("replace-where").value.trim() };
      // 代わりがまだなければ、置きかえる前の素材（オリジナル素材なら、その代わり）を使う
      p.standIns[a.id] ??= OWN_ID_RE.test(from) ? (p.standIns[from] ?? null) : from;
    });
    $("replace-dialog").close();
  };
  $("replace-dialog").showModal();
}

// ---------------- 素材の割り当てを AI に伝える ----------------

/** 依頼文に、今の割り当て（assetVer と standIns）が入る状況 */
const TELLS_ASSETS = ["assets", "unstable", "revert", "newai"];

/** 今の割り当てを AI に送った（送る文章に入れた） */
function assetsTold() {
  draft.assetTold = readAssets(draft.code).ver;
  scheduleSave();
  renderAssetNotice();
}

/** 素材の名前（分からなければ ID のまま） */
function plainName(id) {
  return ownById(id)?.label ?? lib.byId.get(id)?.name ?? BUILTIN_SE[id] ?? id;
}

/** 確定したのに、まだコードに入っていない変更の文章 */
function jobsText() {
  const show = (id) => ({ id, name: `${ownById(id) ? "自分の素材" : ""}「${plainName(id)}」` });
  return assetJobsText(
    draft.assetJobs
      .filter((j) => ownById(j.to))
      .map((j) => ({
        ...(j.from ? { from: show(j.from) } : {}),
        to: show(j.to),
        where: j.where,
      })),
  );
}

function assetSyncText({ blocked = false } = {}) {
  return buildAssetSyncPrompt(readAssets(draft.code), {
    assetsText: assetNamesText(),
    jobsText: jobsText(),
    blocked,
  });
}

function copyAssetSync({ blocked = false } = {}) {
  copyText(assetSyncText({ blocked }), "prompt");
  assetsTold();
}

/** 確定した変更を AI に送ったか確かめるお知らせ。割り当ての入らない文章を送ろうとしているときに出す */
function renderAssetNotice() {
  const untold = Boolean(draft.code.trim()) && draft.assetTold !== readAssets(draft.code).ver;
  const included = $("error-box").hidden && TELLS_ASSETS.includes(currentPurpose().id);
  $("asset-notice").hidden = !untold || included;
}

/** オリジナル素材を消す。使っている作品があれば、名前を出して確かめる */
async function deleteOwn(a) {
  const users = projects.filter((p) => ownIdsOf(p.key === draft.key ? draft : p).includes(a.id));
  const titles = users.map((p) => `・${readMeta(p.code).title || "（タイトルなし）"}`);
  const message = titles.length
    ? `「${a.label}」は次の作品で使っています。\n${titles.join("\n")}\n\n削除すると、これらの作品では代わりの素材になります（決めていなければ、鳴らない・見えない状態になります）。元に戻せません。削除しますか？`
    : `「${a.label}」を削除しますか？ 元に戻せません。`;
  if (!confirm(message)) return;
  try {
    if (savePending) await saveNow();
    await deleteOwnAsset(a.id);
  } catch (err) {
    console.error(err);
    alert("削除できませんでした。ページを再読み込みして、もう一度試してください");
    return;
  }
  ownAssets = ownAssets.filter((o) => o.id !== a.id);
  projects = await listProjects();
  renderProjects();
  if (pending && !usedOwnIds().includes(a.id)) {
    delete pending.standIns[a.id];
    delete pending.replaces[a.id];
  }
  importsChanged();
}

/** 名前やフォルダを変える（どの作品でも同じ素材なので、全作品で変わる） */
async function editOwn(a, fields) {
  Object.assign(a, fields);
  await saveOwnAsset(a).catch((err) => {
    console.error(err);
    toast("保存できませんでした", 5000, { warn: true });
  });
  renderLibrary();
}

async function removeFolder(name) {
  const inside = ownAssets.filter((a) => a.genre === libUi.genre && a.folder === name);
  if (
    !confirm(
      `フォルダ「${name}」を削除しますか？\n中の ${inside.length} 個の素材は消えません（「すべてのオリジナル素材」に残ります）。`,
    )
  )
    return;
  for (const a of inside) await editOwn(a, { folder: "" });
}

const ALL_OWN = "all";
function ownSectionKey(genre, key) {
  return `own:${genre}:${key}`;
}

/** 「編集」で開く欄: 名前・フォルダ・削除 */
function ownEditor(a) {
  const box = document.createElement("div");
  box.className = "asset-opts";
  const field = (text, value, onChange, list) => {
    const label = document.createElement("label");
    label.textContent = text;
    const input = document.createElement("input");
    input.value = value;
    input.maxLength = LABEL_MAX;
    if (list) {
      input.setAttribute("list", list);
      input.placeholder = "なし";
    }
    input.addEventListener("change", () => onChange(input.value.trim()));
    label.append(input);
    return label;
  };
  const others = ownAssets.filter((o) => o !== a);
  box.append(
    field("名前", a.label, (v) => editOwn(a, { label: v ? uniqueLabel(v, others) : a.label })),
    field("フォルダ", a.folder, (v) => editOwn(a, { folder: v }), "own-folders"),
  );
  const del = document.createElement("button");
  del.type = "button";
  del.className = "danger";
  del.textContent = "🗑 削除";
  del.addEventListener("click", () => deleteOwn(a));
  box.append(del);
  return box;
}

/** 取り込んだ素材の行の下に出す: 提出した作品での代わりの素材と、置きかえの依頼 */
function ownUse(a) {
  const box = document.createElement("div");
  box.className = "own-use";
  const text = document.createElement("span");
  const { standIns, replaces, uses } = nowAssets();
  text.textContent = `提出すると: ${standInResult(a.id, standIns)}`;
  const button = (label, onClick) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  };
  box.append(
    text,
    button("代わりの素材を選ぶ", () => chooseStandIn(a)),
    button("使っている素材と置きかえる", () => openReplace(a)),
  );
  const job = replaces[a.id];
  if (job) {
    const line = document.createElement("span");
    line.textContent = `${assetName(job.from)}と置きかえる${job.where ? `（${job.where}）` : ""}`;
    box.append(
      line,
      button("置きかえをやめる", () => stage((p) => delete p.replaces[a.id])),
    );
  } else if (!usedOwnIds().includes(a.id)) {
    const input = document.createElement("input");
    input.placeholder = "使う場面（なくてもよい）例: ジャンプしたとき";
    input.setAttribute("aria-label", `${a.label} を使う場面`);
    input.maxLength = 200;
    input.value = uses[a.id] ?? "";
    input.dataset.use = a.id;
    // 書いているあいだは描き直さない（入力欄が作り直されて、続きを書けなくなるため）
    input.addEventListener("input", () => {
      pending ??= structuredClone(nowAssets());
      pending.uses[a.id] = input.value;
      for (const same of document.querySelectorAll(`#own-list input[data-use="${a.id}"]`))
        if (same !== input) same.value = input.value;
      renderPending();
    });
    box.append(input);
  }
  return box;
}

/** オリジナル素材1つの行 */
function ownRow(a, sectionKey) {
  const kind = GENRES[a.genre].kind;
  const used = usedOwnIds().includes(a.id);
  const imported = Object.hasOwn(nowAssets().standIns, a.id);
  const li = document.createElement("li");
  li.className = imported ? "asset own replaced" : "asset own";
  li.dataset.id = a.id;
  li.append(thumbButton(kind, a.dataUrl, a.label));
  const info = document.createElement("div");
  info.className = "asset-info";
  const name = document.createElement("span");
  name.className = "asset-name";
  name.textContent = a.label;
  const meta = document.createElement("span");
  meta.className = "meta";
  meta.textContent = `${a.id}・${formatSize(a.size)}`;
  info.append(name, meta);
  li.append(info);
  if (kind === "sound") li.append(playButton(a.dataUrl, a.label));
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = used ? "使用中" : imported ? "取り込み済み（外す）" : "この作品に取り込む";
  btn.disabled = used; // コードで使っているあいだは外せない
  if (!imported) btn.className = "primary";
  btn.addEventListener("click", () => toggleOwn(a.id));
  const editKey = `${sectionKey}:${a.id}`;
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "icon";
  edit.textContent = "✎";
  edit.title = "名前・フォルダ・削除";
  edit.setAttribute("aria-label", `${a.label} の名前やフォルダを変える・削除する`);
  edit.setAttribute("aria-expanded", String(libUi.editing === editKey));
  edit.addEventListener("click", () => {
    libUi.editing = libUi.editing === editKey ? "" : editKey;
    renderAssets();
  });
  li.append(btn, edit);
  if (imported) li.append(ownUse(a));
  if (libUi.editing === editKey) li.append(ownEditor(a));
  return li;
}

/** 開いたり閉じたりできるフォルダの欄 */
function ownSection(key, title, assets, folder = "") {
  const openKey = ownSectionKey(libUi.genre, key);
  const { details, ul } = groupDetails(openKey, `${title}（${assets.length}）`);
  details.dataset.group = key;
  for (const a of assets) ul.append(ownRow(a, openKey));
  if (folder) {
    const row = document.createElement("div");
    row.className = "row";
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "このフォルダを削除（素材は残す）";
    del.addEventListener("click", () => removeFolder(folder));
    row.append(del);
    details.append(row);
  }
  return details;
}

/** 「オリジナル素材」: 全作品で共有の素材を、ライブラリと同じようにフォルダごとに並べる */
function renderAssets() {
  renderPending();
  renderUsable();
  renderFolderOptions();
  const list = $("own-list");
  list.textContent = "";
  const { genre } = libUi;
  const assets = ownAssets
    .filter((a) => a.genre === genre)
    .sort((a, b) => a.label.localeCompare(b.label, "ja", { numeric: true }));
  if (assets.length) {
    list.append(ownSection(ALL_OWN, "すべてのオリジナル素材", assets));
    for (const f of foldersOf(assets, genre)) {
      const inside = assets.filter((a) => a.folder === f);
      list.append(ownSection(`folder:${f}`, f, inside, f));
    }
  }
  $("own-empty").hidden = assets.length > 0;
  $("own-empty").textContent = `オリジナルの${GENRES[genre].label}はまだありません。`;
  const total = ownAssets.reduce((n, a) => n + a.size, 0);
  $("asset-total").textContent = ownAssets.length
    ? `オリジナル素材 全部で ${ownAssets.length} 個・合計 ${formatSize(total)}（このブラウザの中だけに保存）`
    : "";
  $("own-add").textContent = `＋ ${GENRES[genre].label}を追加`;
  renderSites();
  updatePromptPreview(); // 送る文章の素材の一覧も変わる
}

// ---------------- 代わりの素材を選ぶ ----------------

/**
 * 提出した作品で代わりに使う素材を選ぶ画面。
 * @param {object} a オリジナル素材
 * @param {string} from 今の代わりの素材ID（なければ ""）
 * @returns {Promise<string | null>} 素材ID。"" は「代わりを使わない」、null は「やめる」
 */
function pickStandIn(a, from) {
  const dialog = $("assign-dialog");
  const imported = usableLibrary().filter((o) => o.genre === a.genre);
  const all = sortLibrary(lib.assets.filter((o) => o.genre === a.genre));
  const builtins = a.genre === "se" ? Object.keys(BUILTIN_SE) : [];
  const kind = GENRES[a.genre].kind;
  const state = { tab: "all", search: "" };
  const opened = new Set();

  $("assign-title").textContent = `「${a.label}」の代わりに、提出した作品で使う${
    kind === "sound" ? "音" : "画像"
  }`;
  const preview = $("assign-preview");
  preview.textContent = "";
  preview.append(thumbButton(kind, a.dataUrl, a.label));
  if (kind === "sound") preview.append(playButton(a.dataUrl, a.label));

  return new Promise((resolve) => {
    const onClose = () => resolve(null);
    const finish = (value) => {
      dialog.removeEventListener("close", onClose);
      dialog.close();
      resolve(value);
    };
    dialog.addEventListener("close", onClose, { once: true });

    const row = (id) => {
      const base = lib.byId.get(id);
      const li = document.createElement("li");
      li.className = "asset";
      li.dataset.id = id;
      if (base) li.append(thumbButton(kind, libUrl(base), base.name));
      const info = document.createElement("div");
      info.className = "asset-info";
      const name = document.createElement("span");
      name.className = "asset-name";
      name.textContent = base?.name ?? BUILTIN_SE[id];
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = id;
      info.append(name, meta);
      li.append(info);
      if (base && kind === "sound") li.append(playButton(libUrl(base), base.name));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = id === from ? "いまの代わり" : "これにする";
      btn.disabled = id === from;
      btn.addEventListener("click", () => finish(id));
      li.append(btn);
      return li;
    };
    const note = (text) => {
      const p = document.createElement("p");
      p.className = "note";
      p.textContent = text;
      return p;
    };
    const plainList = (ids) => {
      const ul = document.createElement("ul");
      ul.className = "asset-list";
      ul.append(...ids.map(row));
      return ul;
    };
    const group = (key, ids) => {
      const { details, ul } = groupDetails(key, `${key}（${ids.length}）`, opened);
      // 数が多いので、行は開いたときに作る
      const fill = () => {
        if (details.open && !ul.childElementCount) ul.append(...ids.map(row));
      };
      details.addEventListener("toggle", fill);
      fill();
      return details;
    };

    /** すべて: ライブラリと同じ小ジャンルごと。さがすときは分けない */
    const renderAll = (box) => {
      const words = state.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (words.length) {
        const found = all.filter((o) => matchesWords(o, words));
        box.append(
          found.length
            ? plainList(found.map((o) => o.id))
            : note("さがしている素材は見つかりませんでした。"),
        );
        return;
      }
      if (!all.length)
        box.append(note(`${GENRES[a.genre].label}の素材は、まだライブラリにありません。`));
      if (builtins.length) box.append(group("内蔵の音", builtins));
      for (const g of groupsOf(a.genre, all)) {
        box.append(
          group(
            g,
            all.filter((o) => (o.group || OTHER_GROUP) === g).map((o) => o.id),
          ),
        );
      }
    };
    const renderBody = () => {
      const box = $("assign-list");
      box.textContent = "";
      box.scrollTop = 0;
      if (state.tab === "all") renderAll(box);
      else
        box.append(
          imported.length
            ? plainList(imported.map((o) => o.id))
            : note("この作品に取り込んだライブラリの素材はまだありません。"),
        );
    };
    const render = () => {
      const nav = $("assign-tabs");
      nav.textContent = "";
      for (const [key, text] of [
        ["all", `すべて（${all.length + builtins.length}）`],
        ["used", `この作品に取り込んだ素材（${imported.length}）`],
      ]) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(state.tab === key));
        btn.dataset.assignTab = key;
        btn.textContent = text;
        btn.addEventListener("click", () => {
          state.tab = key;
          render();
        });
        nav.append(btn);
      }
      $("assign-search").hidden = state.tab !== "all" || !all.length;
      renderBody();
    };
    $("assign-search").value = "";
    $("assign-search").oninput = (e) => {
      state.search = e.target.value;
      renderBody();
    };
    $("assign-remove").hidden = !from;
    $("assign-remove").onclick = () => finish("");
    $("assign-cancel").onclick = () => finish(null);
    render();
    dialog.showModal();
  });
}

function renderSites() {
  const ul = $("lib-sites");
  ul.textContent = "";
  for (const s of lib.sites[libUi.genre] ?? []) {
    if (!/^https:\/\//.test(s.url)) continue;
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = s.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = s.name;
    li.append(a);
    ul.append(li);
  }
}

// ---------------- スプライトシート ----------------

const sheetState = { img: null, grid: null, index: 0, done: null };

/**
 * スプライトシートを分ける画面を出し、使うコマを選んでもらう（素材を追加するときだけ）。
 * @param {{ dataUrl: string, ext: string, size: number }} data 元の画像
 * @returns {Promise<{ dataUrl: string, ext: string, size: number } | null>} 使う画像。null は「追加しない」
 */
async function chooseCell(fileName, data) {
  let img;
  try {
    img = await loadImage(data.dataUrl);
  } catch {
    alert(`${fileName}: 画像を読み込めませんでした`);
    return null;
  }
  sheetState.img = img;
  sheetState.grid = detectGrid(alphaReader(img), img.naturalWidth, img.naturalHeight);
  sheetState.index = 0;
  $("sheet-name").textContent = fileName;
  writeSheetFields();
  drawSheet();
  const dialog = $("sheet-dialog");
  dialog.showModal();
  const answer = await new Promise((resolve) => {
    const onClose = () => resolve("none");
    dialog.addEventListener("close", onClose, { once: true });
    sheetState.done = (value) => {
      dialog.removeEventListener("close", onClose);
      dialog.close();
      resolve(value);
    };
  });
  if (answer === "none") return null;
  return answer === "whole" ? data : cutCell();
}

function writeSheetFields() {
  const g = sheetState.grid;
  $("sheet-w").value = g.w;
  $("sheet-h").value = g.h;
  $("sheet-margin").value = g.margin;
  $("sheet-spacing").value = g.spacing;
}

function readSheetFields() {
  const num = (id, min) => Math.max(min, Math.floor(Number($(id).value) || 0));
  sheetState.grid = {
    w: num("sheet-w", 1),
    h: num("sheet-h", 1),
    margin: num("sheet-margin", 0),
    spacing: num("sheet-spacing", 0),
  };
}

function sheetGrid() {
  const { img, grid } = sheetState;
  return gridSize(img.naturalWidth, img.naturalHeight, grid);
}

function drawSheet() {
  const { img, grid } = sheetState;
  const canvas = $("sheet-canvas");
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  // 小さいシートは拡大して見やすくする（ドットがぼやけないように）
  const scale = Math.max(1, Math.min(8, Math.floor(640 / Math.max(W, H))));
  canvas.width = W * scale;
  canvas.height = H * scale;
  canvas.dataset.scale = String(scale);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { cols, rows } = sheetGrid();
  if (sheetState.index >= cols * rows) sheetState.index = 0;
  ctx.lineWidth = 1;
  for (let i = 0; i < cols * rows; i++) {
    const r = cellRect(i, cols, grid);
    ctx.strokeStyle = i === sheetState.index ? "#e11d48" : "rgba(37,99,235,0.8)";
    ctx.lineWidth = i === sheetState.index ? 3 : 1;
    ctx.strokeRect(r.x * scale + 0.5, r.y * scale + 0.5, r.w * scale - 1, r.h * scale - 1);
  }
  $("sheet-info").textContent =
    cols * rows
      ? `${cols} × ${rows} コマ。選んでいるのは ${sheetState.index + 1} 番目（左上から右へ数えて）`
      : "コマが1つもありません。幅と高さを見直してください。";
  $("sheet-ok").disabled = !(cols * rows);
}

function pickSheetCell(e) {
  const canvas = $("sheet-canvas");
  const rect = canvas.getBoundingClientRect();
  const scale = Number(canvas.dataset.scale) || 1;
  const x = ((e.clientX - rect.left) * (canvas.width / rect.width)) / scale;
  const y = ((e.clientY - rect.top) * (canvas.height / rect.height)) / scale;
  const { cols, rows } = sheetGrid();
  for (let i = 0; i < cols * rows; i++) {
    const r = cellRect(i, cols, sheetState.grid);
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
      sheetState.index = i;
      drawSheet();
      return;
    }
  }
}

/** 選んだコマだけの画像を作る */
async function cutCell() {
  const { img, grid, index } = sheetState;
  const r = cellRect(index, sheetGrid().cols, grid);
  const canvas = document.createElement("canvas");
  canvas.width = r.w;
  canvas.height = r.h;
  canvas.getContext("2d").drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { dataUrl: await bytesToDataUrl(bytes, "image/png"), ext: "png", size: bytes.length };
}

/** ジャンルごとの、コードでの使い方（AI に送る文章の見出し） */
const GENRE_USAGE = {
  icon: 'g.add.image({ x, y, name: "素材ID" }) で使う',
  bg: 'g.add.image({ x: 640, y: 360, name: "素材ID", w: 1280, h: 720, layer: 0 }) で使う',
  se: 'g.sound.play("素材ID") で使う',
  bgm: 'g.music.play("素材ID") で使う',
};

/** ジャンル → 小ジャンル → 素材の順に、AI に送る行を作る */
function assetListLines(assets, { grouped = false } = {}) {
  const lines = [];
  for (const genre of Object.keys(GENRES)) {
    const list = assets.filter((a) => a.genre === genre);
    if (!list.length) continue;
    lines.push("", `### ${GENRES[genre].label}（${GENRE_USAGE[genre]}）`);
    if (!grouped) {
      lines.push(...compactAssetLines(list));
      continue;
    }
    for (const g of groupsOf(genre, list)) {
      const inGroup = list.filter((a) => (a.group || OTHER_GROUP) === g);
      lines.push("", `#### ${g}`, ...compactAssetLines(inGroup));
    }
  }
  return lines;
}

/** この作品に取り込んだ素材の一覧（AI に送る文章に入れる）。なければ "" */
function assetNamesText() {
  // ライブラリにないオリジナル素材も、部員が付けた名前で伝える
  const own = ownIdsOf(draft)
    .map(ownById)
    .filter(Boolean)
    .map((a) => ({ id: a.id, name: `自分の素材「${a.label}」`, genre: a.genre }));
  const usable = [...usableLibrary(), ...own];
  if (!usable.length) return "";
  return [
    "## このゲームに取り込んだ素材",
    "",
    "コードでは素材ID を使ってください。私が素材名で頼んだときは、この一覧をもとに素材ID に置きかえてください。",
    "- 素材ID: 素材名",
    ...assetListLines(usable),
  ].join("\n");
}

/** ライブラリの全素材の一覧（「素材に関する依頼」で送る）。読み込めていなければ "" */
function catalogText() {
  if (!lib.assets.length) return "";
  return [
    "## 素材一覧（素材ライブラリ）",
    "",
    "コードでは素材ID を使ってください。素材名は元の英語のファイル名を訳したものです。",
    "「se-ui-switch-1〜38」のように番号の範囲を書いた行は、番号だけ違う似た音です（se-ui-switch-1 から se-ui-switch-38 まで使えます）。",
    "- 素材ID: 素材名",
    ...assetListLines(sortCatalog(lib.assets), { grouped: true }),
  ].join("\n");
}

/** catalog.json の並び（パックの中のファイル名の順）のまま、ジャンルの順に並べる */
function sortCatalog(assets) {
  const order = Object.keys(GENRES);
  return [...assets].sort((a, b) => order.indexOf(a.genre) - order.indexOf(b.genre));
}

// ---------------- 説明書 ----------------

// ---------------- 学籍番号とメンバーID ----------------

/**
 * 学籍番号（またはメンバーID）を入れる。メンバーIDを計算してブラウザに保存し、
 * 提出欄・右上の表示・説明書の author に反映する。
 * @returns {Promise<boolean>} 使えるメンバーIDになったら true
 */
async function setIdentity(value) {
  const r = await toMemberId(value);
  if (!r.memberId) return false;
  const old = draft.memberId;
  draft.studentId = r.studentId;
  draft.memberId = r.memberId;
  await setSetting("studentId", draft.studentId).catch(() => {});
  await setSetting("memberId", draft.memberId).catch(() => {});
  renderIdentity();
  // 学籍番号を入れる前に作った作品には、ここで作者が入る
  if (!MEMBER_ID_RE.test(readMeta(draft.code).author)) fillAuthor();
  // メンバーIDが変わったら、前のIDで提出した作品を移すか聞く（入力の画面を閉じてから）
  if (MEMBER_ID_RE.test(old) && old !== draft.memberId) setTimeout(() => offerMove(old), 0);
  return true;
}

/** 入れ間違いに気づけるように、制作ページの中では学籍番号もいっしょに見せる */
function identityLabel() {
  return draft.studentId ? `${draft.memberId}（${draft.studentId}）` : draft.memberId;
}

function renderIdentity() {
  const ok = MEMBER_ID_RE.test(draft.memberId);
  const badge = $("student-badge");
  badge.textContent = ok ? `メンバーID: ${identityLabel()}` : "⚠ 学籍番号が未入力";
  badge.classList.toggle("missing", !ok);
  $("member-id").textContent = ok ? identityLabel() : "";
  // 学籍番号がないあいだは、提出の欄を学籍番号の入力に変える（バックアップはできる）
  $("submit-ready").hidden = !ok;
  $("submit-need-id").hidden = ok;
  renderChecks();
  updatePromptPreview();
}

/** 学籍番号を聞く画面を出す */
function askStudentId() {
  const dialog = $("student-dialog");
  const input = $("student-dialog-input");
  input.value = draft.studentId || draft.memberId; // メンバーIDを直接入れた人はそれを出す
  $("student-dialog-error").hidden = true;
  previewMemberId();
  dialog.showModal();
  input.focus();
}

/** 入力中の学籍番号から、メンバーIDがどうなるかを見せる */
async function previewMemberId(inputId = "student-dialog-input", outId = "student-dialog-preview") {
  const input = $(inputId);
  const v = input.value;
  const r = await toMemberId(v);
  if (input.value !== v) return; // 入力が進んでいたら古い結果は出さない
  const out = $(outId);
  if (!v.trim()) out.textContent = "";
  else if (!r.memberId) out.textContent = "";
  else if (r.kind === "fallback")
    out.textContent = `メンバーID: ${r.memberId}（いつもと違う形の学籍番号なので、別の作り方で決めました）`;
  else out.textContent = `メンバーID: ${r.memberId}`;
}

function initStudentDialog() {
  const dialog = $("student-dialog");
  const input = $("student-dialog-input");
  const error = $("student-dialog-error");
  $("student-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v || !(await setIdentity(v))) {
      error.textContent = v
        ? "使えない文字が入っています。学籍番号を半角の英字と数字で入れてください（例: A26123）"
        : "学籍番号を入れてください。今入れないときは「あとで入力する」を押します。";
      error.hidden = false;
      input.focus();
      return;
    }
    dialog.close();
    toast(`メンバーIDは ${draft.memberId} です`);
  });
  input.addEventListener("input", () => {
    error.hidden = true;
    previewMemberId();
  });
  $("student-dialog-later").addEventListener("click", () => dialog.close());

  // 「📦 保存・提出」の中の入力欄（学籍番号がまだないとき）
  const subInput = $("submit-id-input");
  const subError = $("submit-id-error");
  $("submit-need-id").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = subInput.value.trim();
    if (!v || !(await setIdentity(v))) {
      subError.textContent = v
        ? "使えない文字が入っています。学籍番号を半角の英字と数字で入れてください（例: A26123）"
        : "学籍番号を入れてください。";
      subError.hidden = false;
      subInput.focus();
      return;
    }
    subError.hidden = true;
    toast(`メンバーIDは ${draft.memberId} です`);
  });
  subInput.addEventListener("input", () => {
    subError.hidden = true;
    previewMemberId("submit-id-input", "submit-id-preview");
  });
}

/** 説明書の「game.js の形」に、この作品の作品ID を入れる */
function personalGuide() {
  let text = guideText;
  const id = draft.code.trim() ? draft.gameId : pendingGameId();
  if (GAME_ID_RE.test(id)) {
    text = text.replace(
      /gameId:\s*"k7q2xm4p",\s*\/\/ 作品ID。.*$/m,
      `gameId: "${id}", // この作品の作品ID（このまま写す。自分で考えない）`,
    );
  }
  return text;
}

let guideText = "";
async function loadGuide() {
  try {
    const res = await fetch("guide.md");
    guideText = await res.text();
  } catch {
    toast("説明書を読み込めませんでした。ページを再読み込みしてください。", 8000, { warn: true });
  }
  updatePromptPreview();
}

// ---------------- 提出・バックアップ ----------------

/** 提出するフォルダ・ZIP の名前（ID-安全な名前） */
function folderNameOf(work = draft) {
  return workFolderName(work.gameId, readMeta(work.code).slug);
}

/** 作品の欄（タイトル・安全な名前）をコードに合わせる */
function syncGameIdField() {
  const meta = readMeta(draft.code);
  const id = draft.gameId;
  const noCode = !draft.code.trim();
  $("game-slug").disabled = noCode;
  if (document.activeElement !== $("game-slug")) $("game-slug").value = meta.slug;
  $("game-id").textContent = id || "まだありません";
  $("game-id-note").textContent = noCode ? "コードを貼ると入ります。" : "";
  renderThumb();
}

/** コードの作者を、本人のメンバーIDにする */
function fillAuthor() {
  if (!draft.code.trim() || !MEMBER_ID_RE.test(draft.memberId)) return;
  applyNames({ author: draft.memberId });
}

// ---------------- サムネイル（タイトル画面の名前・説明・色） ----------------

/** サムネイルのタブで変えられる項目と、その入力欄 */
const THUMB_INPUTS = {
  title: "game-title",
  howToPlay: "game-how",
  colorTop: "game-top",
  colorBottom: "game-bottom",
};
const THUMB_LABELS = {
  title: "名前",
  howToPlay: "説明",
  colorTop: "上の色",
  colorBottom: "下の色",
};

/** AI の答えを貼り付ける前の値（「貼り付ける前に戻す」で使う） */
let thumbUndo = null;

/** 今のサムネイル。色がなければ、タイトル画面に出る決まった2色 */
function thumbValues() {
  const { title, howToPlay, colorTop, colorBottom } = readMeta(draft.code);
  const [top, bottom] = titleColors(colorTop, colorBottom);
  return { title, howToPlay, colorTop: top, colorBottom: bottom };
}

/** サムネイルのタブをコードに合わせる */
function renderThumb() {
  const noCode = !draft.code.trim();
  for (const id of ["thumb-preview", "thumb-form", "thumb-ai"]) $(id).hidden = noCode;
  $("thumb-empty").hidden = !noCode;
  const values = thumbValues();
  for (const [key, id] of Object.entries(THUMB_INPUTS)) {
    if (document.activeElement !== $(id)) $(id).value = values[key];
  }
  if (document.activeElement !== $("thumb-wish"))
    $("thumb-wish").value = promptValues("thumb").wish ?? "";
  $("thumb-undo-row").hidden = !thumbUndo;
  const { author, timeLimit } = readMeta(draft.code);
  $("thumb-show-author").textContent = `作: ${author}`;
  // エンジンの clampTimeLimit と同じ
  const limit = Math.max(5, Math.min(90, Math.round(timeLimit ?? 30)));
  $("thumb-show-time").textContent = `制限時間 ${limit}秒`;
  renderThumbPreview();
}

/** 入力中の値で、タイトル画面の見本を出す */
function renderThumbPreview() {
  $("thumb-show-title").textContent = $("game-title").value;
  $("thumb-show-how").textContent = $("game-how").value;
  $("thumb-preview").style.setProperty("--top", $("game-top").value);
  $("thumb-preview").style.setProperty("--bottom", $("game-bottom").value);
}

/** サムネイルの項目を変えて、コードに書き戻す */
function applyThumb(fields) {
  applyNames(fields);
  runState.titleChanged = true;
  syncGameIdField();
}

/** 欄の値をコードに書き戻す。色は2つそろわないと使われないので、いつも2つとも書く */
function commitThumbInput(key) {
  const value = $(THUMB_INPUTS[key]).value.trim();
  thumbUndo = null; // 手で直した分まで戻さないように
  if (key === "title" && !value) $("game-title").value = readMeta(draft.code).title;
  else if (key.startsWith("color"))
    applyThumb({ colorTop: $("game-top").value, colorBottom: $("game-bottom").value });
  else applyThumb({ [key]: value });
  renderThumbPreview();
}

/** サムネイルの修正依頼への答えを反映する。変えるのは、このタブに出ている項目だけ */
async function pasteThumb(text) {
  const copied = copiedByStudio.some((c) => c.text === text.trim());
  if (copied || PROMPT_MARKS.some((m) => text.includes(m)) || text.includes(THUMB_MARK)) {
    await warnPasteMistake(
      "今コピーされているのは、制作ページで作った「AI に送る文章」です。\n先に ChatGPT に送り、返ってきた答えをコピーしてから貼り付けてください。",
    );
    return;
  }
  if (/GG\s*\.\s*defineGame/.test(text)) {
    await warnPasteMistake(
      "これはゲームのコードです。ここでは名前・説明・色だけを変えられます。\nゲームのコードは、上の「📋 貼り付けて実行」で貼ってください。",
    );
    return;
  }
  const answer = parseSetup(text) ?? {};
  const before = thumbValues();
  const fields = {};
  for (const key of Object.keys(THUMB_INPUTS)) {
    if (answer[key] && answer[key] !== before[key]) fields[key] = answer[key];
  }
  const changed = Object.keys(fields);
  if (!changed.length) {
    await warnPasteMistake(
      Object.keys(answer).length
        ? "今のサムネイルと同じ内容だったので、何も変えていません。"
        : "名前・説明・色が見つかりませんでした。\n「修正依頼をコピー」した文章への AI の答えを、コードブロックごとコピーして貼り付けてください。",
    );
    return;
  }
  // 色は2つそろわないと使われないので、片方だけのときも2つとも書く
  if (fields.colorTop || fields.colorBottom) {
    fields.colorTop ??= before.colorTop;
    fields.colorBottom ??= before.colorBottom;
  }
  thumbUndo = before;
  applyThumb(fields);
  toast(`サムネイルの${changed.map((k) => THUMB_LABELS[k]).join("・")}を変えました`);
}

function initThumb() {
  for (const [key, id] of Object.entries(THUMB_INPUTS)) {
    $(id).addEventListener("input", renderThumbPreview);
    $(id).addEventListener("change", () => commitThumbInput(key));
  }
  $("thumb-wish").addEventListener("input", (e) => {
    promptValues("thumb").wish = e.target.value;
    savePromptValues("thumb");
  });
  $("thumb-copy").addEventListener("click", () =>
    copyText(buildThumbPrompt(readMeta(draft.code), promptValues("thumb").wish), "prompt"),
  );
  $("thumb-paste").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    e.preventDefault();
    if (text.trim()) pasteThumb(text);
  });
  $("thumb-undo").addEventListener("click", () => {
    const back = thumbUndo;
    thumbUndo = null;
    applyThumb(back);
    toast("貼り付ける前に戻しました");
  });
}

/** 作品の欄で直した名前・説明・色などをコードに書き戻す（版は増やさない） */
function applyNames(fields) {
  if (!draft.code.trim()) return;
  applyCode(setMetaFields(draft.code, fields));
}

/** 画面で変えた項目をコードに書き戻す（版は増やさない） */
function applyCode(code) {
  if (code === draft.code) return;
  draft.code = code;
  codeEl.value = code;
  updateGutter();
  scheduleSave();
  rememberVersion();
  renderChecks();
}

/**
 * ZIP に入れるファイル。
 * 提出用（forSubmit）にはオリジナル素材を入れない（作品で使えるのはライブラリの素材だけ）。
 * 1作品の書き出しには、その作品に取り込んだものだけを入れて、読み込んだときに戻せるようにする
 */
function packageFiles(work, { forSubmit = false } = {}) {
  const meta = readMeta(work.code);
  const files = [{ name: "game.js", data: work.code }];
  const own = ownIdsOf(work).map(ownById).filter(Boolean);
  if (!forSubmit) {
    for (const a of own) {
      files.push({ name: `assets/${a.id}.${a.ext}`, data: dataUrlToBytes(a.dataUrl) });
    }
  }
  const info = {
    format: 1,
    title: meta.title,
    author: draft.memberId,
    id: work.gameId,
    // 取り込んだライブラリ素材の ID
    library: work.library ?? [],
  };
  if (!forSubmit) {
    // オリジナル素材の名前・ジャンル・フォルダ（ファイルそのものは assets/ に入る）
    info.assetLabels = Object.fromEntries(own.map((a) => [a.id, a.label]));
    info.assetMeta = Object.fromEntries(
      own.map((a) => [a.id, { genre: a.genre, folder: a.folder }]),
    );
    // 作品の鍵（別のPCでも出し直せるように）。提出用ZIPには入れない
    if (work.submitKey) {
      info.submitKey = work.submitKey;
      info.submittedAs = work.submittedAs;
    }
  }
  files.push({ name: "gg.json", data: JSON.stringify(info, null, 2) });
  return files;
}

function renderChecks() {
  $("export-work").disabled = !draft.code.trim();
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

  if (!MEMBER_ID_RE.test(draft.memberId)) add("ng", "学籍番号を入れてください（右上のボタンから）");
  else if (meta.author && meta.author !== draft.memberId) {
    add(
      "warn",
      `コードの作者（${meta.author}）がメンバーID（${draft.memberId}）と違います（提出するときに、このメンバーIDに直します）`,
    );
  } else add("ok", `メンバーID: ${draft.memberId}`);

  // 説明が古くなっていないか目で確かめられるよう、使う操作と並べて出す
  if (draft.code.trim()) {
    if (!meta.howToPlay.trim()) add("warn", "説明が空です（右側の「サムネイル」のタブで書けます）");
    else
      add(
        "ok",
        `説明「${meta.howToPlay.replace(/\n/g, " ")}」（使う操作: ${controlsText(meta.controls)}）`,
      );
  }

  syncGameIdField();
  const gameId = draft.gameId;
  if (!GAME_ID_RE.test(gameId))
    add("ng", "作品ID がありません（コードを貼り付けて実行してください）");
  else add("ok", `提出するフォルダの名前: ${folderNameOf()}`);

  // オリジナル素材は提出に入らない。代わりの素材がないものだけを1つずつ知らせる
  const { standIns } = readAssets(draft.code);
  const usedOwn = usedOwnIds();
  const covered = usedOwn.filter((id) => standIns[id] && canStandIn(id, standIns[id]));
  if (covered.length)
    add("ok", `オリジナル素材 ${covered.length} 個は、提出した作品では代わりの素材になります`);
  for (const id of usedOwn) {
    if (covered.includes(id)) continue;
    const why = standIns[id] ? `代わりの素材 ${standIns[id]} が使えない` : "代わりの素材がない";
    const after = GENRES[genreOfId(id)].kind === "sound" ? "鳴りません" : "透明になります";
    add("warn", `オリジナル素材${assetName(id)}は、${why}ので、提出した作品では${after}`);
  }
  if (draft.code.length > LIMITS.code)
    add("ng", `コードが大きすぎます（${formatSize(draft.code.length)}）`);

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

const NO_HOW_TEXT =
  "⚠ 説明が空です。はじめて遊ぶ人に、遊び方が伝わりません（右側の「サムネイル」のタブで書けます）。このまま提出しますか？";

function downloadSubmission() {
  const items = renderChecks();
  const blocking = items.filter((i) => i.state === "ng");
  if (blocking.length) {
    alert("提出の前に直すところがあります:\n" + blocking.map((i) => "・" + i.text).join("\n"));
    return;
  }
  if (!readMeta(draft.code).howToPlay.trim() && !confirm(NO_HOW_TEXT)) return;
  fillAuthor();
  download(
    `${draft.memberId}-${folderNameOf()}.zip`,
    makeZip(packageFiles(draft, { forSubmit: true })),
    "application/zip",
  );
}

function openForm() {
  if (!MEMBER_ID_RE.test(draft.memberId)) {
    alert("提出するには、先に学籍番号を入れてください");
    return;
  }
  if (!site.repo) {
    alert("提出フォームの場所が設定されていません（管理者向け: config.js の repo）");
    return;
  }
  const meta = readMeta(draft.code);
  const params = new URLSearchParams({
    template: "submit-game.yml",
    title: `[提出] ${meta.title || draft.gameId || "作品"}`,
    "member-id": draft.memberId,
    "game-id": draft.gameId,
  });
  window.open(`https://github.com/${site.repo}/issues/new?${params}`, "_blank", "noopener");
}

/** 1つの作品だけを ZIP にする（今のコードと、取り込んだオリジナル素材。前のバージョンは入らない） */
function exportWork(work) {
  download(
    `work-${work.gameId ? folderNameOf(work) : "game"}-${today()}.zip`,
    makeZip(packageFiles(work)),
    "application/zip",
  );
}

/** ファイル名に付ける日付（このPCの時刻） */
function today() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// ---------------- 全作品のバックアップ ----------------

/** 全作品・これまでのバージョン・オリジナル素材を、1つの ZIP で保存する */
async function backupAll() {
  const buttons = [$("backup-all"), $("remind-backup")];
  for (const b of buttons) b.disabled = true;
  try {
    if (savePending) await saveNow();
    const at = Date.now();
    const everything = await readEverything();
    const zip = await makeSmallZip(backupFiles(everything, at));
    download(`gaming-gathering-backup-${today()}.zip`, zip, "application/zip");
    await setSetting("lastBackup", { at, size: zip.length });
    toast(
      `${everything.projects.length} 作品をまとめて保存しました（${formatSize(zip.length)}）。ダウンロードのフォルダを確かめてください`,
      5000,
    );
  } catch (err) {
    console.error(err);
    alert(`バックアップを作れませんでした: ${err.message}`);
  } finally {
    for (const b of buttons) b.disabled = false;
    refreshBackupInfo();
  }
}

/** バックアップの大きさの見込みと前に保存した日、すすめるお知らせを出し直す */
async function refreshBackupInfo() {
  try {
    const { projects: works, history, own } = await readEverything();
    const last = (await getSetting("lastBackup")) ?? null;
    const laterAt = (await getSetting("backupLater")) ?? 0;
    // コードはよく縮む（実測でおよそ10分の1以下）。画像と音はほとんど縮まない
    const text = [...works, ...history].reduce((n, o) => n + (o.code ?? "").length, 0);
    const size = own.reduce((n, a) => n + a.size, 0) + text / 10;
    $("backup-all").disabled = !works.length;
    $("backup-info").textContent = works.length
      ? [
          `${works.length} 作品・バージョン ${history.length} 個・オリジナル素材 ${own.length} 個（約 ${formatSize(size)}）`,
          last
            ? `前に保存した日: ${new Date(last.at).toLocaleDateString("ja-JP")}`
            : "まだ保存していません",
        ].join("。")
      : "まだ作品がありません。";
    const due = backupDue(history, { lastAt: last?.at, laterAt });
    $("backup-remind").hidden = !due;
    $("backup-remind-text").textContent =
      `まだバックアップしていない更新が ${due} 回分あります。ブラウザのデータが消えると、作品も消えます。`;
  } catch (err) {
    console.error(err);
  }
}

/** 空き容量が足りないときなどに、ブラウザが作品を自動で消さないように頼む（断られても今までどおり動く） */
async function askPersist() {
  try {
    if (!projects.length || !navigator.storage?.persist) return;
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // 頼めないブラウザでは何もしない
  }
}

/** 全作品のバックアップを読み込む。今ある作品は消さずに合流させる */
async function restoreAll(files) {
  const incoming = readBackup(files);
  if (savePending) await saveNow();
  const plan = planRestore(await readEverything(), incoming);
  await writeRestored(plan);
  await refreshOwnAssets();
  projects = await listProjects();
  // 開いている作品が新しくなったら、開き直す
  const reopen = plan.projects.find((p) => p.key === draft.key);
  if (reopen) await openProject(reopen);
  else if (!draft.key && projects[0]) await openProject(projects[0]);
  else renderProjects();
  refreshHistory();
  renderLibrary();
  refreshBackupInfo();
  showTab("projects");
  const { added, updated, kept, both, own } = plan.counts;
  const lines = [
    added && `足した作品: ${added}`,
    updated && `バックアップのほうが新しかったので、置き換えた作品: ${updated}`,
    kept && `今のほうが新しいか同じなので、そのままの作品: ${kept}`,
    both && `両方で別々に変わっていたので、両方残した作品: ${both}`,
    own && `足したオリジナル素材: ${own}`,
  ].filter(Boolean);
  alert(`バックアップを読み込みました。\n${lines.map((l) => `・${l}`).join("\n")}`);
}

// ---------------- ワンクリック提出・作品の移動 ----------------

let submitBusy = false;
/** 結果を待っている受付番号（同じものを二重に待たない） */
const waiting = new Set();

/** 作品の値を変えて保存する（今開いている作品でも、ほかの作品でも） */
async function updateProject(key, fields) {
  if (key === draft.key) {
    Object.assign(draft, fields);
    await saveNow();
    renderSubmitResult();
    return;
  }
  const p = projects.find((o) => o.key === key);
  if (!p) return;
  await saveProject({ ...p, ...fields });
  projects = await listProjects();
  renderProjects();
}

/** 合言葉がいるときは聞いて、もう一度送る */
async function withPassphrase(send, body) {
  let passphrase = (await getSetting("submitPassphrase").catch(() => "")) || "";
  for (let i = 0; i < 3; i++) {
    const r = await send({ ...body, passphrase });
    if (r.ok || r.code !== "passphrase") return r;
    const input = prompt(`${r.message}\n部員から聞いた合言葉を入れてください。`, "");
    if (input === null) return r;
    passphrase = input.trim();
    await setSetting("submitPassphrase", passphrase).catch(() => {});
  }
  return { ok: false, code: "passphrase", message: "合言葉が違います。部員に確かめてください。" };
}

// 提出の段階の名前（submit.js の submitStage）
const STAGES = [
  ["submitting", "提出中"],
  ["checking", "自動チェック中"],
  ["waiting", "提出完了（承認待ち）"],
  ["approved", "承認済み"],
];

/** 「🚀 提出する」の下に、最後の提出・移動の結果を出す */
function renderSubmitResult() {
  const box = $("oneclick-result");
  const s = draft.lastSubmit;
  box.textContent = "";
  box.className = "submit-result";
  box.hidden = !s || !oneClickEnabled();
  if (box.hidden) return;
  const when = new Date(s.at).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const lead = document.createElement("p");
  if (s.kind === "move") {
    // 作品の移動は今までどおり（起動テストはない）
    if (isPending(s.state)) {
      lead.textContent = s.timeout
        ? `⏳ 作品の移動の結果がまだ届いていません（${when}）。少しあとで、このタブを開き直してください。`
        : "⏳ 作品の移動を受け付けました。自動でチェックしています（1〜3分）…";
    } else if (s.state === "ok" || s.state === "same") {
      box.classList.add("ok");
      lead.textContent = `✅ 作品を ${s.to} に移しました（${when}）。先輩が確かめてから、ギャラリーの作者の表示が変わります。`;
    } else {
      box.classList.add("ng");
      lead.textContent = `❌ 作品の移動ができませんでした（${when}）。`;
    }
    box.append(lead);
  } else {
    const stage = submitStage(s);
    // 段階の表示: 提出中 → 自動チェック中 → 提出完了（承認待ち）→ 承認済み（失敗したら 提出失敗）
    const steps = document.createElement("ol");
    steps.className = "submit-steps";
    const at = STAGES.findIndex(([id]) => id === stage);
    STAGES.forEach(([id, label], i) => {
      const li = document.createElement("li");
      li.textContent = label;
      if (stage !== "failed") {
        if (i < at) li.className = "done";
        if (i === at) li.className = "now";
      }
      steps.append(li);
    });
    if (stage === "failed") {
      const li = document.createElement("li");
      li.className = "failed";
      li.textContent = "提出失敗";
      steps.append(li);
    }
    box.append(steps);
    if (stage === "submitting" && !s.ticket) {
      lead.textContent = "⏳ 送っています…";
    } else if (stage === "submitting") {
      lead.textContent = s.timeout
        ? `⏳ 提出の結果がまだ届いていません（${when}）。少しあとで、このタブを開き直してください。`
        : "⏳ 提出を受け付けました。形と文法をチェックしています（1分くらい）…";
    } else if (stage === "checking") {
      lead.textContent = s.timeout
        ? `⏳ 自動チェックの結果がまだ届いていません（${when}）。少しあとで、このタブを開き直してください。`
        : "⏳ 自動チェック中です。ゲームを実際に動かして、固まらないか確かめています（1〜2分）…";
    } else if (stage === "waiting") {
      box.classList.add("ok");
      lead.textContent =
        s.state === "same"
          ? `ℹ️ 前に提出したものと同じ内容なので、変わりはありません（${when}）。先輩の承認を待っています。`
          : `✅ 提出できました（${when}）。先輩が遊んで確かめて承認すると、ギャラリーに載ります。`;
      checkMerged(draft.key, s);
    } else if (stage === "approved") {
      box.classList.add("ok");
      lead.textContent = `🎉 承認されました。ギャラリーに載ります（提出 ${when}）。`;
    } else {
      box.classList.add("ng");
      lead.textContent = `❌ 提出できませんでした（${when}）。直してから、もう一度押してください。`;
    }
    box.append(lead);
  }
  if (s.message) {
    const pre = document.createElement("pre");
    pre.textContent = s.message;
    box.append(pre);
  }
  if (s.prUrl && /^https:\/\/github\.com\//.test(s.prUrl)) {
    const a = document.createElement("a");
    a.href = s.prUrl;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "GitHub で様子を見る";
    box.append(a);
  }
}

/** 承認（PR のマージ）を確かめた時刻。受付番号ごと、このタブの中だけ */
const mergedCheckedAt = new Map();

/** 承認（PR のマージ）を確かめる。同じ提出は10分に1回まで。マージされていたら残す */
async function checkMerged(key, s) {
  if (!s.prUrl || Date.now() - (mergedCheckedAt.get(s.ticket) ?? 0) < 10 * 60 * 1000) return;
  mergedCheckedAt.set(s.ticket, Date.now());
  if ((await isMerged(s.prUrl)) !== true) return;
  const p = key === draft.key ? draft : projects.find((o) => o.key === key);
  if (p?.lastSubmit?.ticket !== s.ticket) return;
  await updateProject(key, { lastSubmit: { ...p.lastSubmit, merged: true } });
}

/** 結果を待って、作品に残す。移動が済んだら、提出したIDも新しいIDにする */
async function waitAndRecord(projectKey, last) {
  if (!last.ticket || waiting.has(last.ticket)) return null;
  waiting.add(last.ticket);
  try {
    const merge = (r) => ({
      ...last,
      state: r.state,
      // 起動テストの結果（"" はまだ。前の中継は返さない）
      launch: typeof r.launch === "string" ? r.launch : undefined,
      message: r.message || "",
      prUrl: r.prUrl || "",
      timeout: Boolean(r.timeout),
    });
    const r = await waitResult(last.ticket, {
      // PR ができたら「自動チェック中」にする
      onUpdate: (mid) => updateProject(projectKey, { lastSubmit: merge(mid) }).catch(() => {}),
    });
    const next = r.ok ? merge(r) : { ...last, state: "error", message: r.message || "" };
    const fields = { lastSubmit: next };
    if (last.kind === "move" && (next.state === "ok" || next.state === "same")) {
      fields.submittedAs = { memberId: last.to, gameId: last.gameId };
    }
    await updateProject(projectKey, fields);
    return next;
  } finally {
    waiting.delete(last.ticket);
  }
}

/** 開いた作品が結果待ちのままなら、続きを待つ（ページを閉じて開き直したとき） */
function resumeWaiting(p) {
  const s = p.lastSubmit;
  const stage = submitStage(s); // 移動も、結果待ちなら submitting になる
  if (!oneClickEnabled() || !p.key || (stage !== "submitting" && stage !== "checking")) return;
  if (!s.ticket) {
    // 送っている途中でページを閉じた: 届いたか分からないので、送り直せるようにする
    updateProject(p.key, {
      lastSubmit: {
        ...s,
        state: "error",
        message:
          "送っている途中でページが閉じられました。もう一度「🚀 提出する」を押してください。",
      },
    }).catch(() => {});
    return;
  }
  if (Date.now() - (s.at ?? 0) > 24 * 3600 * 1000) return;
  waitAndRecord(p.key, s).catch(() => {});
}

/**
 * 前のメンバーIDで提出した作品を、今のメンバーIDに移す。
 * @param {object[]} list 作品（submitKey と submittedAs があるもの）
 * @returns {Promise<boolean>} 全部移せたら true
 */
async function moveProjects(list) {
  const started = [];
  for (const p of list) {
    const title = readMeta(p.code).title || p.submittedAs.gameId;
    const r = await withPassphrase(sendMove, {
      fromMemberId: p.submittedAs.memberId,
      memberId: draft.memberId,
      gameId: p.submittedAs.gameId,
      key: p.submitKey,
      title: readMeta(p.code).title,
    });
    if (!r.ok) {
      alert(`「${title}」を移せませんでした。\n${r.message}`);
      continue;
    }
    const last = {
      kind: "move",
      ticket: r.ticket,
      state: "受付",
      at: Date.now(),
      from: p.submittedAs.memberId,
      to: draft.memberId,
      gameId: p.submittedAs.gameId,
    };
    await updateProject(p.key, { lastSubmit: last });
    started.push({ key: p.key, title, last });
  }
  if (started.length === 0) return false;
  toast(`作品を ${draft.memberId} に移しています（1〜3分）…`, 6000);
  const results = await Promise.all(started.map((s) => waitAndRecord(s.key, s.last)));
  const failed = started.filter((s, i) => !["ok", "same"].includes(results[i]?.state));
  if (failed.length) {
    alert(
      `移せなかった作品があります: ${failed.map((s) => `「${s.title}」`).join("、")}\n「📦 保存・提出」に理由が出ています。`,
    );
  } else {
    toast(`作品を ${draft.memberId} に移しました`, 4000);
  }
  return failed.length === 0 && started.length === list.length;
}

/** 学籍番号を直してメンバーIDが変わったとき: 前のIDで提出した作品を移すか聞く */
async function offerMove(oldMemberId) {
  if (!oneClickEnabled()) return;
  if (savePending) await saveNow();
  projects = await listProjects();
  const list = projects.filter((p) => p.submitKey && p.submittedAs?.memberId === oldMemberId);
  if (list.length === 0) return;
  const names = list.map((p) => `「${readMeta(p.code).title || p.submittedAs.gameId}」`).join("、");
  const c = await ask(
    `前のメンバーID ${oldMemberId} で提出した作品が ${list.length} 本あります（${names}）。\n` +
      `新しいメンバーID ${draft.memberId} に移しますか？ 移すと、ギャラリーの作者の表示も新しいメンバーIDになります。`,
    [
      { label: "移す", value: "move", primary: true },
      { label: "移さない", value: "keep" },
    ],
  );
  if (c === "move") await moveProjects(list);
}

async function oneClickSubmit() {
  if (submitBusy) return;
  const items = renderChecks();
  const blocking = items.filter((i) => i.state === "ng");
  if (blocking.length) {
    alert("提出の前に直すところがあります:\n" + blocking.map((i) => "・" + i.text).join("\n"));
    return;
  }
  submitBusy = true;
  $("oneclick-submit").disabled = true;
  try {
    fillAuthor();
    const meta = readMeta(draft.code);
    const gameId = draft.gameId;
    const hash = await codeHash(draft.code);
    if (isSameAsLast(draft.lastSubmit, { memberId: draft.memberId, gameId, hash })) {
      alert(
        "前に提出したものと、コードがまったく同じです。\nもう一度提出する必要はありません。直したいところがあれば、コードを変えてから押してください。",
      );
      return;
    }
    const as = draft.submittedAs;
    // 前のメンバーIDで提出した作品なら、先に移すか聞く
    if (draft.submitKey && as && as.gameId === gameId && as.memberId !== draft.memberId) {
      const c = await ask(
        `この作品は、前のメンバーID ${as.memberId} で提出しています。今のメンバーID ${draft.memberId} に移してから提出しますか？`,
        [
          { label: "移してから提出する", value: "move", primary: true },
          { label: "移さずに、別の作品として提出する", value: "new" },
          { label: "やめる", value: "cancel" },
        ],
      );
      if (c === "cancel") return;
      if (c === "move") {
        if (savePending) await saveNow();
        const p = projects.find((o) => o.key === draft.key);
        if (!p || !(await moveProjects([p]))) return;
      }
    }

    const again =
      draft.submitKey &&
      draft.submittedAs?.memberId === draft.memberId &&
      draft.submittedAs?.gameId === gameId;
    const c = await ask(
      [
        `「${meta.title || gameId}」を提出します。`,
        `作者（メンバーID）: ${identityLabel()}`,
        `作品ID: ${gameId}`,
        again
          ? "前に提出したものを、今のコードで上書きします。"
          : "はじめての提出です。作者としてこのメンバーIDが公開されるので、学籍番号が合っているか確かめてください。",
        "作品は MIT ライセンスで公開されます（だれでも遊んだり、直したりできます）。",
        ...(meta.howToPlay.trim() ? [] : ["", NO_HOW_TEXT]),
      ].join("\n"),
      [
        { label: "🚀 提出する", value: "go", primary: true },
        { label: "やめる", value: "cancel" },
      ],
    );
    if (c !== "go") return;

    // 鍵は送る前に保存する（受け付けのあとにページが閉じても、出し直せるように）
    if (!draft.submitKey) draft.submitKey = newWorkKey();
    // 押した瞬間から「提出中」を見せる（受付番号はまだない）
    const sending = {
      kind: "submit",
      ticket: "",
      state: "受付",
      at: Date.now(),
      gameId,
      memberId: draft.memberId,
      codeHash: hash,
    };
    await updateProject(draft.key, { lastSubmit: sending });
    const r = await withPassphrase(sendSubmit, {
      memberId: draft.memberId,
      gameId,
      key: draft.submitKey,
      title: meta.title,
      code: draft.code,
    });
    if (!r.ok) {
      await updateProject(draft.key, {
        lastSubmit: { ...sending, state: "error", message: r.message },
      });
      return;
    }
    const last = { ...sending, ticket: r.ticket };
    await updateProject(draft.key, {
      submittedAs: { memberId: draft.memberId, gameId },
      lastSubmit: last,
    });
    waitAndRecord(draft.key, last).catch(() => {});
  } finally {
    submitBusy = false;
    $("oneclick-submit").disabled = false;
  }
}

async function importZip(file) {
  let files;
  let result;
  try {
    files = await readZip(await file.arrayBuffer(), { maxTotal: BACKUP_MAX_BYTES });
    if (files.some((f) => f.name === BACKUP_MARK)) {
      await restoreAll(files);
      return;
    }
    result = checkPackage(files);
  } catch (err) {
    console.error(err);
    alert(`ZIPを読み込めませんでした: ${err.message}`);
    return;
  }
  if (result.code === null) {
    alert("このZIPには game.js が入っていません");
    return;
  }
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
  let gameId = "";
  let library = [];
  let submitKey = "";
  let submittedAs = null;
  const metaFile = files.find((f) => f.name.endsWith("gg.json"));
  if (metaFile) {
    try {
      const meta = JSON.parse(new TextDecoder().decode(metaFile.data));
      if (typeof meta.id === "string") gameId = meta.id;
      const labels =
        meta.assetLabels && typeof meta.assetLabels === "object" ? meta.assetLabels : {};
      const metas = meta.assetMeta && typeof meta.assetMeta === "object" ? meta.assetMeta : {};
      for (const a of assets) {
        if (typeof labels[a.name] === "string" && labels[a.name] !== a.name)
          a.label = labels[a.name].slice(0, 30);
        const m = metas[a.name];
        if (m && GENRES[m.genre]?.kind === ASSET_TYPES[a.ext]?.kind) a.genre = m.genre;
        if (m && typeof m.folder === "string") a.folder = m.folder;
      }
      if (Array.isArray(meta.library))
        library = meta.library.filter((id) => typeof id === "string").slice(0, 200);
      const as = meta.submittedAs;
      if (
        WORK_KEY_RE.test(meta.submitKey ?? "") &&
        MEMBER_ID_RE.test(as?.memberId ?? "") &&
        GAME_ID_RE.test(as?.gameId ?? "")
      ) {
        submitKey = meta.submitKey;
        submittedAs = { memberId: as.memberId, gameId: as.gameId };
      }
    } catch {
      // gg.json が読めなくても続ける
    }
  }
  // ZIP は新しい作品として読み込む（今の作品は上書きしない）
  // 素材は全作品で共有のところに入れる（同じファイルがもうあれば、それを使う）
  await refreshOwnAssets();
  for (const a of absorbAssets(assets, ownAssets)) await saveOwnAsset(a);
  await refreshOwnAssets();
  await createProject({ code: result.code, library, gameId, submitKey, submittedAs });
  toast("ZIPを新しい作品として読み込みました");
  if (result.errors.length)
    alert("読み込みましたが、直すところがあります:\n" + result.errors.join("\n"));
  showTab("prompt");
}

// ---------------- 起動 ----------------

async function init() {
  libReady = loadLibrary();
  initStudentDialog();
  for (const btn of document.querySelectorAll("[data-tab]")) {
    btn.addEventListener("click", async () => {
      const leaving = btn.dataset.tab !== "library" && !$("tab-library").hidden;
      if (!leaving || (await leaveAssets())) showTab(btn.dataset.tab);
    });
  }
  for (const btn of document.querySelectorAll("[data-view]")) {
    btn.addEventListener("click", () => {
      showView(btn.dataset.view);
      // サムネイルを変えたあとにゲームへ戻ったら、新しいタイトル画面から動かし直す
      const latest = runState.playSeq === null;
      if (btn.dataset.view === "game" && runState.titleChanged && latest) runGame();
    });
  }
  showView("game");

  try {
    await giveOwnIds();
    await refreshOwnAssets();
  } catch (err) {
    console.error(err);
    toast("オリジナル素材を読み込めませんでした。ページを再読み込みしてください", 8000, {
      warn: true,
    });
  }
  projects = await listProjects().catch(() => []);
  draft.studentId = (await getSetting("studentId").catch(() => "")) || "";
  draft.memberId = (await getSetting("memberId").catch(() => "")) || "";
  // 前の版で学籍番号だけを保存していた人は、ここでメンバーIDを作る
  if (!draft.memberId && draft.studentId) await setIdentity(draft.studentId);
  const sendOn = (await getSetting("sendFeedback").catch(() => undefined)) !== false;
  $("send-feedback").checked = sendOn;
  $("send-feedback-row").hidden = !feedbackEnabledBySite();
  updateDevSection();
  $("send-feedback").addEventListener("change", async (e) => {
    await setSetting("sendFeedback", e.target.checked);
    if (e.target.checked) flush().catch(() => {});
  });
  flush().catch(() => {}); // 前に送れなかったものを送る
  renderIdentity();
  const last = await getSetting("lastProject").catch(() => undefined);
  const start = projects.find((p) => p.key === last) ?? projects[0];
  newPromptValues = (await getSetting("newPrompt").catch(() => null)) || {};
  lastCopied = (await getSetting("lastCopiedForm").catch(() => null)) ?? null;
  $("auto-clear").checked = (await getSetting("autoClearForm").catch(() => undefined)) !== false;
  $("auto-clear").addEventListener("change", (e) => {
    setSetting("autoClearForm", e.target.checked).catch(() => {});
  });
  if (start) await openProject(start);
  else await startNewDraft();
  showTab(projects.length > 1 ? "projects" : "prompt");
  loadGuide();
  if (!MEMBER_ID_RE.test(draft.memberId)) askStudentId();

  codeEl.addEventListener("scroll", () => {
    gutterEl.scrollTop = codeEl.scrollTop;
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      runGame();
    }
  });

  const pasteAndRun = async (text) => {
    runState.playSeq = null; // 貼り付けたら最新の版を遊ぶ
    $("play-version").value = "";
    renderPlayBanner();
    if (await handlePasted(text)) runGame();
  };
  $("paste-run").addEventListener("click", async () => {
    // 確定すると AI への文章がクリップボードに入るので、貼り付けはやめる（先に AI に送ってもらう）
    const before = readAssets(draft.code).ver;
    if (!(await leaveAssets()) || readAssets(draft.code).ver !== before) return;
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      text = "";
    }
    if (text.trim()) {
      pasteAndRun(text);
      return;
    }
    // クリップボードを読めないブラウザでは、貼り付け用の欄を出す（コードの画面は閲覧専用なので）
    $("paste-box").value = "";
    $("paste-dialog").showModal();
    $("paste-box").focus();
  });
  $("paste-box").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!text.trim()) return;
    e.preventDefault();
    $("paste-dialog").close();
    pasteAndRun(text);
  });
  $("paste-cancel").addEventListener("click", () => $("paste-dialog").close());
  // 「AIを開く」: 選んだら閉じる。外を押しても閉じる
  const aiMenu = $("open-ai");
  aiMenu.addEventListener("click", (e) => {
    if (e.target.closest("a")) aiMenu.open = false;
  });
  // ⓘ の説明は、パネルの端で切れないように画面に対して置く
  document.addEventListener(
    "toggle",
    (e) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.classList.contains("info") || !d.open) return;
      for (const other of document.querySelectorAll("details.info[open]")) {
        if (other !== d) other.open = false;
      }
      const body = d.querySelector(".info-body");
      const r = d.querySelector("summary").getBoundingClientRect();
      const w = Math.min(340, window.innerWidth - 16);
      body.style.width = `${w}px`;
      body.style.left = `${Math.max(8, Math.min(r.left - 8, window.innerWidth - w - 8))}px`;
      const below = r.bottom + 6;
      body.style.top = `${below}px`;
      // 下に入りきらなければ上に出す
      const h = body.getBoundingClientRect().height;
      if (below + h > window.innerHeight - 8) body.style.top = `${Math.max(8, r.top - 6 - h)}px`;
    },
    true,
  );
  // 画面が動いたら閉じる（置いた場所がずれるので）
  document.addEventListener(
    "scroll",
    () => {
      for (const d of document.querySelectorAll("details.info[open]")) d.open = false;
    },
    true,
  );
  // 「AIを開く」と ⓘ の説明は、外を押したら閉じる（ⓘ は1つずつ開く）
  document.addEventListener("click", (e) => {
    for (const d of document.querySelectorAll("details.ai-menu[open], details.info[open]")) {
      if (!d.contains(e.target)) d.open = false;
    }
  });

  $("run").addEventListener("click", runGame);
  $("play-version").addEventListener("change", (e) => {
    runState.playSeq = e.target.value === "" ? null : Number(e.target.value);
    renderPlayBanner();
    if (draft.purpose === "revert") renderPurposeForm();
    runGame();
  });
  $("play-latest").addEventListener("click", () => {
    runState.playSeq = null;
    $("play-version").value = "";
    renderPlayBanner();
    if (draft.purpose === "revert") renderPurposeForm();
    runGame();
  });
  $("copy-prompt").addEventListener("click", copyPrompt);
  $("clear-form").addEventListener("click", () => {
    if (confirm("このフォームに書いた文章をすべて消しますか？元に戻せません。"))
      clearForm(currentPurpose().id);
  });
  $("export-work").addEventListener("click", () => exportWork(draft));
  $("debug-toggle").addEventListener("change", () => {
    $("debug-legend").hidden = $("debug-toggle").value === "off";
    runState.frame?.contentWindow?.postMessage(
      { source: "gg-studio", type: "debug", on: debugMode() },
      "*",
    );
    runState.frame?.focus();
  });
  $("fullscreen").addEventListener("click", () => {
    $("stage")
      .requestFullscreen?.()
      .then(() => runState.frame?.focus());
  });
  $("request-open").addEventListener("click", () => lastRequest && openRequestForm(lastRequest));
  $("request-copy").addEventListener(
    "click",
    () => lastRequest && copyText(requestText(lastRequest), "request"),
  );
  $("request-close").addEventListener("click", hideRequest);
  $("both-copy").addEventListener("click", () => {
    copyText(BOTH_TEXT_FOR_AI, "error");
    $("both-box").hidden = true;
  });
  $("both-ok").addEventListener("click", () => ($("both-box").hidden = true));
  $("input-hint").addEventListener("click", openInputDialog);
  $("input-close").addEventListener("click", () => $("input-dialog").close());
  $("input-copy").addEventListener("click", async () => {
    await copyText(inputTextForAi(), "error");
    $("input-dialog").close();
  });
  $("copy-error").addEventListener("click", () => copyText(errorTextForAi(), "error"));
  $("goto-line").addEventListener(
    "click",
    () => runState.error?.line && gotoLine(runState.error.line),
  );

  for (const btn of document.querySelectorAll("[data-libmode]")) {
    btn.addEventListener("click", () => {
      stopAutoplay();
      libUi.mode = btn.dataset.libmode;
      renderLibrary();
    });
  }
  $("lib-search").addEventListener("input", (e) => {
    libUi.search = e.target.value;
    renderLibraryList();
  });
  $("goto-library").addEventListener("click", () => {
    libUi.mode = "library";
    showTab("library");
  });
  for (const id of ["sheet-w", "sheet-h", "sheet-margin", "sheet-spacing"]) {
    $(id).addEventListener("input", () => {
      readSheetFields();
      drawSheet();
    });
  }
  $("sheet-auto").addEventListener("click", () => {
    const { img } = sheetState;
    sheetState.grid = detectGrid(alphaReader(img), img.naturalWidth, img.naturalHeight);
    writeSheetFields();
    drawSheet();
  });
  $("sheet-canvas").addEventListener("click", pickSheetCell);
  $("sheet-ok").addEventListener("click", () => sheetState.done("cell"));
  $("sheet-whole").addEventListener("click", () => sheetState.done("whole"));
  $("sheet-cancel").addEventListener("click", () => sheetState.done("none"));
  $("asset-commit").addEventListener("click", commitAssets);
  $("asset-discard").addEventListener("click", discardAssets);
  window.addEventListener("beforeunload", (e) => {
    if (pendingChanges().length) e.preventDefault();
  });
  $("asset-notice-sent").addEventListener("click", assetsTold);
  $("asset-notice-copy").addEventListener("click", () => copyAssetSync());
  $("replace-cancel").addEventListener("click", () => $("replace-dialog").close());
  $("own-add").addEventListener("click", openAddOwn);
  $("own-files").addEventListener("change", () => {
    $("own-dialog-ok").disabled = !$("own-files").files.length;
  });
  $("own-dialog-cancel").addEventListener("click", () => $("own-dialog").close());
  $("own-form").addEventListener("submit", () => {
    addOwnFiles([...$("own-files").files], $("own-folder").value, $("own-sheet").checked);
  });

  $("student-badge").addEventListener("click", () => askStudentId());
  initThumb();
  $("game-slug").addEventListener("change", (e) => {
    const slug = sanitizeSlug(e.target.value);
    e.target.value = slug;
    applyNames({ slug });
    syncGameIdField();
  });
  // ワンクリック提出があるときは、ZIP と GitHub の手順は「別の方法」としてたたむ
  const oneClick = oneClickEnabled();
  $("oneclick").hidden = !oneClick;
  $("manual-submit").open = !oneClick;
  $("manual-submit-summary").hidden = !oneClick;
  $("oneclick-submit").addEventListener("click", oneClickSubmit);
  renderSubmitResult();
  $("download-zip").addEventListener("click", downloadSubmission);
  $("open-form").addEventListener("click", openForm);
  $("backup-all").addEventListener("click", backupAll);
  $("remind-backup").addEventListener("click", backupAll);
  $("remind-later").addEventListener("click", async () => {
    await setSetting("backupLater", Date.now()).catch(() => {});
    $("backup-remind").hidden = true;
  });
  refreshBackupInfo();
  askPersist();
  $("import-zip").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) importZip(file);
  });
  $("new-project").addEventListener("click", async () => {
    if (!(await leaveAssets())) return;
    if (draft.key) await startNewDraft();
    showTab("prompt");
    toast(
      "作りたいゲームを書いて文章をコピーし、AI のコードを「📋 貼り付けて実行」すると作品ができます",
    );
  });
}

init();
