// 制作ページ本体。コードの貼り付け・実行・素材・下書き保存・提出用ZIPをまとめて扱う。
import {
  CONTROL_KINDS,
  CONTROLS,
  controlsText,
  controlsWith,
  dropSetup,
  GAME_ID_RE,
  guardLoops,
  linesAround,
  loopMessage,
  MEMBER_ID_RE,
  parseRequest,
  parseSetup,
  readMeta,
  sanitizeSlug,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { flush } from "./feedback.ts";
import { askPersist, getSetting, listProjects, newProjectKey } from "./db.ts";
import { parse } from "acorn";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { ensureCover, setHandShot, stopShooting } from "./cover.ts";
import { loadLibrary, refreshOwnAssets } from "./asset-store.ts";
import { playAssets, takePastedAssets, warnUnknownAssets } from "./asset-state.ts";
import { $, ask, copyText, fresh, toast } from "./ui.js";
import { editDraft, getStudio, remember, setDraft, setStudio, useStudio } from "./state.ts";
import {
  clearSentForm,
  currentPurpose,
  revertTarget,
  selectPurpose,
  setFormValues,
} from "./prompt-form.ts";
import {
  brokenVersion,
  nextVer,
  playingVersion,
  reloadVersions,
  rememberVersion,
  sameExceptNames,
  versionLabel,
} from "./versions.ts";
import { preparePendingId, takePendingId, uniqueGameId } from "./work-ids.ts";
import { recordRequest } from "./requests.ts";
import { hasMemberId, setIdentity, whenIdentityChanges } from "./identity.ts";
import { AssetEditor } from "./AssetEditor.tsx";
import { Picker } from "./Picker.tsx";
import { OwnAdd } from "./OwnAdd.tsx";
import { DevEditor } from "./DevEditor.tsx";
import { ProjectList } from "./ProjectList.tsx";
import { Messages } from "./Messages.tsx";
import { StudentBadge, StudentDialog } from "./StudentId.tsx";
import {
  openProject,
  createProject,
  removeProject,
  startNewDraft,
  whenOpened,
} from "./projects.ts";
import { showTab, showView } from "./views.ts";
import { madeByStudio, readPasted, warnPasteMistake } from "./paste.ts";
import { refreshBackupInfo } from "./backup-all.ts";
import { offerMove } from "./submit-flow.ts";
import { SubmitTab } from "./SubmitTab.tsx";
import { BackupRemind } from "./BackupArea.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import { ThumbTab } from "./ThumbTab.tsx";
import { ShotButton } from "./CoverArea.tsx";

/** 開いている作品・作品の一覧・版（中身は state.ts）。ここでは読むだけで、変えるときは setDraft などを使う */
let { draft, projects, versions } = getStudio();
useStudio.subscribe((now, before) => {
  ({ draft, projects, versions } = now);
  if (projects !== before.projects) preparePendingId();
  if (now.unread !== before.unread) $("message-dot").hidden = !now.unread;
  const newCode = draft.code !== before.draft.code;
  if (newCode) showCode();
  if (newCode || versions !== before.versions || now.playSeq !== before.playSeq)
    renderPlayVersion();
  if (versions !== before.versions) refreshBackupInfo();
  // 自動更新がオフのあいだだけ、X キーで撮れる
  if (draft.coverAuto !== before.draft.coverAuto)
    postToGame({ type: "shotKey", on: !draft.coverAuto });
  if (now.tab !== before.tab || now.view !== before.view) renderViews();
});

/** 動いているゲームに知らせる */
function postToGame(msg) {
  runState.frame?.contentWindow?.postMessage({ source: "gg-studio", ...msg }, "*");
}

/** 最後の実行の様子 */
const runState = {
  frame: null,
  timer: 0,
  looped: false, // 終わらないくり返しを止めた
  code: "", // 今プレイ画面で動かしているコード
};

// ---------------- タブ ----------------

/** 左側と右側の、開いているところだけを見せる */
function renderViews() {
  const { tab, view } = getStudio();
  for (const btn of document.querySelectorAll("[data-tab]"))
    btn.setAttribute("aria-selected", String(btn.dataset.tab === tab));
  for (const btn of document.querySelectorAll("[data-view]"))
    btn.setAttribute("aria-selected", String(btn.dataset.view === view));
  for (const panel of document.querySelectorAll(".panel")) panel.hidden = panel.id !== `tab-${tab}`;
  for (const el of document.querySelectorAll(".view")) el.hidden = el.id !== `view-${view}`;
}

// ---------------- コード欄 ----------------

const codeEl = $("code");
const gutterEl = $("gutter");

/** コード欄を、今のコードに合わせる */
function showCode() {
  const { code } = draft;
  codeEl.value = code;
  const lines = code.split("\n").length;
  gutterEl.textContent = Array.from({ length: lines }, (_, i) => `${i + 1}\n`).join("");
  gutterEl.scrollTop = codeEl.scrollTop;
  const meta = readMeta(code);
  const ver = meta.ver !== null ? ` ver ${meta.ver}` : "";
  $("code-meta").textContent = meta.title ? `「${meta.title}」${ver} ${lines}行` : `${lines}行`;
  $("run").disabled = !code.trim();
}

function setCode(code) {
  // 「新しい作品を作る」のあとは、はじめてコードを貼ったときに作品を作る
  if (!draft.key && code.trim()) {
    setDraft({ key: newProjectKey() });
    remember("lastProject", draft.key);
  }
  editDraft({ code });
  if (getStudio().lastRun === "ok") setStudio({ lastRun: null });
  reloadVersions();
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

function showRequest(request) {
  setStudio({ request });
  stopGame();
  hideError();
  showView("message");
  recordRequest(request);
}

const hideRequest = () => setStudio({ request: null });

/**
 * 「貼り付けて実行」で、明らかに AI の答えではないものを貼ろうとしていないか調べる。
 * @returns {string | null} 取り違えていそうなら、部員に見せる文章
 */
function pasteMistake(text, { needCode = true } = {}) {
  const kind = madeByStudio(text);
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

/** 「遊ぶ版」の選択肢と、古い版を試しに遊んでいるときの帯 */
function renderPlayVersion() {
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
  select.value = String(playingVersion()?.seq ?? "");
  renderPlayBanner();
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
    warnUnknownAssets(code);
  }
  runState.code = code;
  stopGame();
  $("keys").textContent = `操作: ${controlsText(readMeta(code).controls)}`;
  hideError();
  setStudio({ lastRun: null, titleChanged: false });
  runState.looped = false;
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
    if (runState.frame === frame && getStudio().lastRun === null) {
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
    setStudio({ lastRun: "ok" });
    tellBoth();
    $("play-status").textContent = `「${msg.title}」を実行中`;
    runState.frame?.focus();
    // 遊び始めの読み込みと重ならないよう、少し待ってからサムネイルを撮る
    const { frame } = runState;
    setTimeout(() => runState.frame === frame && ensureCover(), 1000);
  } else if (msg.type === "error") {
    if (runState.looped) return; // くり返しを止めたときのエラー。もう行番号つきで出している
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
  setStudio({ error, lastRun: "error" });
  clearTimeout(runState.timer);
  $("play-status").textContent = "エラーで止まりました";
  showTab("prompt");
  // ゲーム画面のエラー表示の「修正依頼をコピー」でも、同じ文章をコピーできるようにする
  postToGame({ type: "error-text", text: errorTextForAi() });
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

async function loadGuide() {
  try {
    const res = await fetch(fresh("guide.md"));
    setStudio({ guide: await res.text() });
  } catch {
    toast("説明書を読み込めませんでした。ページを再読み込みしてください。", 8000, { warn: true });
  }
}

// ---------------- 起動 ----------------

/** index.html の中の箱に、React の部品を入れる */
const mount = (id, part, props) => createRoot($(id)).render(createElement(part, props));

async function init() {
  whenIdentityChanges(offerMove);
  // コードがあれば、開いたときにそのまま動かす（再読み込みのあとも）
  whenOpened(() => (draft.code.trim() ? runGame() : showStageEmpty()));
  mount("dev-editor", DevEditor, {
    takeSnapshot: () => {
      if (!runState.frame) return toast("先にゲームを動かして、おかしな場面で押してください");
      postToGame({ type: "snapshot" });
    },
    openAssetEditor: () => showTab("library"),
    gotoLine,
    errorText: errorTextForAi,
  });
  mount("projects", ProjectList, {
    start: async () => {
      if (draft.key) await startNewDraft();
      showTab("prompt");
      toast(
        "作りたいゲームを書いて文章をコピーし、AI のコードを「📋 貼り付けて実行」すると作品ができます",
      );
    },
    open: async (p) => {
      if (p.key !== draft.key) await openProject(p);
      showTab("prompt");
    },
    remove: removeProject,
  });
  mount("asset-editor", AssetEditor);
  mount("picker", Picker);
  mount("own-add-dialogs", OwnAdd);
  mount("messages", Messages);
  mount("badge", StudentBadge);
  mount("student", StudentDialog);
  mount("submit", SubmitTab);
  mount("remind", BackupRemind);
  mount("paste", PasteDialog);
  mount("thumb", ThumbTab, {
    play: () => {
      if (getStudio().playSeq === null && getStudio().titleChanged) runGame();
      else showView("game");
      toast("遊びながら、好きな場面で X キーを押してください", 5000);
    },
  });
  mount("shot", ShotButton, {
    shot: () => {
      if (!runState.frame) return toast("ゲームが始まってから押してください");
      postToGame({ type: "shot" });
      runState.frame.focus();
    },
  });
  loadLibrary();
  for (const btn of document.querySelectorAll("[data-tab]")) {
    btn.addEventListener("click", () => showTab(btn.dataset.tab));
  }
  for (const btn of document.querySelectorAll("[data-view]")) {
    btn.addEventListener("click", () => {
      showView(btn.dataset.view);
      // サムネイルを変えたあとにゲームへ戻ったら、新しいタイトル画面から動かし直す
      const { playSeq, titleChanged } = getStudio();
      if (btn.dataset.view === "game" && titleChanged && playSeq === null) runGame();
    });
  }
  showView("game");

  try {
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
    sendFeedback: (await setting("sendFeedback")) !== false,
    pendingId: (await setting("pendingGameId")) || "",
    projects: await listProjects().catch(() => []),
  });
  setDraft({
    studentId: (await setting("studentId")) || "",
    memberId: (await setting("memberId")) || "",
  });
  // 前の版で学籍番号だけを保存していた人は、ここでメンバーIDを作る
  if (!draft.memberId && draft.studentId) await setIdentity(draft.studentId);
  flush().catch(() => {}); // 前に送れなかったものを送る
  showCode();
  const last = await setting("lastProject");
  const start = projects.find((p) => p.key === last) ?? projects[0];
  if (start) await openProject(start);
  else await startNewDraft();
  showTab(projects.length > 1 ? "projects" : "prompt");
  loadGuide();
  if (!hasMemberId()) setStudio({ askingId: true });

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
    if (await handlePasted(text)) {
      stopShooting();
      runGame();
    }
  };
  $("paste-run").addEventListener("click", () => readPasted(pasteAndRun));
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
    runGame();
  });
  $("play-latest").addEventListener("click", () => {
    setStudio({ playSeq: null });
    runGame();
  });
  $("debug-toggle").addEventListener("change", () => {
    $("debug-legend").hidden = $("debug-toggle").value === "off";
    postToGame({ type: "debug", on: debugMode() });
    runState.frame?.focus();
  });
  $("fullscreen").addEventListener("click", () => {
    $("stage")
      .requestFullscreen?.()
      .then(() => runState.frame?.focus());
  });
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
  refreshBackupInfo();
  askPersist();
}

init();
