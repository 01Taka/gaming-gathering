// 作品を動かす。枠（iframe）は GameView.tsx が出し、ここでは中の play.html とやり取りする
import { parse } from "acorn";

import {
  CONTROL_NAMES,
  type ControlInput,
  controlKinds,
  guardLoops,
  loopMessage,
  parseRequest,
  readMeta,
} from "../../packages/shared/src/index.ts";
import { playAssets, warnUnknownAssets } from "./asset-state.ts";
import { ensureCover, setHandShot, setPlayedShot } from "./cover.ts";
import { focusGame, gameFrame, postToGame } from "./game-frame.ts";
import { errorText, type Snapshot, snapshotText } from "./game-texts.ts";
import { setFormValues } from "./prompt-form.ts";
import { recordRequest } from "./requests.ts";
import {
  type AiRequest,
  type DebugMode,
  editDraft,
  type GameError,
  getStudio,
  setStudio,
  useStudio,
} from "./state.ts";
import { isNarrow, toast } from "./ui.ts";
import { playingVersion, rememberVersion } from "./versions.ts";
import { showTab, showView } from "./views.ts";

/** 始まらないときに、エラーにするまでの時間 */
const START_MS = 10 * 1000;

let runs = 0;
let startTimer = 0;
/** 終わらないくり返しを止めた（そのあとに届くエラーは出さない） */
let looped = false;

// ---------------- 動かす・止める ----------------

export function stopGame() {
  clearTimeout(startTimer);
  setStudio({ play: null, playStatus: "", blockedInput: null, tellBoth: false });
}

/** 選んでいる版（ふつうは最新）を、最初から動かす。コードがなければ、止めるだけ */
export function runGame() {
  const old = playingVersion();
  const code = old ? old.code : getStudio().draft.code;
  stopGame();
  setStudio({ error: null });
  if (!code.trim()) return;
  const request = parseRequest(code);
  if (request) return showRequest(request);
  if (!old) {
    rememberVersion();
    warnUnknownAssets(code);
  }
  const id = ++runs;
  looped = false;
  setStudio({
    play: { id, code },
    playStatus: "読み込み中…",
    request: null,
    lastRun: null,
    titleChanged: false,
    // 作品を開いただけでも動かすので、スマホの幅で「遊ぶ」に移るかは、呼ぶ側が決める
    view: "game",
  });
  startTimer = setTimeout(() => {
    if (getStudio().play?.id !== id || getStudio().lastRun !== null) return;
    showError({
      title: "ゲームが始まりませんでした",
      message:
        "10秒たってもゲームが始まりませんでした。コードの中に、終わらないくり返し（while など）がないか確認してください。",
    });
  }, START_MS);
}

/** AI の「できない」答えを出す */
export function showRequest(request: AiRequest) {
  stopGame();
  setStudio({ request, error: null });
  showView("message");
  recordRequest(request);
}

/** ゲームの画面に戻る。サムネイルを変えたあとなら、新しいタイトル画面から動かし直す */
export function backToGame() {
  const { playSeq, titleChanged } = getStudio();
  if (titleChanged && playSeq === null) runGame();
  else showView("game");
}

// ---------------- 動いているゲームに頼む ----------------

/** 画面の状態を聞く。答えは「ゲームがバグった」の欄に入る */
export function takeSnapshot() {
  if (!gameFrame()) return toast("先にゲームを動かして、おかしな場面で押してください");
  postToGame({ type: "snapshot" });
}

/** 今の場面をサムネイルにする */
export function takeShot() {
  if (!gameFrame()) return toast("ゲームが始まってから押してください");
  postToGame({ type: "shot" });
  focusGame();
}

export function setDebug(debug: DebugMode) {
  setStudio({ debug });
  postToGame({ type: "debug", on: debugOption() });
  focusGame();
}

/** エンジンに渡す値: false / true（見た目に重ねる）/ "only"（判定だけ） */
function debugOption() {
  const { debug } = getStudio();
  return debug === "only" ? "only" : debug === "on";
}

// 自動更新がオンなら遊んだ場面をサムネイルにし、オフなら X キーで撮れる。替わった絵は、タイトル画面にもすぐ出す
useStudio.subscribe(({ draft }, before) => {
  const { key, cover, coverAuto } = draft;
  if (key !== before.draft.key) return; // 別の作品は、動かすときに渡す
  if (coverAuto !== before.draft.coverAuto || cover?.image !== before.draft.cover?.image)
    postToGame({ type: "cover", auto: coverAuto, cover: cover?.image });
});

/** 止まったゲームの修正依頼 */
export function currentErrorText(): string {
  const { error, play, draft } = getStudio();
  return error ? errorText(error, play?.code || draft.code) : "";
}

