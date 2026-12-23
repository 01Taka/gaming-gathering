// 制作ページ本体。コードの貼り付け・実行・素材・下書き保存・提出用ZIPをまとめて扱う。
import {
  ASSET_TYPES,
  checkPackage,
  CONTROL_KINDS,
  CONTROLS,
  controlsText,
  controlsWith,
  COVER_FILE,
  coverBytes,
  dropSetup,
  formatSize,
  GAME_ID_RE,
  GENRES,
  guardLoops,
  hideMeta,
  keyLabels,
  LIMITS,
  linesAround,
  loopMessage,
  makeSmallZip,
  makeZip,
  MEMBER_ID_RE,
  parseNotes,
  parseRequest,
  parseSetup,
  readMeta,
  readZip,
  sanitizeSlug,
  setMetaFields,
  toMemberId,
  workFolderName,
} from "../../packages/shared/src/index.ts";
import { enqueue, feedbackEnabledBySite, flush, makeItem } from "./feedback.js";
import {
  addHistory,
  deleteProject,
  getSetting,
  giveOwnIds,
  listHistory,
  putHistory,
  listProjects,
  readEverything,
  writeRestored,
  newProjectKey,
  saveOwnAsset,
  saveProject,
  setSetting,
} from "./db.ts";
import {
  BACKUP_MARK,
  BACKUP_MAX_BYTES,
  backupDue,
  backupFiles,
  planRestore,
  readBackup,
} from "./backup.js";
import { parse } from "acorn";
import { buildThumbPrompt, THUMB_MARK } from "./prompts.ts";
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
  ensureCover,
  initCover,
  readCover,
  readCoverInput,
  readCoverPast,
  renderCover,
  setHandShot,
  stopShooting,
} from "./cover.js";
import { absorbAssets } from "./own-assets.js";
import { readWishes } from "./asset-work.js";
import { loadLibrary, ownAssets, ownById, refreshOwnAssets } from "./asset-store.js";
import { initAssets, renderAssets } from "./asset-editor.js";
import {
  assetChecks,
  ownIdsOf,
  playAssets,
  takePastedAssets,
  warnUnknownAssets,
} from "./asset-state.js";
import {
  $,
  ask,
  bytesToDataUrl,
  copiedByStudio,
  copyText,
  dataUrlToBytes,
  download,
  fresh,
  toast,
} from "./ui.js";
import {
  editDraft,
  emptyDraft,
  getStudio,
  reloadProjects,
  remember,
  saveNow,
  savePendingEdits,
  scheduleSave,
  setDraft,
  setStudio,
  useStudio,
} from "./state.ts";
import {
  clearSentForm,
  currentPurpose,
  formValues,
  revertTarget,
  selectPurpose,
  setCopiedForm,
  setFormValues,
  SYNC_FORM,
  THUMB_FORM,
} from "./prompt-form.ts";
import { brokenVersion, nextVer, playingVersion, versionLabel } from "./versions.ts";
import { preparePendingId, takePendingId, uniqueGameId } from "./work-ids.ts";
import { mountDevEditor } from "./DevEditor.tsx";

const site = window.GG_SITE || { repo: "", samples: [], games: [] };

/** 開いている作品・作品の一覧・版（中身は state.ts）。ここでは読むだけで、変えるときは setDraft などを使う */
let { draft, projects, versions } = getStudio();
useStudio.subscribe((now, before) => {
  ({ draft, projects, versions } = now);
  if (projects !== before.projects) preparePendingId();
  if (projects !== before.projects || draft.key !== before.draft.key) renderProjects();
});

/** 最後の実行の様子 */
const runState = {
  frame: null,
  ok: null,
  changedSinceRun: true,
  timer: 0,
  titleChanged: false, // サムネイルを変えたあと、まだ動かし直していない
  looped: false, // 終わらないくり返しを止めた
  code: "", // 今プレイ画面で動かしているコード
};

// ---------------- タブ ----------------

