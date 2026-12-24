/**
 * GG エンジン（Gaming Gathering）
 *
 * Phaser を中に隠し、生徒には GG.defineGame() と、その中で受け取る g だけを見せる。
 * このファイルを IIFE としてビルドした gg-engine.js を <script> で読み込むと、
 * グローバル変数 GG が使えるようになる。
 */
import Phaser from "phaser";

import { controlItems, controlsProblem } from "../../shared/src/controls.ts";
import { titleLayout } from "../../shared/src/title-screen.ts";
import {
  decodeAudioAsset,
  getAudioContext,
  pauseAudio,
  resumeAudio,
  unlockAudioOnFirstInput,
} from "./audio";
import { recordPlay } from "./capture";
import { showErrorOverlay } from "./overlay";
import { sendPlayLog } from "./play-log";
import { runtime } from "./runtime";
import { clampTimeLimit, GGScene, HEADING_FONT, HEIGHT, WIDTH } from "./scene";
import { applyPadOptions, createTouchPad, PAD_PLACES, type PadOptions } from "./touch-pad";
import type { EngineMode, GameDefinition, StartMessage } from "./types";

const API_VERSION = 1;
const ENGINE_VERSION = "0.17.0";

// game.js の文法エラーなど、読み込み時のエラーを覚えておく
window.addEventListener("error", (e) => {
  runtime.loadErrors.push({
    message: e.message,
    line: e.lineno,
    filename: e.filename,
  });
});

function defineGame(def: GameDefinition) {
  runtime.defineCount += 1;
  runtime.definition = def;
  runtime.meta = { ...runtime.meta, ...def.meta };
}

function config(opts: {
  mode?: EngineMode;
  player?: number;
  debug?: boolean | "only";
  speed?: number;
  cover?: string;
  font?: string;
  record?: boolean;
  /** 遊んでいるあいだの出来事を残し、離れたか終わった瞬間に送る（制作ページ） */
  log?: boolean;
  touch?: boolean;
  pad?: Partial<PadOptions>;
}) {
  if (opts.mode) runtime.mode = opts.mode;
  // 起動テスト用。1〜4倍だけ受け付ける
  if (typeof opts.speed === "number" && opts.speed >= 1 && opts.speed <= 4)
    runtime.speed = opts.speed;
  if (typeof opts.debug === "boolean" || opts.debug === "only") runtime.debug = opts.debug;
  if (typeof opts.cover === "string" && opts.cover.startsWith("data:image/jpeg;base64,"))
    setCover(opts.cover);
  if (typeof opts.font === "string" && opts.font.startsWith("data:font/woff2;base64,"))
    runtime.fontUrl = opts.font;
  if (typeof opts.record === "boolean") runtime.record = opts.record;
  if (typeof opts.log === "boolean") runtime.log = opts.log;
  if (opts.touch) runtime.touch = { down: new Set(), pressed: new Set() };
  if (opts.pad) {
    if (opts.pad.place && PAD_PLACES.includes(opts.pad.place)) runtime.pad.place = opts.pad.place;
    if (typeof opts.pad.lock === "boolean") runtime.pad.lock = opts.pad.lock;
    if (booted && runtime.touch) applyPadOptions(runtime.pad);
  }
}

/** assets.js から呼ばれる。{ 名前: "data:..." } の形で素材を登録する */
function addAssets(assets: Record<string, string>) {
  for (const [name, dataUrl] of Object.entries(assets)) {
    if (dataUrl.startsWith("data:image/")) {
      runtime.pendingAssets.push(
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            runtime.images.set(name, img);
            resolve();
          };
          img.onerror = () => {
            console.warn(`画像「${name}」を読み込めませんでした`);
            resolve();
          };
          img.src = dataUrl;
        }),
      );
    } else if (dataUrl.startsWith("data:audio/") || dataUrl.startsWith("data:video/ogg")) {
      runtime.pendingAssets.push(
        decodeAudioAsset(name, dataUrl).catch(() => {
          console.warn(`音「${name}」を読み込めませんでした`);
        }),
      );
    }
  }
}

