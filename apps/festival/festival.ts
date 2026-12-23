// 文化祭プレイヤー: 選んだセットの作品を順番に流し、作品の切れ目でプレイヤーを交代する
import { playBuiltin } from "../../packages/engine/src/builtin-sounds.js";
import type { FestivalMessage, StartMessage } from "../../packages/engine/src/types.ts";
import { controlIconUrl } from "../../packages/shared/src/control-icons.ts";
import { CONTROL_NAMES } from "../../packages/shared/src/controls.ts";
import { wrapText } from "../../packages/shared/src/title-screen.ts";
import { $, fillStars, make } from "./dom.ts";
import { loadBundle, type RunMessage, RUNNER_HTML } from "./runner.ts";

const MAX_PLAYERS = 4;
const LOAD_TIMEOUT_SEC = 15; // 読み込みが終わる（ready が届く）まで
// 作品からの合図（1秒ごと）がこれだけ途切れたら、固まったとみなす
const SILENCE_LIMIT_SEC = 4;
// 最初の合図（alive）が届くまでは長めに待つ。素材の準備などで、始まる瞬間がいちばん重い
// （CPU を12分の1にした測定で、ここだけ最大3.3秒。始まったあとはこれより短かった）
const START_SILENCE_LIMIT_SEC = 8;
// 固まった枠を消しても、ブラウザは裏の処理（プロセス）を数秒残し、すぐに作った次の枠もその中で動かそうとする。
// すると次の作品まで固まるので、消えるまで待つ（4秒で足りた。余裕をみて5秒）
const AFTER_HANG_MS = 5000;
const FRAME_LOAD_MS = 4000; // 空の枠が開くまで。これより遅ければ、固まった処理の中に入ったとみて作り直す
const EXTRA_SEC = 30; // 制限時間のほかに待つ時間（カウントダウン・結果画面と、遅いPCの分）
const RESULT_WAIT_MS = 2800;
const IDLE_TO_LOBBY_SEC = 90;
const REVEAL_MS = 600; // 最終結果で、1本ずつ星を出す間
const FINAL_GUARD_MS = 1500; // 結果が出そろった直後の連打で、待機画面に戻らないように

type Screen = "lobby" | "swap" | "play" | "final";

type Result = { title: string; author: string; stars: number; skipped?: boolean };

/** 準備中か、遊んでいる作品の見張り（作品ごとに作り直す） */
type Play = {
  title: string;
  author: string;
  timeLimit: number;
  /** 準備画面でスペースが押された。準備ができしだい始める */
  pressed: boolean;
  ready: boolean;
  /** 準備のあいだに止まった。スペースが押されたら飛ばす */
  failed: boolean;
  /** 最初の合図（alive）が届いた */
  started: boolean;
  /** 結果は1本につき1回だけ数える */
  recorded: boolean;
  limitSec: number;
  elapsed: number;
  silence: number;
  lastTick: number;
};

const config = window.__festivalConfig ?? { title: "Gaming Gathering", sets: [] };
// 作品の名前・作者・操作・サムネイルの有無。ない作品は、名前なしの紺色で出す
const works: Partial<Record<string, FestivalWork>> = window.__ggWorks ?? {};
const engineCode = window.__ggEngine ?? "";

const state = {
  screen: "lobby" as Screen,
  setIndex: 0,
  players: 1,
  games: [] as string[],
  index: 0,
  results: [] as Result[],
  freshAt: 0, // この時刻までは次の枠を作らない（AFTER_HANG_MS）
  play: null as Play | null,
  advanceTimer: 0,
  lastInput: Date.now(),
  finalDoneAt: 0, // 最終結果が出そろった時刻（0 なら、まだ途中）
};

function fillCover(box: HTMLElement, ref: string) {
  box.textContent = "";
  if (!works[ref]?.cover) return box;
  const img = make("img");
  img.src = `games/${ref}.jpg`;
  img.alt = "";
  box.append(img);
  return box;
}

const sumStars = (results: Result[]) => results.reduce((sum, r) => sum + r.stars, 0);