function showTab(name) {
  for (const btn of document.querySelectorAll("[data-tab]")) {
    btn.setAttribute("aria-selected", String(btn.dataset.tab === name));
  }
  for (const panel of document.querySelectorAll(".panel")) {
    panel.hidden = panel.id !== `tab-${name}`;
  }
  // 素材の警告は、開発エディタと素材エディタの両方に出す
  if (name === "prompt" || name === "library") {
    $(`tab-${name}`).append($("asset-pending"));
    // 全部やめるのは、変更を目で見られる素材エディタだけにする
    $("asset-discard").hidden = name === "prompt";
    $("asset-open").hidden = name === "library";
  }
  if (name === "submit") {
    renderChecks();
    refreshBackupInfo();
  }
  if (name === "library") {
    renderAssets();
    // ほかのタブで足した素材も出す
    refreshOwnAssets()
      .then(renderAssets)
      .catch(() => {});
  }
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
  if (name === "thumb") {
    ensureCover();
    renderCover();
  }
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
    setDraft({ key: newProjectKey() });
    remember("lastProject", draft.key);
  }
  codeEl.value = code;
  editDraft({ code });
  runState.changedSinceRun = true;
  updateGutter();
  $("run").disabled = !code.trim();
  refreshHistory();
}

/** 「開発者向け」は、中に出すものがあるときだけ見せる */
function updateDevSection() {
  $("dev-section").hidden = $("ideas-box").hidden && $("send-feedback-row").hidden;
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
    const entry = {
      text,
      student: req.student || "", // メッセージ欄のログに出す（生徒向けの説明）
      summary: req.summary,
      ver: readMeta(draft.code).ver,
      engine: site.engineVersion || "", // このときのエンジンのバージョン
      at: Date.now(),
    };
    editDraft({ requests: [...draft.requests, entry] });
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
  for (const h of versions) {
    const items = h.notes?.messages ?? [];
    if (items.length) entries.push({ kind: "message", at: h.savedAt ?? 0, ver: h.ver, items });
  }
  for (const r of draft.requests) {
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

/** 貼り付け欄に貼った文章を渡す先 */
let onPasteBox = null;

/** コピーしてある文章を読んで use に渡す。読めないブラウザでは、貼り付け用の欄を出す */
async function readPasted(use) {
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch {
    text = "";
  }
  if (text.trim()) {
    use(text);
    return;
  }
  onPasteBox = use;
  $("paste-box").value = "";
  $("paste-dialog").showModal();
  $("paste-box").focus();
}

function initPasteBox() {
  $("paste-box").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!text.trim()) return;
    e.preventDefault();
    $("paste-dialog").close();
    onPasteBox(text);
  });
  $("paste-cancel").addEventListener("click", () => $("paste-dialog").close());
}

/** 貼り付けた文章を処理する。AIの「できない」答えならコードは変えずに相談欄を出す */
/** AI に送る文章の目印（読み込み直したあとでも見分けられるように） */
const PROMPT_MARKS = [
  "ここまでが説明書です",
  "game.js を実行したら次のエラーが出ました",
  "メモ（#GG-NOTES）付きで1つのコードブロックで出力してください",
  "のコードは使いません。",
  THUMB_MARK,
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
      "これは、サムネイル（名前・説明）の答えです。\n右側の「サムネイル」のタブにある「📋 AIの答えを貼り付ける」を押してください。",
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
  const forNew = !draft.code.trim() || readMeta(code).id === getStudio().pendingId;
  // 「新しく作る」で作ったコードをはじめて貼ったら、次は効果音などを入れることが多いので「素材に関する依頼」を開く
  const first = currentPurpose().id === "new";
  const placed = await placePastedCode(dropSetup(code), parseSetup(text) ?? {});
  if (placed) clearSentForm({ key, created: forNew && draft.key !== key });
  if (placed && first && draft.code.trim()) {
    selectPurpose("assets");
    showTab("prompt");
    toast("動いたら、次は「素材に関する依頼」で効果音を入れてみましょう");
  }
  return placed;
}

// ---------------- バージョン ----------------

async function refreshHistory() {
  const { key } = draft;
  const list = await listHistory(key).catch(() => []);
  if (draft.key !== key) return; // 待っているあいだに、ほかの作品を開いた
  const { playSeq } = getStudio();
  const playing = list.find((h) => h.seq === playSeq && h.code !== draft.code);
  setStudio({ versions: list, playSeq: playing?.seq ?? null });
  const select = $("play-version");
  select.textContent = "";
  const latest = document.createElement("option");
  latest.value = "";
  const curVer = readMeta(draft.code).ver;
  latest.textContent = `最新${curVer !== null ? `（ver ${curVer}）` : ""}`;
  select.append(latest);
  for (const h of versions) {
    if (h.code === draft.code) continue; // 最新と同じものは「最新」として出す
    const opt = document.createElement("option");
    opt.value = String(h.seq);
    opt.textContent = versionLabel(h);
    if (brokenVersion(h)) opt.className = "broken";
    select.append(opt);
  }
  select.value = String(playing?.seq ?? "");
  renderPlayBanner();
  renderIdeas();
  renderMessageLog();
}

