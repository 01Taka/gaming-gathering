// 文化祭プレイヤー: 選んだセットの作品を順番に流し、作品の切れ目でプレイヤーを交代する
import { playBuiltin } from "../../packages/engine/src/builtin-sounds.js";
import type { FestivalMessage } from "../../packages/engine/src/types.ts";
import { controlIconUrl } from "../../packages/shared/src/control-icons.ts";
import { CONTROL_NAMES } from "../../packages/shared/src/controls.ts";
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
const EXTRA_SEC = 30; // 制限時間のほかに待つ時間（タイトル・カウントダウン・結果画面と、遅いPCの分）
const RESULT_WAIT_MS = 2800;
const IDLE_TO_LOBBY_SEC = 90;
const REVEAL_MS = 600; // 最終結果で、1本ずつ星を出す間
const FINAL_GUARD_MS = 1500; // 結果が出そろった直後の連打で、待機画面に戻らないように

type Screen = "lobby" | "swap" | "play" | "final";

type Result = { title: string; author: string; stars: number; skipped?: boolean };

/** 遊んでいる作品の見張り（作品ごとに作り直す） */
type Play = {
  title: string;
  author: string;
  ready: boolean;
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
  if (name !== "play") removeFrame();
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

// ---------- 交代画面 ----------
/** i 本目（0から）を遊ぶ人の番号（1から） */
const playerOf = (i: number) => (i % state.players) + 1;

function showSwap() {
  clearTimers();
  state.lastInput = Date.now();
  const ref = state.games[state.index];
  const { title, author, controls } = works[ref] ?? { title: "", author: "", controls: [] };
  const many = state.players > 1;
  const player = many ? String(playerOf(state.index)) : "";
  $("swap").dataset.player = player;
  $("swap-progress").textContent = `${state.index + 1} / ${state.games.length} 本目`;
  $("swap-number").textContent = player;
  $("swap-turn").textContent = many ? `プレイヤー${player}の番！` : "次のゲーム！";
  $("swap-hint").textContent = many && state.index > 0 ? "キーボードを交代してね" : "";
  fillCover($("swap-cover"), ref);
  $("swap-title").textContent = title;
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
  fillStars($("swap-stars"), sumStars(state.results), state.games.length * 3);
  show("swap");
  sound("powerup");
}

// ---------- プレイ ----------
function startGame() {
  clearTimers();
  const wait = state.freshAt - Date.now();
  if (wait > 0) {
    $("swap-hint").textContent = "準備しています…";
    state.advanceTimer = setTimeout(startGame, wait);
    return;
  }
  show("play");
  removeFrame();
  const ref = state.games[state.index];
  const play: Play = {
    title: works[ref]?.title || ref,
    author: works[ref]?.author || "",
    ready: false,
    started: false,
    recorded: false,
    limitSec: LOAD_TIMEOUT_SEC,
    elapsed: 0,
    silence: 0,
    lastTick: Date.now(),
  };
  state.play = play;
  loadBundle(ref, (bundle) => {
    if (!isPlaying(play)) return;
    if (!bundle || !engineCode) {
      console.warn("作品を読み込めませんでした:", ref);
      finishGame(play, skipped(play), 0);
      return;
    }
    openFrame(play, bundle);
  });
}

/** まだこの作品を遊んでいるか（待機画面に戻った・スキップした・結果が出たあとは false） */
const isPlaying = (play: Play) => state.play === play && state.screen === "play" && !play.recorded;

function openFrame(play: Play, bundle: FestivalBundle) {
  const el = make("iframe");
  frame = el;
  el.id = "frame";
  el.title = "game";
  // 作品のコードが制作ページの保存データ（下書き・学籍番号）に触れないよう、sandbox の中で動かす。
  // 別オリジン扱いになるので、作品が無限ループで固まっても、この画面（自動スキップの見張り）は止まらない。
  el.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
  el.setAttribute("allow", "autoplay *; gamepad *");
  const retry = setTimeout(() => {
    if (frame !== el) return;
    console.warn("枠が開かないので作り直します:", play.title);
    removeFrame();
    setTimeout(() => {
      if (isPlaying(play)) openFrame(play, bundle);
    }, AFTER_HANG_MS);
  }, FRAME_LOAD_MS);
  el.onload = () => {
    clearTimeout(retry);
    if (frame !== el) return;
    el.focus();
    const message: RunMessage = {
      ...bundle,
      source: "gg-festival",
      engine: engineCode,
      font: window.__ggFont,
      player: playerOf(state.index),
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
  if (!play || !isPlaying(play)) return;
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
    finishGame(play, skipped(play), 0);
  }
}, 500);

const skipped = ({ title, author }: Play): Result => ({ title, author, stars: 0, skipped: true });

/** 作品の結果を1回だけ記録し、waitMs のあとに次へ進む */
function finishGame(play: Play, result: Result, waitMs: number) {
  if (!isPlaying(play)) return;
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
    play.elapsed = 0;
    play.limitSec = Math.max(5, Math.min(90, Number(msg.timeLimit) || 90)) + EXTRA_SEC;
  } else if (msg.type === "result") {
    const stars = Math.max(0, Math.min(3, Number(msg.stars) || 0));
    finishGame(play, { title: play.title, author: play.author, stars }, RESULT_WAIT_MS);
  } else if (msg.type === "error") {
    console.warn("作品でエラー:", play.title, msg.message);
    finishGame(play, skipped(play), RESULT_WAIT_MS);
  } else if (msg.type === "admin") {
    admin(msg.action);
  }
});

function admin(action: "skip" | "lobby") {
  const { play } = state;
  if (action === "lobby") {
    toLobby();
  } else if (action === "skip" && state.screen === "play" && play) {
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
    sound("start");
    startGame();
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