// 音は、最初にキーが押されてから用意する（ブラウザは、操作の前に音を出させない）
let audio: AudioContext | null = null;
function sound(name: string) {
  audio ??= new AudioContext();
  playBuiltin(audio, audio.destination, name, 0.6);
}

// 作品ごとに iframe を作り直す。終わったら消して、キーボードの入力を親画面に戻す
let frame: HTMLIFrameElement | null = null;

function removeFrame() {
  frame?.remove();
  frame = null;
  document.body.focus();
}

function show(name: Screen) {
  state.screen = name;
  for (const id of ["lobby", "swap", "final"]) $(id).classList.toggle("active", id === name);
  if (name === "lobby" || name === "final") removeFrame();
}

function clearTimers() {
  clearTimeout(state.advanceTimer);
}

// ---------- 待機画面 ----------
/** 背景に、サムネイルをゆっくり流す */
function renderWall() {
  const refs = Object.keys(works).filter((ref) => works[ref]?.cover);
  if (!refs.length) return;
  // 横長の画面でも途切れないよう、少ないときはくり返す。後ろの半分は、前の半分と同じ並び
  const half = refs.length * Math.ceil(6 / refs.length);
  for (let r = 0; r < 3; r++) {
    const row = make("div", "wall-row");
    for (let i = 0; i < half * 2; i++)
      row.append(fillCover(make("div", "cover"), refs[((i % half) + r * 2) % refs.length]));
    $("wall").append(row);
  }
}

/** 遊ぶのにかかるおよその時間（分）。1本につき、交代や結果の画面で30秒ほど足す */
function minutesOf(games: string[]) {
  const sec = games.reduce((sum, ref) => sum + (works[ref]?.timeLimit || 90) + 30, 0);
  return Math.max(1, Math.round(sec / 60));
}

function renderLobby() {
  $("festival-title").textContent = config.title || "Gaming Gathering";
  $("set-list").replaceChildren(
    ...config.sets.map((set, i) => {
      const div = make("div", i === state.setIndex ? "set selected" : "set");
      const covers = make("div", "set-covers");
      covers.append(...set.games.map((ref) => fillCover(make("div", "cover"), ref)));
      const length = `${set.games.length}本・約${minutesOf(set.games)}分`;
      div.append(covers, make("span", "", set.name), make("span", "small", length));
      return div;
    }),
  );
  $("player-list").replaceChildren();
  for (let p = 1; p <= MAX_PLAYERS; p++)
    $("player-list").append(
      make("div", p === state.players ? "player selected" : "player", `${p}人`),
    );
  $("lobby-help").textContent =
    (config.sets.length > 1 ? "↑ ↓ でセット、" : "") + "← → で人数をえらべます";
}

function toLobby() {
  clearTimers();
  show("lobby");
  renderLobby();
}

function startSet() {
  const set = config.sets[state.setIndex];
  if (!set?.games.length) return;
  state.games = [...set.games];
  state.index = 0;
  state.results = [];
  showSwap();
}

// ---------- 準備画面（交代とタイトル画面を兼ねる） ----------
/** i 本目（0から）を遊ぶ人の番号（1から） */
const playerOf = (i: number) => (i % state.players) + 1;

/** text を言葉の切れ目で折り返し、maxLines 行に収まるまで小さくする（大きさは 1280×720 の画面での値） */
function fitText(el: HTMLElement, text: string, max: number, min: number, maxLines: number) {
  let size = max;
  let lines = wrapText(text, size, 490);
  while (size > min && lines.length > maxLines) lines = wrapText(text, --size, 490);
  el.style.setProperty("--size", String(size));
  el.textContent = lines.join("\n");
}

/** 背景に、次のゲームのサムネイルをぼかして敷く。動くたびに計算しなくてよいよう、1回だけぼかす */
function drawBack(image: HTMLImageElement | null) {
  const canvas = $("swap-back") as HTMLCanvasElement;
  const context = canvas.getContext("2d")!;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  if (!image) return;
  context.filter = "blur(4px)";
  // はしが薄くならないよう、少しはみ出して描く
  context.drawImage(image, -16, -9, width + 32, height + 18);
}