/** 古い版を試しに遊んでいるときの帯 */
function renderPlayBanner() {
  const h = playingVersion();
  $("play-banner").hidden = !h;
  if (!h) return;
  const cur = readMeta(draft.code).ver;
  $("play-banner-text").textContent =
    `ver ${h.ver ?? "なし"} を試しに遊んでいます（最新は ver ${cur ?? "なし"}）。作品のコードは最新のままです。`;
  renderHistoryNotes();
}

/** 選んでいるバージョンのメモ（変更点・バグ修正）を見せる */
function renderHistoryNotes() {
  const box = $("history-notes");
  const h = playingVersion();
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
  const sources = [...versions].reverse(); // 古い順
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
  for (const r of draft.requests) {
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
    // 名前・説明などを作品の欄で直しただけなら、同じ版の記録を書き換える（版は増やさない）
    const same = versions.find(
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
        gameId: draft.key,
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

/** 作品ID・名前・説明など、画面で変えられる項目だけが違う（中身は同じ版） */
function sameExceptNames(a, b) {
  const blank = (code) => hideMeta(setMetaFields(code, { gameId: "" }));
  return blank(a) === blank(b);
}

// ---------------- 作品一覧 ----------------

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
  await savePendingEdits();
  stopGame();
  stopShooting();
  hideError();
  hideRequest();
  const { updatedAt: _, ...saved } = p;
  const next = {
    ...emptyDraft,
    ...saved,
    wishes: readWishes(p.wishes),
    cover: readCover(p.cover),
    coverInput: readCoverInput(p.coverInput),
    coverPast: readCoverPast(p.coverPast),
    studentId: draft.studentId,
    memberId: draft.memberId,
  };
  if (next.code.trim()) {
    // 正しい作品ID がなければ、ここで付ける
    if (!GAME_ID_RE.test(next.gameId)) next.gameId = uniqueGameId();
    const meta = readMeta(next.code);
    if (meta.id !== next.gameId) next.code = setMetaFields(next.code, { gameId: next.gameId });
    // 学籍番号を入れる前に作った作品には、ここで作者を入れる
    if (MEMBER_ID_RE.test(next.memberId) && !MEMBER_ID_RE.test(meta.author))
      next.code = setMetaFields(next.code, { author: next.memberId });
  }
  setStudio({ draft: next, versions: [], playSeq: null });
  if (next.code !== (p.code ?? "")) scheduleSave();
  codeEl.value = draft.code;
  runState.changedSinceRun = true;
  runState.ok = null;
  runState.titleChanged = false;
  thumbUndo = null;
  syncGameIdField();
  updateGutter();
  $("run").disabled = !draft.code.trim();
  renderAssets();
  refreshHistory();
  if (p.key) remember("lastProject", p.key);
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
  gameId = "",
  submitKey = "",
  submittedAs = null,
  wishes,
  cover = null,
  coverAuto = true,
  coverInput = "random",
  coverKept = false,
  coverPast = [],
} = {}) {
  const p = {
    key: newProjectKey(),
    code,
    submitKey,
    submittedAs,
    wishes: readWishes(wishes),
    cover,
    coverAuto,
    coverInput,
    coverKept,
    coverPast,
  };
  p.gameId = [gameId, readMeta(code).id].find((id) => GAME_ID_RE.test(id)) ?? uniqueGameId();
  await saveProject(p);
  await reloadProjects();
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
  await reloadProjects();
  if (p.key !== draft.key) return;
  if (projects[0]) await openProject(projects[0]);
  else await startNewDraft();
}

// ---------------- 貼り付けたコードの作品IDが違うとき ----------------

/**
 * 貼り付けたコードを今の作品に入れてよいか確かめて、入れる。
 * 作品の情報（作品ID・名前・説明など）は制作ページが管理して、コードに書き戻す。
 * AI が決めた名前（#GG-SETUP）を使うのは、新しい作品のときだけ。
 * @returns {Promise<boolean>} コードを入れたら true（そのあと実行する）
 */
async function placePastedCode(code, setup) {
  const pasted = readMeta(code);
  const hasWork = Boolean(draft.key && draft.code.trim());
  // 今の作品の ID。まだ作品がないときは「新しく作る」の依頼文で渡した ID
  const curId = hasWork ? draft.gameId : getStudio().pendingId;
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
        const { code: placed } = await takePastedAssets(code, null, []);
        const fixed = fillMeta(placed, { id, setup, prev: readMeta(""), ver: 1 });
        if (hasWork) await createProject({ code: fixed, gameId: id });
        else putCode(fixed, id, { ver: 1, prev: null });
        takePendingId(id);
        return true;
      }
      // "import": 今の作品に取り込む（下へ）
    }
  }

  const notices = [];
  const before = hasWork ? (revertTarget() ?? draft).code : null;
  const taken = await takePastedAssets(code, before, notices);
  code = taken.code;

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
  setDraft({ wishes: taken.wishes });
  putCode(fixed, curId, ver === prevMeta.ver && hasWork ? draft.basedOn : { ver, prev: base });
  if (!hasWork) takePendingId(curId);
  return true;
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