/** 動かしたあとで新しいサムネイルが届いたら、タイトル画面を出し直す */
function setCover(url: string) {
  if (url === runtime.coverUrl) return;
  runtime.coverUrl = url;
  const def = runtime.definition;
  if (!booted || !def) return;
  titleReady = titleReady
    .then(loadCover)
    .then(() => loadTitle(def))
    .then(() => runtime.redrawTitle?.());
}

/** サムネイルを読み込む。読めなければ、サムネイルのない作品と同じにする */
function loadCover(): Promise<void> {
  return new Promise((resolve) => {
    if (!runtime.coverUrl) return resolve();
    const img = new Image();
    img.onload = () => {
      runtime.cover = img;
      resolve();
    };
    img.onerror = () => resolve();
    img.src = runtime.coverUrl;
  });
}

/** タイトル画面の配置を決めて、操作のアイコンと説明の絵を読み込む。サムネイルを読み込んだあとに呼ぶ */
function loadTitle(def: GameDefinition): Promise<void> {
  return new Promise((resolve) => {
    const { title, description = "" } = runtime.meta;
    const controls = controlItems(def.controls);
    const layout = titleLayout({
      title,
      description,
      controls,
      hasShot: Boolean(runtime.cover),
      touch: Boolean(runtime.touch),
    });
    const image = new Image();
    const done = () => {
      runtime.title = { layout, controls: image.naturalWidth ? image : null };
      resolve();
    };
    image.onload = done;
    image.onerror = done;
    image.src = layout.controls.url;
  });
}

/** 見出しの書体を読み込む。読めなければ、ふつうの太字になる */
async function loadFont(): Promise<void> {
  if (!runtime.fontUrl) return;
  try {
    // 太さを 700 として登録する。ブラウザが、太い書体をさらに太らせないように
    const font = new FontFace(HEADING_FONT, `url(${runtime.fontUrl})`, { weight: "700" });
    document.fonts.add(await font.load());
  } catch {
    console.warn("見出しの書体を読み込めませんでした");
  }
}

function validate(def: GameDefinition | null): string[] {
  if (!def) return [];
  const problems: string[] = [];
  if (def.api !== API_VERSION) {
    problems.push(`api: ${API_VERSION} を書いてください（今は ${String(def.api)}）`);
  }
  if (!def.meta?.title || typeof def.meta.title !== "string") {
    problems.push("meta の title（タイトル）がありません");
  }
  if (!def.meta?.author || typeof def.meta.author !== "string") {
    problems.push("meta の author（作者のメンバーID）がありません");
  }
  if (def.setup !== undefined && typeof def.setup !== "function") {
    problems.push("setup は関数にしてください");
  }
  if (def.update !== undefined && typeof def.update !== "function") {
    problems.push("update は関数にしてください");
  }
  const problem = controlsProblem(def.controls);
  if (problem) problems.push(problem);
  return problems;
}

function reportBootError(title: string, message: string, line?: number) {
  runtime.post({
    source: "gg",
    type: "error",
    title: runtime.meta.title,
    author: runtime.meta.author,
    message,
    line,
    code: 400,
  });
  if (runtime.mode === "festival") {
    document.body.textContent = "エラーのためスキップします";
    return;
  }
  showErrorOverlay({ title, message, line }, 400);
}

let booted = false;
/** タイトル画面の絵の用意。順番が入れかわらないように、つないでいく */
let titleReady = Promise.resolve();