function showSwap() {
  clearTimers();
  state.lastInput = Date.now();
  const ref = state.games[state.index];
  const { title, author, description, controls } = works[ref] ?? {
    title: "",
    author: "",
    controls: [],
  };
  const many = state.players > 1;
  const player = many ? String(playerOf(state.index)) : "";
  $("swap").dataset.player = player;
  $("swap-progress").textContent = `${state.index + 1} / ${state.games.length} 本目`;
  $("swap-number").textContent = player;
  $("swap-turn").textContent = many ? `プレイヤー${player}の番！` : "次のゲーム！";
  $("swap-hint").textContent = many && state.index > 0 ? "キーボードを交代してね" : "";
  drawBack(null);
  const cover = fillCover($("swap-cover"), ref).querySelector("img");
  cover?.addEventListener("load", () => cover.isConnected && drawBack(cover));
  // 小さくしても1行に入らない名前は、2行にする
  fitText($("swap-title"), title, 54, 36, 1);
  fitText($("swap-description"), description ?? "", 25, 16, 3);
  $("swap-author").textContent = author ? `作: ${author}` : "";
  $("swap-controls").replaceChildren(
    ...controls.map(({ icon, text }) => {
      const image = make("img", "");
      image.src = controlIconUrl(icon);
      image.alt = CONTROL_NAMES[icon];
      const row = make("li", "");
      row.append(image, text);
      return row;
    }),
  );
  $("swap-stars").style.setProperty("--total", String(state.games.length * 3));
  fillStars($("swap-stars"), sumStars(state.results), state.games.length * 3);
  $("swap-start").textContent = "スペース でスタート";
  show("swap");
  sound("powerup");
  prepare(ref);
}

/** 準備画面の裏で、作品を読み込んでおく */
function prepare(ref: string) {
  removeFrame();
  const play: Play = {
    title: works[ref]?.title || ref,
    author: works[ref]?.author || "",
    timeLimit: 0,
    pressed: false,
    ready: false,
    failed: false,
    started: false,
    recorded: false,
    limitSec: LOAD_TIMEOUT_SEC,
    elapsed: 0,
    silence: 0,
    lastTick: Date.now(),
  };
  state.play = play;
  const load = () => {
    if (!isActive(play)) return;
    play.elapsed = 0;
    loadBundle(ref, (bundle) => {
      if (!isActive(play)) return;
      if (bundle && engineCode) return openFrame(play, bundle);
      console.warn("作品を読み込めませんでした:", ref);
      fail(play, 0);
    });
  };
  setTimeout(load, Math.max(0, state.freshAt - Date.now()));
}

/** まだこの作品を準備しているか、遊んでいるか（待機画面に戻った・スキップした・結果が出たあとは false） */
const isActive = (play: Play) =>
  state.play === play && (state.screen === "swap" || state.screen === "play") && !play.recorded;

/** スペースが押されていて、準備もできていれば始める */
function startGame(play: Play) {
  if (!play.pressed || !isActive(play)) return;
  if (play.failed) {
    $("swap-start").textContent = "このゲームは動かないので、とばします";
    finishGame(play, skipped(play), RESULT_WAIT_MS);
  } else if (!play.ready || !frame) {
    $("swap-start").textContent = "準備しています…";
  } else {
    play.elapsed = 0;
    play.limitSec = play.timeLimit + EXTRA_SEC;
    show("play");
    const el = frame;
    el.inert = false;
    // Firefox では、スペースが押された処理の中で移すと、ゲームにキーが届かない。処理が終わってから移す
    setTimeout(() => el.focus());
    const message: StartMessage = { source: "gg-festival", type: "start" };
    el.contentWindow!.postMessage(message, "*");
  }
}

/** 動かない作品を飛ばす。準備画面では、急に次の人の番にならないよう、スペースが押されてから飛ばす */
function fail(play: Play, waitMs: number) {
  if (!isActive(play)) return;
  if (state.screen === "play") {
    finishGame(play, skipped(play), waitMs);
  } else if (!play.failed) {
    play.failed = true;
    removeFrame();
    startGame(play);
  }
}