/** 今回のコードの元にした版: 「前のバージョンに戻して作る」ならその版、ほかは今の最新 */
function pasteBase() {
  return (revertTarget() ?? readMeta(draft.code)).ver;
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
  });
}

/** コードを作品に入れる（作品がまだなければ、ここで作品ができる） */
function putCode(code, id, basedOn) {
  setDraft({ gameId: id, basedOn });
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
  const old = playingVersion();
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
    renderAssets();
    warnUnknownAssets(code);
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
  frame.src = fresh("play.html");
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
  if (msg.source === "gg-play" && msg.type === "shot") {
    setHandShot(msg.image, runState.code);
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
      cover: draft.cover?.image,
      shotKey: !draft.coverAuto,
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
    } else {
      setFormValues("bug", { snapshot: snapshotBody(msg.data) });
      toast("画面の状態を取り込みました");
    }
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
    // 遊び始めの読み込みと重ならないよう、少し待ってからサムネイルを撮る
    const { frame } = runState;
    setTimeout(() => runState.frame === frame && ensureCover(), 1000);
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
  if (draft.toldBoth || playingVersion() || !Object.hasOwn(CONTROLS, controls)) return;
  const kinds = CONTROLS[controls];
  if (!kinds.includes("mouse") || kinds.length < 2) return;
  $("both-box").hidden = false;
  editDraft({ toldBoth: true });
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

function showError(error) {
  runState.ok = false;
  setStudio({ error });
  clearTimeout(runState.timer);
  $("play-status").textContent = "エラーで止まりました";
  showTab("prompt");
  // ゲーム画面のエラー表示の「修正依頼をコピー」でも、同じ文章をコピーできるようにする
  runState.frame?.contentWindow?.postMessage(
    { source: "gg-studio", type: "error-text", text: errorTextForAi() },
    "*",
  );
}

function hideError() {
  setStudio({ error: null });
}

function errorTextForAi() {
  const err = getStudio().error;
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
  setDraft({ studentId: r.studentId, memberId: r.memberId });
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

async function loadGuide() {
  try {
    const res = await fetch(fresh("guide.md"));
    setStudio({ guide: await res.text() });
  } catch {
    toast("説明書を読み込めませんでした。ページを再読み込みしてください。", 8000, { warn: true });
  }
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

// ---------------- サムネイル（絵と、タイトル画面の名前・説明） ----------------

/** サムネイルのタブで変えられる項目と、その入力欄 */
const THUMB_INPUTS = {
  title: "game-title",
  howToPlay: "game-how",
};
const THUMB_LABELS = { title: "名前", howToPlay: "説明" };

/** AI の答えを貼り付ける前の値（「貼り付ける前に戻す」で使う） */
let thumbUndo = null;

/** 今の名前と説明 */
function thumbValues() {
  const { title, howToPlay } = readMeta(draft.code);
  return { title, howToPlay };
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
    $("thumb-wish").value = formValues(THUMB_FORM).wish ?? "";
  $("thumb-undo-row").hidden = !thumbUndo;
  const { author, timeLimit } = readMeta(draft.code);
  $("thumb-show-author").textContent = `作: ${author}`;
  // エンジンの clampTimeLimit と同じ
  const limit = Math.max(5, Math.min(90, Math.round(timeLimit ?? 30)));
  $("thumb-show-keys").replaceChildren(
    ...keyLabels(readMeta(draft.code).controls).map((label) => {
      const key = document.createElement("kbd");
      key.textContent = label;
      return key;
    }),
  );
  $("thumb-show-time").textContent = `制限時間 ${limit}秒`;
  renderThumbPreview();
  renderCover();
}

/** 入力中の値で、タイトル画面の見本を出す */
function renderThumbPreview() {
  $("thumb-show-title").textContent = $("game-title").value;
  $("thumb-show-how").textContent = $("game-how").value;
}

/** サムネイルの項目を変えて、コードに書き戻す */
function applyThumb(fields) {
  applyNames(fields);
  runState.titleChanged = true;
  syncGameIdField();
}

/** 欄の値をコードに書き戻す */
function commitThumbInput(key) {
  const value = $(THUMB_INPUTS[key]).value.trim();
  thumbUndo = null; // 手で直した分まで戻さないように
  if (key === "title" && !value) $("game-title").value = readMeta(draft.code).title;
  else applyThumb({ [key]: value });
  renderThumbPreview();
}

/** サムネイルの修正依頼への答えを反映する。変えるのは、このタブに出ている項目だけ */
async function pasteThumb(text) {
  const copied = copiedByStudio.some((c) => c.text === text.trim());
  if (copied || PROMPT_MARKS.some((m) => text.includes(m))) {
    await warnPasteMistake(
      "今コピーされているのは、制作ページで作った「AI に送る文章」です。\n先に ChatGPT に送り、返ってきた答えをコピーしてから貼り付けてください。",
    );
    return;
  }
  if (/GG\s*\.\s*defineGame/.test(text)) {
    await warnPasteMistake(
      "これはゲームのコードです。ここでは名前・説明だけを変えられます。\nゲームのコードは、上の「📋 貼り付けて実行」で貼ってください。",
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
        : "名前・説明が見つかりませんでした。\n「修正依頼をコピー」した文章への AI の答えを、コードブロックごとコピーして貼り付けてください。",
    );
    return;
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
  $("thumb-wish").addEventListener("input", (e) =>
    setFormValues(THUMB_FORM, { wish: e.target.value }),
  );
  $("thumb-copy").addEventListener("click", () =>
    copyText(buildThumbPrompt(draft.code, formValues(THUMB_FORM).wish), "prompt"),
  );
  $("thumb-paste").addEventListener("click", () => readPasted(pasteThumb));
  $("thumb-undo").addEventListener("click", () => {
    const back = thumbUndo;
    thumbUndo = null;
    applyThumb(back);
    toast("貼り付ける前に戻しました");
  });
}

/** 作品の欄で直した名前・説明などをコードに書き戻す（版は増やさない） */
function applyNames(fields) {
  if (!draft.code.trim()) return;
  applyCode(setMetaFields(draft.code, fields));
}

/** 画面で変えた項目をコードに書き戻す（版は増やさない） */
function applyCode(code) {
  if (code === draft.code) return;
  editDraft({ code });
  codeEl.value = code;
  updateGutter();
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
  const cover = coverBytes(work.cover?.image);
  if (cover) files.push({ name: COVER_FILE, data: cover });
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
  };
  if (!forSubmit) {
    // オリジナル素材の名前・ジャンル・フォルダ（ファイルそのものは assets/ に入る）
    info.assetLabels = Object.fromEntries(own.map((a) => [a.id, a.label]));
    info.assetMeta = Object.fromEntries(
      own.map((a) => [a.id, { genre: a.genre, folder: a.folder }]),
    );
    if (cover) info.coverBase = work.cover.base;
    info.coverAuto = work.coverAuto !== false;
    info.coverInput = readCoverInput(work.coverInput);
    info.coverKept = Boolean(work.coverKept);
    info.coverPast = readCoverPast(work.coverPast);
    info.wishes = readWishes(work.wishes); // まだコードに入っていない素材の変更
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

  // オリジナル素材は提出に入らない。代わりが初期値のままのものは1つずつ知らせる
  for (const { state, text } of assetChecks()) add(state, text);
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

async function downloadSubmission() {
  const items = renderChecks();
  const blocking = items.filter((i) => i.state === "ng");
  if (blocking.length) {
    alert("提出の前に直すところがあります:\n" + blocking.map((i) => "・" + i.text).join("\n"));
    return;
  }
  if (!readMeta(draft.code).howToPlay.trim() && !confirm(NO_HOW_TEXT)) return;
  if (!(await readyCover())) return;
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
    await savePendingEdits();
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
  await savePendingEdits();
  const plan = planRestore(await readEverything(), incoming);
  await writeRestored(plan);
  await refreshOwnAssets();
  await reloadProjects();
  // 開いている作品が新しくなったら、開き直す
  const reopen = plan.projects.find((p) => p.key === draft.key);
  if (reopen) await openProject(reopen);
  else if (!draft.key && projects[0]) await openProject(projects[0]);
  refreshHistory();
  renderAssets();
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
    setDraft(fields);
    await saveNow();
    renderSubmitResult();
    return;
  }
  const p = projects.find((o) => o.key === key);
  if (!p) return;
  await saveProject({ ...p, ...fields });
  await reloadProjects();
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
    STAGES.forEach(([, label], i) => {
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
  await savePendingEdits();
  await reloadProjects();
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

/** 提出の前に、サムネイルが付いた状態にする。撮っている途中なら待つ。付けられなければ false */
async function readyCover() {
  const wait = setTimeout(() => toast("サムネイルを撮っています。少し待ってください", 4000), 300);
  await ensureCover();
  clearTimeout(wait);
  if (draft.cover) return true;
  alert(
    "サムネイルを撮れませんでした。\n右側の「サムネイル」のタブで「自動で更新する」のチェックを外して、遊びながら自分で撮ってから提出してください。",
  );
  showView("thumb");
  return false;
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
    if (!(await readyCover())) return;
    const hash = await codeHash(draft.code + draft.cover.image);
    if (isSameAsLast(draft.lastSubmit, { memberId: draft.memberId, gameId, hash })) {
      alert(
        "前に提出したものと、コードもサムネイルもまったく同じです。\nもう一度提出する必要はありません。直したいところがあれば、変えてから押してください。",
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
        await savePendingEdits();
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
    if (!draft.submitKey) setDraft({ submitKey: newWorkKey() });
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
      cover: draft.cover.image,
    });
    if (!r.ok) {
      await updateProject(draft.key, {
        lastSubmit: { ...sending, state: "error", message: r.message },
      });
      return;
    }
    // 中継がまだ前の版だと、サムネイルは届かない
    if (!r.cover)
      toast("提出はできましたが、サムネイルは届きませんでした。部員に知らせてください", 8000, {
        warn: true,
      });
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
  let submitKey = "";
  let submittedAs = null;
  let wishes;
  let coverBase = "";
  let coverAuto = true;
  let coverInput = "random";
  let coverKept = false;
  let coverPast = [];
  const metaFile = files.find((f) => f.name.endsWith("gg.json"));
  if (metaFile) {
    try {
      const meta = JSON.parse(new TextDecoder().decode(metaFile.data));
      if (typeof meta.id === "string") gameId = meta.id;
      wishes = meta.wishes;
      if (typeof meta.coverBase === "string") coverBase = meta.coverBase;
      coverAuto = meta.coverAuto !== false;
      coverInput = readCoverInput(meta.coverInput);
      coverKept = Boolean(meta.coverKept);
      coverPast = readCoverPast(meta.coverPast);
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
  const cover = result.cover && {
    image: await bytesToDataUrl(result.cover, "image/jpeg"),
    base: coverBase,
  };
  await createProject({
    code: result.code,
    gameId,
    submitKey,
    submittedAs,
    wishes,
    cover,
    coverAuto,
    coverInput,
    coverKept,
    coverPast,
  });
  toast("ZIPを新しい作品として読み込みました");
  if (result.errors.length)
    alert("読み込みましたが、直すところがあります:\n" + result.errors.join("\n"));
  showTab("prompt");
}

// ---------------- 起動 ----------------

async function init() {
  initAssets({
    work: () => draft,
    works: () => projects,
    change: editDraft,
    extra: {
      get: () => formValues(SYNC_FORM).wish ?? "",
      set: (wish) => setFormValues(SYNC_FORM, { wish }),
      copied: (wish) => setCopiedForm({ id: SYNC_FORM, key: draft.key, values: { wish } }),
    },
  });
  mountDevEditor($("dev-editor"), {
    takeSnapshot: () => {
      if (!runState.frame) return toast("先にゲームを動かして、おかしな場面で押してください");
      runState.frame.contentWindow.postMessage({ source: "gg-studio", type: "snapshot" }, "*");
    },
    openAssetEditor: () => showTab("library"),
    gotoLine,
    errorText: errorTextForAi,
  });
  loadLibrary().then(renderAssets);
  initStudentDialog();
  for (const btn of document.querySelectorAll("[data-tab]")) {
    btn.addEventListener("click", () => showTab(btn.dataset.tab));
  }
  for (const btn of document.querySelectorAll("[data-view]")) {
    btn.addEventListener("click", () => {
      showView(btn.dataset.view);
      // サムネイルを変えたあとにゲームへ戻ったら、新しいタイトル画面から動かし直す
      const latest = getStudio().playSeq === null;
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
  const setting = (name) => getSetting(name).catch(() => undefined);
  setStudio({
    newForm: (await setting("newPrompt")) || {},
    copiedForm: (await setting("lastCopiedForm")) ?? null,
    autoClear: (await setting("autoClearForm")) !== false,
    pendingId: (await setting("pendingGameId")) || "",
    projects: await listProjects().catch(() => []),
  });
  setDraft({
    studentId: (await setting("studentId")) || "",
    memberId: (await setting("memberId")) || "",
  });
  // 前の版で学籍番号だけを保存していた人は、ここでメンバーIDを作る
  if (!draft.memberId && draft.studentId) await setIdentity(draft.studentId);
  const sendOn = (await setting("sendFeedback")) !== false;
  $("send-feedback").checked = sendOn;
  $("send-feedback-row").hidden = !feedbackEnabledBySite();
  updateDevSection();
  $("send-feedback").addEventListener("change", async (e) => {
    await setSetting("sendFeedback", e.target.checked);
    if (e.target.checked) flush().catch(() => {});
  });
  flush().catch(() => {}); // 前に送れなかったものを送る
  renderIdentity();
  const last = await setting("lastProject");
  const start = projects.find((p) => p.key === last) ?? projects[0];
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
    // ゲームの外を押していても、X キーで撮れるように（ゲームの中で押した分は play.html が受け取る）
    const typing = e.target.closest?.("input, textarea, select, dialog");
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat;
    if (
      e.code === "KeyX" &&
      plain &&
      !typing &&
      !$("cover-shot").disabled &&
      !$("view-game").hidden
    )
      $("cover-shot").click();
  });

  const pasteAndRun = async (text) => {
    setStudio({ playSeq: null }); // 貼り付けたら最新の版を遊ぶ
    $("play-version").value = "";
    renderPlayBanner();
    if (await handlePasted(text)) {
      stopShooting();
      runGame();
    }
  };
  $("paste-run").addEventListener("click", () => readPasted(pasteAndRun));
  initPasteBox();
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
    setStudio({ playSeq: e.target.value === "" ? null : Number(e.target.value) });
    renderPlayBanner();
    runGame();
  });
  $("play-latest").addEventListener("click", () => {
    setStudio({ playSeq: null });
    $("play-version").value = "";
    renderPlayBanner();
    runGame();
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
  $("student-badge").addEventListener("click", () => askStudentId());
  initThumb();
  initCover({
    work: () => draft,
    change: (fields) => {
      editDraft(fields);
      runState.frame?.contentWindow?.postMessage(
        { source: "gg-studio", type: "shotKey", on: !draft.coverAuto },
        "*",
      );
    },
    play: () => {
      if (getStudio().playSeq === null && runState.titleChanged) runGame();
      else showView("game");
      toast("遊びながら、好きな場面で X キーを押してください", 5000);
    },
    shot: () => {
      if (!runState.frame) return toast("ゲームが始まってから押してください");
      runState.frame.contentWindow.postMessage({ source: "gg-studio", type: "shot" }, "*");
      runState.frame.focus();
    },
  });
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
  $("asset-open").addEventListener("click", () => showTab("library"));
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
    if (draft.key) await startNewDraft();
    showTab("prompt");
    toast(
      "作りたいゲームを書いて文章をコピーし、AI のコードを「📋 貼り付けて実行」すると作品ができます",
    );
  });
}

init();