async function boot() {
  if (booted) return;
  booted = true;

  const def = runtime.definition;
  if (!def) {
    // エンジン自身と assets.js のエラーは除く（制作ページでは game.js を埋め込みで実行する）
    const gameError = runtime.loadErrors.find(
      (e) => !e.filename || !/gg-engine\.js|assets\.js/.test(e.filename),
    );
    if (gameError && gameError.message && gameError.message !== "Script error.") {
      reportBootError(
        "game.js を読み込めませんでした",
        gameError.message,
        gameError.line || undefined,
      );
    } else {
      reportBootError(
        "game.js を読み込めませんでした",
        "GG.defineGame(...) を読み込めませんでした。\n" +
          "多くの場合、次のどれかが原因です。\n" +
          "・game.js に文法エラーがある（カッコ・カンマ・引用符の抜けなど）\n" +
          "・AIの出力を最後（}); の行）までコピーできていない\n" +
          "・GG.defineGame({ ... }); の形になっていない",
      );
    }
    return;
  }
  if (runtime.defineCount > 1) {
    console.warn("GG.defineGame が2回以上呼ばれています。最後のものを使います。");
  }

  const problems = validate(def);
  if (problems.length > 0) {
    reportBootError("game.js の書き方に足りないところがあります", problems.join("\n"));
    return;
  }

  getAudioContext();
  unlockAudioOnFirstInput();
  titleReady = loadCover().then(() => loadTitle(def));
  await Promise.all([...runtime.pendingAssets, titleReady, loadFont()]);

  if (runtime.mode === "festival") {
    // 準備画面でスペースが押されたら、親ページから届く
    window.addEventListener("message", (e: MessageEvent<StartMessage | undefined>) => {
      if (e.source !== parent || e.data?.source !== "gg-festival" || e.data.type !== "start")
        return;
      resumeAudio();
      runtime.startRequested = true;
    });
    // 管理者用の隠しキー（iframeにフォーカスがあっても親へ伝える）
    window.addEventListener("keydown", (e) => {
      if (!e.ctrlKey || !e.shiftKey) return;
      if (e.code === "KeyS") runtime.post({ source: "gg", type: "admin", action: "skip" });
      if (e.code === "KeyL") runtime.post({ source: "gg", type: "admin", action: "lobby" });
    });
  }

  let root = document.getElementById("gg-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "gg-root";
    document.body.append(root);
  }

  // ゲームの画面の大きさが決まるように、先に置く
  if (runtime.touch) createTouchPad(root, controlItems(def.controls), runtime.touch, runtime.pad);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: root,
    width: WIDTH,
    height: HEIGHT,
    backgroundColor: "#000000",
    banner: false,
    // 文化祭では準備画面の裏で読み込むので、親ページからキーボードの入力を取らない
    autoFocus: runtime.mode === "studio",
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    // スティックやボタンへのタッチを、ゲームの画面へのタッチとして数えない
    input: { windowEvents: !runtime.touch },
    scene: [GGScene],
  });
  const closed = recordPlay(game);
  const playLog = runtime.log ? sendPlayLog() : null;
  runtime.playEnded = playLog?.ended ?? null;
  runtime.pause = (on) => {
    if (on) {
      closed();
      playLog?.leave();
      (game.scene.getScene("gg") as GGScene | null)?.skipPause();
      game.pause();
    } else {
      game.resume();
      playLog?.back();
    }
    pauseAudio(on);
  };

  // 親ページ（制作ページ・文化祭プレイヤー）へ準備完了を知らせる
  runtime.post({
    source: "gg",
    type: "ready",
    title: def.meta.title,
    author: def.meta.author,
    timeLimit: clampTimeLimit(def.timeLimit),
  });
  if (runtime.mode === "festival") {
    setInterval(() => runtime.post({ source: "gg", type: "alive" }), 1000);
  }
}

const GG = {
  version: ENGINE_VERSION,
  api: API_VERSION,
  defineGame,
  addAssets,
  config,
  boot,
  /** 制作ページ用: 画面にある物の一覧（ゲームが始まる前は null） */
  snapshot: () => runtime.snapshot?.() ?? null,
  /** 制作ページ用: 止める（true）・続ける（false）。止めているあいだも snapshot と shot は使える */
  pause: (on: boolean) => runtime.pause?.(on),
  /** 制作ページ用: 今の場面をサムネイルの大きさで撮る（遊んでいる途中でなければ null） */
  shot: () => runtime.takeShot?.()?.toDataURL("image/jpeg", 0.85) ?? null,
};

(window as unknown as { GG: typeof GG }).GG = GG;