function openFrame(play: Play, bundle: FestivalBundle) {
  const el = make("iframe");
  frame = el;
  el.id = "frame";
  el.title = "game";
  el.inert = true; // 始まるまで、キーボードの入力はこの画面で受ける
  // 作品のコードが制作ページの保存データ（下書き・学籍番号）に触れないよう、sandbox の中で動かす。
  // 別オリジン扱いになるので、作品が無限ループで固まっても、この画面（自動スキップの見張り）は止まらない。
  el.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
  el.setAttribute("allow", "autoplay *; gamepad *");
  const retry = setTimeout(() => {
    if (frame !== el) return;
    console.warn("枠が開かないので作り直します:", play.title);
    removeFrame();
    setTimeout(() => {
      if (isActive(play)) openFrame(play, bundle);
    }, AFTER_HANG_MS);
  }, FRAME_LOAD_MS);
  el.onload = () => {
    clearTimeout(retry);
    if (frame !== el) return;
    const message: RunMessage = {
      ...bundle,
      source: "gg-festival",
      engine: engineCode,
      font: window.__ggFont,
    };
    el.contentWindow!.postMessage(message, "*");
  };
  el.srcdoc = RUNNER_HTML;
  document.body.append(el);
}

// 見張り: 読み込めない・固まった・終わらない作品を飛ばす。
// 画面が隠れているあいだと、PCのスリープなどでこの画面も止まっていたあいだは数えない（ブラウザが作品も止めるため）
setInterval(() => {
  const { play } = state;
  if (!play || !isActive(play) || play.failed) return;
  const now = Date.now();
  const sec = (now - play.lastTick) / 1000;
  play.lastTick = now;
  if (document.hidden || sec > 3) {
    play.silence = 0;
    return;
  }
  play.elapsed += sec;
  play.silence += sec;
  const silenceLimit = play.started ? SILENCE_LIMIT_SEC : START_SILENCE_LIMIT_SEC;
  if (play.elapsed > play.limitSec || (play.ready && play.silence > silenceLimit)) {
    console.warn("作品が止まったのでスキップします:", play.title);
    state.freshAt = now + AFTER_HANG_MS;
    fail(play, 0);
  }
}, 500);

const skipped = ({ title, author }: Play): Result => ({ title, author, stars: 0, skipped: true });

/** 作品の結果を1回だけ記録し、waitMs のあとに次へ進む */
function finishGame(play: Play, result: Result, waitMs: number) {
  if (!isActive(play)) return;
  play.recorded = true;
  state.results.push(result);
  clearTimers();
  state.advanceTimer = setTimeout(next, waitMs);
}

function next() {
  clearTimers();
  state.index += 1;
  if (state.index >= state.games.length) showFinal();
  else showSwap();
}

// ---------- 最終結果 ----------
function showFinal() {
  clearTimers();
  $("final-table").replaceChildren(
    ...state.results.map((r, i) => {
      const many = state.players > 1;
      const badge = make("span", "badge", String(many ? playerOf(i) : i + 1));
      if (many) badge.dataset.player = String(playerOf(i));
      const number = make("td");
      number.append(badge);
      const stars = make("td", r.skipped ? "" : "stars", r.skipped ? "スキップ" : "");
      if (!r.skipped) fillStars(stars, r.stars, 3);
      const tr = make("tr", "waiting");
      tr.append(number, make("td", "", r.title + (r.author ? `（作: ${r.author}）` : "")), stars);
      return tr;
    }),
  );
  state.finalDoneAt = 0;
  state.lastInput = Date.now();
  $("final").classList.remove("done");
  showTotal();
  show("final");
  state.advanceTimer = setTimeout(revealFinal, REVEAL_MS);
}

/** 最終結果のうち、まだ出していない行 */
const waitingRows = () => document.querySelectorAll("#final-table tr.waiting");

