// 表紙の候補を撮る: 見えないところで自動で遊び、場面を3枚撮って親ページに送る。
// 重くしないため、ふだんは計算だけ（headlessStep）を進め、絵を描くのは撮るときだけにする。
import type Phaser from "phaser";

import { kindOfButton } from "./controls";
import { runtime } from "./runtime";
import type { GGScene } from "./scene";
import { BUTTON_NAMES } from "./types";

const SHOTS = 3;
/** 1回に進めるゲームの時間（ミリ秒）と、進める間隔 */
const STEP_MS = 50;
const TICK_MS = 33;
/** 長い作品でも、はじめの15秒までで撮る */
const PLAY_SEC = 15;
/** すぐ終わる作品を、はじめからやり直す回数の上限 */
const MAX_RUNS = 6;
/** 押すボタンを変える間隔（コマ数） */
const CHANGE_EVERY = 8;

const pick = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

export function startCapture(game: Phaser.Game) {
  let timer = 0;
  let time = 0;
  let steps = 0;
  let runs = 1;
  let shots = 0;
  let marks: number[] | null = null;
  let restarting = false;

  const finish = () => {
    clearInterval(timer);
    runtime.post({ source: "gg", type: "shots-done" });
  };

  const tick = () => {
    time += STEP_MS;
    game.headlessStep(time, STEP_MS);
    const scene = game.scene.getScene("gg") as GGScene | null;
    if (!scene?.sys.isActive()) return;
    const { phase, elapsed, timeLimit, allowed, points } = scene.progress();
    if (phase === "error") return finish();

    if (phase === "ending" || phase === "result") {
      if (restarting) return;
      if (runs++ >= MAX_RUNS) return finish();
      // 終わった画面は撮らない。今回続いた時間の中で、残りの枚数を撮る
      const left = SHOTS - shots;
      marks = Array.from({ length: left }, (_, i) => elapsed * (0.3 + (0.5 * i) / left));
      restarting = true;
      runtime.skipTitleOnce = true;
      scene.scene.restart();
      return;
    }
    restarting = false;
    if (phase !== "play") return;

    if (steps++ % CHANGE_EVERY === 0) {
      // 1枚目までは何も押さず、そのあともときどき休む（待つのが大事な作品では、押すと失敗ばかり写るので）
      const rest = !shots || Math.random() < 0.3;
      const button = pick(BUTTON_NAMES.filter((n) => allowed.has(kindOfButton(n))));
      const at = pick(points) ?? { x: 640, y: 360 };
      runtime.pilot = { down: new Set(button && !rest ? [button] : []), ...at, mouse: !rest };
    } else if (runtime.pilot && steps % CHANGE_EVERY === CHANGE_EVERY - 1) {
      // 押しっぱなしにならないよう、いったん離す
      runtime.pilot = { ...runtime.pilot, down: new Set(), mouse: false };
    }

    marks ??= [0.2, 0.45, 0.7].map((r) => r * Math.min(timeLimit, PLAY_SEC));
    if (elapsed < marks[0]) return;
    marks.shift();
    const image = runtime.takeShot?.();
    if (image) runtime.post({ source: "gg", type: "shot", image });
    if (++shots >= SHOTS) finish();
  };

  runtime.pilot = { down: new Set(), x: 640, y: 360, mouse: false };
  game.events.once("ready", () => {
    // Phaser が最初の準備を終えてから、ふつうの描画を止めて自分で進める
    setTimeout(() => {
      game.loop.stop();
      time = performance.now();
      timer = window.setInterval(tick, TICK_MS);
    }, 100);
  });
}
