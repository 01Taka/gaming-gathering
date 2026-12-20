// 制作ページ用: 目に見えない「当たり判定」と「重なり順」を見えるようにする
import type Phaser from "phaser";

import type { GGObject } from "./objects";

const W = 1280;
const H = 720;
const HIT_GLOW_MS = 250;

interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function boundsOf(o: GGObject): Bounds {
  return {
    left: o.x - o.w / 2,
    right: o.x + o.w / 2,
    top: o.y - o.h / 2,
    bottom: o.y + o.h / 2,
  };
}

/** a が b より手前に描かれているか（layer が同じなら後から作ったほうが手前） */
function isAbove(scene: Phaser.Scene, a: GGObject, b: GGObject): boolean {
  const sa = a._shape();
  const sb = b._shape();
  if (sa.depth !== sb.depth) return sa.depth > sb.depth;
  return scene.children.getIndex(sa) > scene.children.getIndex(sb);
}

export class DebugView {
  private gfx: Phaser.GameObjects.Graphics;
  private labels: Phaser.GameObjects.Text[] = [];

  constructor(
    private scene: Phaser.Scene,
    depth: number,
  ) {
    this.gfx = scene.add.graphics().setDepth(depth);
  }

  draw(objects: GGObject[]): void {
    this.gfx.clear();
    for (const l of this.labels) l.setVisible(false);
    const now = performance.now();
    let i = 0;
    for (const o of objects) {
      if (!o.alive) continue;
      const hot = now - o._hitAt < HIT_GLOW_MS;
      const color = hot ? 0xff1744 : 0x00e676;
      this.gfx.lineStyle(hot ? 4 : 2, color, 1);
      if (o.kind === "circle") this.gfx.strokeCircle(o.x, o.y, o.r);
      else this.gfx.strokeRect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h);
      this.label(i++, o.x - o.w / 2 + 2, o.y - o.h / 2 + 2, `L${o.layer}`, color);
    }
  }

  clear(): void {
    this.gfx.clear();
    for (const l of this.labels) l.setVisible(false);
  }

  private label(i: number, x: number, y: number, text: string, color: number) {
    if (i >= 150) return;
    let t = this.labels[i];
    if (!t) {
      t = this.scene.add
        .text(0, 0, "", {
          fontFamily: "sans-serif",
          fontSize: "14px",
          backgroundColor: "#000000aa",
        })
        .setDepth(this.gfx.depth + 1);
      this.labels[i] = t;
    }
    t.setPosition(x, y)
      .setText(text)
      .setColor(`#${color.toString(16).padStart(6, "0")}`)
      .setVisible(true);
  }
}

/** 画面にある物の一覧と、自動で気づいた注意を作る */
export function describeObjects(scene: Phaser.Scene, objects: GGObject[]) {
  const alive = objects.filter((o) => o.alive);
  const number = new Map(alive.map((o, i) => [o, i + 1]));
  const list = alive.map((o) => {
    const b = boundsOf(o);
    const notes: string[] = [];
    if (!o.visible) notes.push("visible が false なので表示されていません");
    else if (o.alpha < 0.05) notes.push("alpha がほぼ0なので見えません");
    if (b.right < 0 || b.left > W || b.bottom < 0 || b.top > H) notes.push("画面の外にいます");
    if (o.w < 2 || o.h < 2) notes.push("大きさがほぼ0です");
    if (o.visible && o.alpha >= 0.05) {
      const cover = alive.find((c) => {
        if (c === o || !c.visible || c.alpha < 0.9) return false;
        if (c.kind !== "box" && c.kind !== "image") return false;
        const cb = boundsOf(c);
        const inside =
          cb.left <= b.left && cb.right >= b.right && cb.top <= b.top && cb.bottom >= b.bottom;
        return inside && isAbove(scene, c, o);
      });
      if (cover) {
        notes.push(
          `#${number.get(cover)} ${cover._label()}（layer ${cover.layer}）の下に隠れています。手前に出すには layer を ${cover.layer + 1} 以上にするか、${cover._label()} を先に作ります`,
        );
      }
    }
    return {
      no: number.get(o)!,
      label: o._label(),
      x: Math.round(o.x),
      y: Math.round(o.y),
      w: Math.round(o.w),
      h: Math.round(o.h),
      layer: o.layer,
      visible: o.visible,
      alpha: Math.round(o.alpha * 100) / 100,
      notes,
    };
  });
  return list;
}
