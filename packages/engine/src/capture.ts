// サムネイルを撮る: 見えないところで適当に操作して（または何もせずに）遊び、終わる0.5秒前の場面を1枚だけ親ページに送る。
// いつ終わるかは前もって分からないので、短い間隔で小さな絵を描いておき、終わったときに0.5秒前のものを選ぶ。
import type Phaser from "phaser";

import { inputOfButton } from "./controls";
import { runtime } from "./runtime";
import type { GGScene } from "./scene";
import { BUTTON_NAMES } from "./types";

/** 1コマで進めるゲームの時間（ミリ秒）・1回に進めるコマ数・進める間隔（ミリ秒） */
const STEP_MS = 50;
const STEPS = 2;
const TICK_MS = 33;
/** 終わらない作品は、ここまで遊んで打ち切る（秒） */
const MAX_PLAY_SEC = 30;
/** 終わる何秒前の場面にするか */
const BEFORE_SEC = 0.5;
/** 絵を描いておく間隔（秒） */
const KEEP_EVERY_SEC = 0.25;
/** 押すボタンを変える間隔（コマ数） */
const CHANGE_EVERY = 8;

const pick = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

/** input が false なら、何も押さずに見ているだけにする */
export function startCapture(game: Phaser.Game, input: boolean) {
  let timer = 0;
  let time = 0;
  let steps = 0;
  /** 描いておいた絵（古い順）。0.5秒前までが分かる分だけ残す */
  const kept: { at: number; canvas: HTMLCanvasElement }[] = [];

  const finish = (end: number) => {
    clearInterval(timer);
    // ちょうどの絵がなければ、それより前でいちばん近いもの。すぐ終わった作品では、いちばん古いもの
    const shot = kept.filter((k) => k.at <= end - BEFORE_SEC + 0.001).at(-1) ?? kept[0];
    const image = shot?.canvas.toDataURL("image/jpeg", 0.85) ?? "";
    runtime.post({ source: "gg", type: "shot", image });
  };

  /** 1コマ進める。撮り終わったら true */
  const step = (): boolean => {
    time += STEP_MS;
    game.headlessStep(time, STEP_MS);
    const scene = game.scene.getScene("gg") as GGScene | null;
    if (!scene?.sys.isActive()) return false;
    const { phase, elapsed, allowed, points } = scene.progress();
    if (phase === "title" || phase === "countdown") return false;
    if (phase !== "play" || elapsed >= MAX_PLAY_SEC) {
      finish(elapsed);
      return true;
    }

    if (!input) {
      // 何も押さない
    } else if (steps++ % CHANGE_EVERY === 0) {
      const button = pick(BUTTON_NAMES.filter((n) => allowed.has(inputOfButton(n))));
      const at = pick(points) ?? { x: 640, y: 360 };
      runtime.pilot = { down: new Set(button ? [button] : []), ...at, mouse: true };
    } else if (runtime.pilot && steps % CHANGE_EVERY === CHANGE_EVERY - 1) {
      // 押しっぱなしにならないよう、いったん離す
      runtime.pilot = { ...runtime.pilot, down: new Set(), mouse: false };
    }

    const last = kept.at(-1);
    if (!last || elapsed - last.at >= KEEP_EVERY_SEC - 0.001) {
      const old = kept.length > BEFORE_SEC / KEEP_EVERY_SEC + 1 ? kept.shift() : undefined;
      const canvas = runtime.takeShot?.(old?.canvas);
      if (canvas) kept.push({ at: elapsed, canvas });
    }
    return false;
  };

  runtime.pilot = { down: new Set(), x: 640, y: 360, mouse: false };
  game.events.once("ready", () => {
    // Phaser が最初の準備を終えてから、ふつうの描画を止めて自分で進める
    setTimeout(() => {
      game.loop.stop();
      time = performance.now();
      timer = window.setInterval(() => {
        for (let i = 0; i < STEPS; i++) if (step()) return;
      }, TICK_MS);
    }, 100);
  });
}
