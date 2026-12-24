// 制作ページ用: 目に見えない「当たり判定」と「重なり順」を見えるようにする
import type Phaser from "phaser";

import { type Area, areaBounds, outline } from "./hitbox";
import type { GGObject } from "./objects";
import { DIRECTIONS } from "./physics";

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

const SHAPE_NAMES = { box: "四角", circle: "円", capsule: "カプセル", none: "当たらない" };

/** 当たり判定を人が読める短い文にする（状態の書き出し用） */
export function describeArea(a: Area): string {
  if (a.shape === "none") return 'なし（hitbox: "none"）';
  if (a.shape === "circle") return `円 半径${Math.round(a.r)}`;
  return `${SHAPE_NAMES[a.shape]} ${Math.round(a.w)}×${Math.round(a.h)}`;
}

const SIDE_NAMES = { up: "上", down: "下", left: "左", right: "右" };

/** 物理の状態を人が読める短い文にする（物理の項目を書いていなければ空） */
function describePhysics(o: GGObject): string {
  const parts: string[] = [];
  if (o.solid) parts.push("壁（solid）");
  else if (o.blocked) parts.push(describeTouching(o));
  if (o.gravity !== 0) parts.push(`重力 ${o.gravity}`);
  if (o.bounce !== 0) parts.push(`はね返り ${o.bounce}`);
  if (o.drag !== 1) parts.push(`drag ${o.drag}`);
  if (o.spin !== 0) parts.push(`spin ${o.spin}`);
  if (o.maxSpeed !== Infinity) parts.push(`maxSpeed ${o.maxSpeed}`);
  return parts.join("・");
}

function describeTouching(o: GGObject): string {
  const sides = DIRECTIONS.filter((d) => o.contactsOn(d).length > 0).map((d) => SIDE_NAMES[d]);
  return `壁で止まる（blocked）・${sides.length ? `${sides.join("と")}が壁に触れている` : "壁に触れていない"}`;
}

/** 書き方のせいで、壁が思ったとおりに働かないときの注意 */
function physicsNotes(o: GGObject): string[] {
  const notes: string[] = [];
  if (o.bounce > 0 && !o.solid && !o.blocked) {
    notes.push(
      "bounce は、blocked の物が solid の壁に当たったときだけ効きます（この物にはどちらもありません）",
    );
  }
  if (!o.solid && !o.blocked) return notes;
  const a = o._area();
  if (a.shape === "none") {
    notes.push('hitbox が "none" なので、solid / blocked が効きません');
  } else if (a.shape !== "circle" && Math.abs(Math.sin(a.angle * 2)) > 0.01) {
    notes.push(
      "回した物は、壁の計算では回っていない外側の四角として扱われます（斜めの床は作れません）",
    );
  }
  if (o.solid && o.blocked)
    notes.push("solid と blocked の両方があるので、壁（solid）として扱います");
  return notes;
}

export class DebugView {
  private gfx: Phaser.GameObjects.Graphics;
  /** 「当たり判定だけ」のとき、見た目を隠す幕 */
  private curtain: Phaser.GameObjects.Rectangle;
  private labels: Phaser.GameObjects.Text[] = [];

  constructor(
    private scene: Phaser.Scene,
    depth: number,
  ) {
    this.curtain = scene.add
      .rectangle(0, 0, W, H, 0x111418, 1)
      .setOrigin(0, 0)
      .setDepth(depth - 0.5)
      .setVisible(false);
    this.gfx = scene.add.graphics().setDepth(depth);
  }

  draw(objects: GGObject[], only = false): void {
    this.gfx.clear();
    this.curtain.setVisible(only);
    for (const l of this.labels) l.setVisible(false);
    const now = performance.now();
    let i = 0;
    for (const o of objects) {
      if (!o.alive) continue;
      const a = o._area();
      if (a.shape === "none") continue;
      // 「当たり判定だけ」のときは、見えていない物（visible: false）の判定は薄くする
      const faint = only && (!o.visible || o.alpha < 0.05);
      const hot = now - o._hitAt < HIT_GLOW_MS;
      const color = hot ? 0xff1744 : 0x00e676;
      // 壁（solid）は太い線にする
      this.gfx.lineStyle(o.solid ? 6 : hot ? 4 : 2, color, faint ? 0.35 : 1);
      if (only) this.gfx.fillStyle(color, faint ? 0.08 : 0.3);
      this.shape(a, only);
      if (o.blocked && !o.solid) this.physics(o, a);
      const b = areaBounds(a);
      const name = o.kind === "emoji" ? `${o.text} ` : "";
      this.label(i++, b.left + 2, b.top + 2, `${name}L${o.layer}`, color);
    }
  }

  /** 壁で止まる物: 進む向き（青）と、触れている壁からの向き normal（黄） */
  private physics(o: GGObject, a: Area) {
    const speed = Math.hypot(o.vx, o.vy);
    if (speed > 1) {
      const length = Math.min(80, 20 + speed * 0.1);
      this.arrow(a.x, a.y, o.vx / speed, o.vy / speed, length, 0x40c4ff);
    }
    const b = areaBounds(a);
    for (const { normal } of o.contacts) {
      // 触れている側のはしから、物の中へ向けて描く
      const x = a.x - (normal.x * (b.right - b.left)) / 2;
      const y = a.y - (normal.y * (b.bottom - b.top)) / 2;
      this.arrow(x, y, normal.x, normal.y, 26, 0xffea00);
    }
  }

  private arrow(x: number, y: number, dx: number, dy: number, length: number, color: number) {
    const g = this.gfx;
    const ex = x + dx * length;
    const ey = y + dy * length;
    const head = 8;
    g.lineStyle(4, color, 1);
    g.lineBetween(x, y, ex, ey);
    g.lineBetween(ex, ey, ex - (dx + dy) * head, ey - (dy - dx) * head);
    g.lineBetween(ex, ey, ex - (dx - dy) * head, ey - (dy + dx) * head);
  }

  private shape(a: Area, fill: boolean) {
    const g = this.gfx;
    if (a.shape === "circle") {
      if (fill) g.fillCircle(a.x, a.y, a.r);
      g.strokeCircle(a.x, a.y, a.r);
      return;
    }
    // 四角・カプセルは、回転したあとの外形の点をつないで描く
    const pts = outline(a);
    if (pts.length === 0) return;
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
    g.closePath();
    if (fill) g.fillPath();
    g.strokePath();
  }

  clear(): void {
    this.gfx.clear();
    this.curtain.setVisible(false);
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
    /** 見えないわけのうち、わざとそうしている（非表示・画面の外で待つ）ことが少ないもの */
    const hidden: string[] = [];
    if (!o.visible) notes.push("visible が false なので表示されていません");
    else if (o.alpha < 0.05) notes.push("alpha がほぼ0なので見えません");
    if (b.right < 0 || b.left > W || b.bottom < 0 || b.top > H) notes.push("画面の外にいます");
    notes.push(...physicsNotes(o));
    if (o.w < 2 || o.h < 2) hidden.push("大きさがほぼ0です");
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
        hidden.push(
          `${cover._label()}（layer ${cover.layer}）の下に隠れています。手前に出すには layer を ${cover.layer + 1} 以上にするか、${cover._label()} を先に作ります`,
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
      vx: Math.round(o.vx),
      vy: Math.round(o.vy),
      hitbox: describeArea(o._area()),
      physics: describePhysics(o),
      layer: o.layer,
      visible: o.visible,
      alpha: Math.round(o.alpha * 100) / 100,
      notes: [...notes, ...hidden],
      hidden,
    };
  });
  return list;
}
