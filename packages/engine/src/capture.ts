// サムネイルを撮る（制作ページ）: 遊び終わるたびに0.5秒前の場面を、途中で閉じたらそのときの場面を、親ページに送る。
// いつ終わるかは前もって分からないので、短い間隔で小さな絵を描いておき、終わったときに0.5秒前のものを選ぶ。
import type Phaser from "phaser";

import { runtime } from "./runtime";
import type { GGScene } from "./scene";

/** 終わる何秒前の場面にするか */
const BEFORE_SEC = 0.5;
/** 絵を描いておく間隔（秒） */
const KEEP_EVERY_SEC = 0.25;
/** 人が遊んだとき、これより短ければ撮らない（秒）。サムネイルがまだない作品だけは、短くても撮る */
const MIN_PLAY_SEC = 3;
/** 描いておいた絵（古い順）。0.5秒前までが分かる分だけ残し、古い絵は次の絵に使い回す */
class Shots {
  private kept: { at: number; canvas: HTMLCanvasElement }[] = [];
  private spare: HTMLCanvasElement[] = [];

  /** 間隔があいていれば、今の場面を描いておく */
  keep(elapsed: number) {
    const last = this.kept.at(-1);
    if (last && elapsed - last.at < KEEP_EVERY_SEC - 0.001) return;
    if (this.kept.length > BEFORE_SEC / KEEP_EVERY_SEC + 1)
      this.spare.push(this.kept.shift()!.canvas);
    const canvas = runtime.takeShot?.(this.spare.pop());
    if (canvas) this.kept.push({ at: elapsed, canvas });
  }

  /** end 秒で終わったときの1枚（data URL） */
  pick(end: number): string {
    // ちょうどの絵がなければ、それより前でいちばん近いもの。すぐ終わった作品では、いちばん古いもの
    const shot = this.kept.filter((k) => k.at <= end - BEFORE_SEC + 0.001).at(-1) ?? this.kept[0];
    return shot?.canvas.toDataURL("image/jpeg", 0.85) ?? "";
  }

  clear() {
    this.spare.push(...this.kept.splice(0).map((k) => k.canvas));
  }
}

/** 人が遊んでいるあいだ絵を残し、遊び終わったら送る。runtime.record がオフのあいだは何もしない */
export function recordPlay(game: Phaser.Game) {
  const shots = new Shots();
  let playing = false;
  /** 途中で閉じて、前に撮った時刻（ゲームの時間） */
  let closedAt = 0;
  const send = (image: string) => runtime.post({ source: "gg", type: "played", image });
  const longEnough = (sec: number) => sec >= MIN_PLAY_SEC || !runtime.cover;
  // 前のコマを描き終えて、次のコマを進める前。当たり判定の枠は、このあと描き直される
  game.events.on("prestep", () => {
    const scene = game.scene.getScene("gg") as GGScene | null;
    if (!scene?.sys.isActive()) return;
    const { phase, elapsed } = scene.progress();
    if (phase === "play" && runtime.record) {
      playing = true;
      shots.keep(elapsed);
    } else if (playing) {
      playing = false;
      if (phase === "ending" && longEnough(elapsed)) send(shots.pick(elapsed));
      shots.clear();
      closedAt = 0;
    }
  });

  /** 途中で閉じた。続きを少しだけ遊んでまた閉じたときに、似た絵を増やさない */
  return function closed() {
    const { phase, elapsed } = (game.scene.getScene("gg") as GGScene | null)?.progress() ?? {};
    if (phase !== "play" || !runtime.record || !longEnough(elapsed! - closedAt)) return;
    const canvas = runtime.takeShot?.();
    if (!canvas) return;
    closedAt = elapsed!;
    send(canvas.toDataURL("image/jpeg", 0.85));
  };
}