/** 最終結果を1本ずつ出し、チームの星に足していく。all なら、残りを全部すぐに出す */
function revealFinal(all = false) {
  clearTimers();
  const waiting = [...waitingRows()];
  const count = all ? waiting.length : 1;
  for (const row of waiting.slice(0, count)) row.classList.remove("waiting");
  showTotal();
  if (count < waiting.length) {
    sound("coin");
    state.advanceTimer = setTimeout(revealFinal, REVEAL_MS);
    return;
  }
  state.finalDoneAt = Date.now();
  $("final").classList.add("done");
  sound("clear");
}

/** 出し終わった作品の星の合計 */
function showTotal() {
  const shown = state.results.slice(0, state.results.length - waitingRows().length);
  $("final-stars").textContent = `${sumStars(shown)} / ${state.results.length * 3}`;
}

// ---------- 作品（iframe）からの連絡 ----------
// 作品のコードも同じ形の連絡を送れるので、値は信用せず、範囲に収めてから使う
window.addEventListener("message", (e: MessageEvent<FestivalMessage | undefined>) => {
  const msg = e.data;
  if (msg?.source !== "gg" || !frame || e.source !== frame.contentWindow) return;
  const { play } = state;
  if (!play) return;
  play.silence = 0; // どの連絡も「動いている」合図になる（alive は1秒ごとに届く）
  if (msg.type === "alive") {
    play.started = true;
  } else if (msg.type === "ready") {
    if (play.ready) return;
    play.ready = true;
    play.title = String(msg.title);
    play.author = String(msg.author);
    play.limitSec = Infinity; // スペースが押されるまでは、いくらでも待つ
    play.timeLimit = Math.max(5, Math.min(90, Number(msg.timeLimit) || 90));
    startGame(play);
  } else if (msg.type === "result" && state.screen === "play") {
    const stars = Math.max(0, Math.min(3, Number(msg.stars) || 0));
    finishGame(play, { title: play.title, author: play.author, stars }, RESULT_WAIT_MS);
  } else if (msg.type === "error") {
    console.warn("作品でエラー:", play.title, msg.message);
    fail(play, RESULT_WAIT_MS);
  } else if (msg.type === "admin") {
    admin(msg.action);
  }
});

function admin(action: "skip" | "lobby") {
  const { play } = state;
  if (action === "lobby") {
    toLobby();
  } else if (play && (state.screen === "play" || (state.screen === "swap" && play.pressed))) {
    // もう結果が出ているときは、数え直さずに次へ進むだけ
    if (play.recorded) next();
    else finishGame(play, skipped(play), 0);
  }
}

// ---------- キーボード ----------
window.addEventListener("keydown", (e) => {
  state.lastInput = Date.now();
  if (e.ctrlKey && e.shiftKey && e.code === "KeyS") return admin("skip");
  if (e.ctrlKey && e.shiftKey && e.code === "KeyL") return admin("lobby");
  const isA = e.code === "Space";

  if (state.screen === "lobby") {
    const sets = config.sets.length;
    if (e.code === "ArrowUp" || e.code === "KeyW") {
      state.setIndex = (state.setIndex + sets - 1) % sets;
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      state.setIndex = (state.setIndex + 1) % sets;
    } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
      state.players = Math.max(1, state.players - 1);
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      state.players = Math.min(MAX_PLAYERS, state.players + 1);
    } else if (isA) {
      e.preventDefault();
      startSet();
      return;
    } else {
      return;
    }
    sound("click");
    renderLobby();
  } else if (state.screen === "swap" && isA) {
    e.preventDefault();
    const { play } = state;
    if (!play || play.pressed) return;
    sound("click");
    play.pressed = true;
    startGame(play);
  } else if (state.screen === "final" && isA) {
    if (!state.finalDoneAt) revealFinal(true);
    else if (Date.now() - state.finalDoneAt > FINAL_GUARD_MS) toLobby();
  }
});

// 放置されたら待機画面に戻す
setInterval(() => {
  if (state.screen !== "swap" && state.screen !== "final") return;
  if (Date.now() - state.lastInput > IDLE_TO_LOBBY_SEC * 1000) toLobby();
}, 5000);

renderWall();
renderLobby();