function showError(error: GameError) {
  clearTimeout(startTimer);
  setStudio({ error, errorCopied: false, lastRun: "error", playStatus: "エラーで止まりました" });
  const { resumed, play, full } = getStudio();
  if (resumed && resumed.playId === play?.id) {
    // 見ていた画面に戻ったところなので、移らない。修正依頼をコピーしてあれば、続きの貼り付けから
    setStudio({ errorCopied: resumed.copiedError === currentErrorText() });
  } else if (isNarrow()) {
    // スマホの幅では、「作る」に急に出てくるものを増やさないよう、ゲームのあった所に出す
    if (!full) showView("game");
  } else if (!full) showTab("prompt");
  // ゲーム画面のエラー表示の「修正依頼をコピー」でも、同じ文章をコピーできるようにする
  postToGame({ type: "error-text", text: currentErrorText() });
}

// ---------------- ゲームから届く知らせ ----------------

window.addEventListener("message", (e) => {
  const { play } = getStudio();
  const frame = gameFrame();
  if (!frame || !play || e.source !== frame.contentWindow) return;
  const msg = e.data || {};
  if (msg.source === "gg-play") {
    if (msg.type === "hello") sendRun(play.code);
    else if (msg.type === "shot") setHandShot(msg.image, play.code);
    else if (msg.type === "loop") stopLoop(msg);
  } else if (msg.source === "gg") {
    if (msg.type === "snapshot") takeSnapshotAnswer(msg.data);
    else if (msg.type === "blocked-input") noteBlockedInput(msg);
    else if (msg.type === "played") setPlayedShot(msg.image, play.code);
    else if (msg.type === "ready") started(msg.title, play.code);
    else if (msg.type === "error") failed(msg);
  }
});

/** ゲームの枠に、コードと素材（ライブラリ＋オリジナル素材での差し替え）を渡して動かす */
async function sendRun(code: string) {
  const target = gameFrame();
  const assets = await playAssets(code);
  if (gameFrame() !== target) return; // 待っているあいだに動かし直した
  const { cover, coverAuto } = getStudio().draft;
  postToGame({
    type: "run",
    code: guardLoops(code, parse),
    assets,
    debug: debugOption(),
    cover: cover?.image,
    coverAuto,
  });
  focusGame();
}

function started(title: string, code: string) {
  setStudio({ lastRun: "ok", playStatus: `「${title}」を実行中` });
  tellBothInputs(code);
  focusGame();
  // 遊び始めの読み込みと重ならないよう、少し待ってからサムネイルを撮る
  const now = gameFrame();
  setTimeout(() => gameFrame() === now && ensureCover(), 1000);
}

function failed({ line, code, message }: { line?: number; code?: number; message?: string }) {
  if (looped) return; // くり返しを止めたときのエラー。もう行番号つきで出している
  showError({
    title: line ? `エラー（${line} 行目）` : "エラー",
    code,
    // 埋め込み実行のせいで付く、生徒には関係ない前置きを外す
    message: String(message || "")
      .replace(/^Uncaught /, "")
      .replace(/Failed to execute 'appendChild' on 'Node': /, ""),
    line,
  });
}

function stopLoop({ line, loop }: { line: number; loop: string }) {
  looped = true;
  showError({
    lead: `${line} 行目のくり返しが終わらないので、ゲームを止めました。AIに修正を依頼しましょう。`,
    title: `くり返しが終わりません（${line} 行目）`,
    message: loopMessage(line, loop),
    messageForAi: loopMessage(null, loop),
    line,
  });
}

function takeSnapshotAnswer(data?: Snapshot) {
  if (!data || data.phase === "title" || data.phase === "countdown")
    return toast("ゲームが始まってから押してください");
  setFormValues("bug", { snapshot: snapshotText(data) });
  toast("画面の状態を取り込みました");
}

/** この作品では効かない操作（エンジンが、3回押されたときに知らせる） */
function noteBlockedInput({ input, used }: { input: ControlInput; used?: boolean }) {
  // いちばん新しいものを出す。作品のコードが使おうとしている操作を優先する
  if (!Object.hasOwn(CONTROL_NAMES, input) || (getStudio().blockedInput?.used && !used)) return;
  setStudio({ blockedInput: { input, used: Boolean(used) } });
}

/** マウスとキーの両方を使う作品は文化祭で選ばれにくいので、作品ごとに最初の1回だけ知らせる */
function tellBothInputs(code: string) {
  const { controls } = readMeta(code);
  // 前の版を試しに遊んでいるときは知らせない
  if (getStudio().draft.toldBoth || playingVersion()) return;
  const kinds = controlKinds(controls);
  if (!kinds.includes("mouse") || kinds.length < 2) return;
  setStudio({ tellBoth: true });
  editDraft({ toldBoth: true });
}
