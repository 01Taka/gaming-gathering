import type Phaser from "phaser";

import { toColorNumber, toCssColor } from "./color";
import {
  type Area,
  areaOf,
  areasHit,
  type HitboxInput,
  type HitboxSpec,
  parseHitbox,
} from "./hitbox";
import { type Contact, contactsOn, type Direction, directionOf, isTouching } from "./physics";

export type ObjectKind = "box" | "circle" | "text" | "emoji" | "image";

type Shape =
  | Phaser.GameObjects.Rectangle
  | Phaser.GameObjects.Arc
  | Phaser.GameObjects.Text
  | Phaser.GameObjects.Image;

function numberOr(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/**
 * 生徒が触るゲームオブジェクト。Phaserのオブジェクトを包み、
 * x / y / vx / vy / w / h / color などの単純なプロパティだけを見せる。
 */
export class GGObject {
  readonly kind: ObjectKind;
  vx = 0;
  vy = 0;
  /** 自由に使えるメモ欄（例: obj.data.hp = 3） */
  data: Record<string, unknown> = {};
  /** エンジン内部用: 今触れている壁（物理が毎フレーム作り直す） */
  _contacts: Contact<GGObject>[] = [];
  private _solid = false;
  private _blocked = false;
  private _gravity = 0;
  private _bounce = 0;
  private _drag = 1;
  private _spin = 0;
  private _maxSpeed = Infinity;
  private shape: Shape;
  private _alive = true;
  /** エンジン内部用: 最後に g.hit で当たった時刻（当たり判定の表示に使う） */
  _hitAt = -Infinity;
  private _color: string | number;
  private _hitbox: HitboxSpec;

  /** エンジン内部用: 画像の本体（画像でなければ null。サムネイルを撮るときに使う） */
  _image(): Phaser.GameObjects.Image | null {
    return this.kind === "image" ? (this.shape as Phaser.GameObjects.Image) : null;
  }

  constructor(kind: ObjectKind, shape: Shape, color: string | number) {
    this.kind = kind;
    this.shape = shape;
    this._color = color;
    this._hitbox = parseHitbox(undefined, kind === "circle" ? "circle" : "box");
  }

  /**
   * 当たり判定の形と大きさ。
   * 例: "circle" / 0.6（見た目の6割の四角）/ { shape: "capsule", size: 0.7 } / { shape: "box", w: 30, h: 40 }
   */
  get hitbox(): HitboxSpec {
    return { ...this._hitbox };
  }
  set hitbox(v: HitboxInput) {
    const defaultShape =
      typeof v === "number" ? this._hitbox.shape : this.kind === "circle" ? "circle" : "box";
    this._hitbox = parseHitbox(v, defaultShape);
  }

  /** エンジン内部用: 今の当たり判定の範囲（見た目の大きさ・scale に合わせて伸び縮みし、angle で回る） */
  _area(): Area {
    return areaOf(this._hitbox, this.x, this.y, this.w, this.h, this.shape.angle);
  }

  /** 壁・床・足場。blocked の物はめり込めない */
  get solid(): boolean {
    return this._solid;
  }
  set solid(v: boolean) {
    this._solid = Boolean(v);
  }

  /** 壁（solid）で止まる */
  get blocked(): boolean {
    return this._blocked;
  }
  set blocked(v: boolean) {
    this._blocked = Boolean(v);
  }

  /** 下向きの重力（1秒あたりに vy が増える量）。マイナスなら上へ */
  get gravity(): number {
    return this._gravity;
  }
  set gravity(v: number) {
    this._gravity = numberOr(v, 0);
  }

  /** 壁に当たったときのはね返り（0 = 止まる、1 = 同じ速さで返る）。物と壁の大きいほうを使う */
  get bounce(): number {
    return this._bounce;
  }
  set bounce(v: number) {
    this._bounce = Math.max(0, Math.min(1, numberOr(v, 0)));
  }

  /** 空気の抵抗。1秒でこの割合まで速度が残る（1 = 抵抗なし） */
  get drag(): number {
    return this._drag;
  }
  set drag(v: number) {
    this._drag = Math.max(0, Math.min(1, numberOr(v, 1)));
  }

  /** 回転の速さ（1秒あたりの角度。プラスで時計回り） */
  get spin(): number {
    return this._spin;
  }
  set spin(v: number) {
    this._spin = numberOr(v, 0);
  }

  /** 速さの上限（書かなければ上限なし） */
  get maxSpeed(): number {
    return this._maxSpeed;
  }
  set maxSpeed(v: number) {
    this._maxSpeed = Math.max(0, numberOr(v, Infinity));
  }

  /** 触れている壁の一覧。normal は壁から自分へ向かう長さ1のベクトル */
  get contacts(): Contact<GGObject>[] {
    return this._contacts;
  }

  /** どの側で壁に触れているか（例: 床に立っていれば touching.down が true） */
  get touching(): Record<Direction, boolean> {
    const t = { up: false, down: false, left: false, right: false };
    for (const c of this._contacts) t[directionOf(c.normal)] = true;
    return t;
  }

  /** その側の接触だけを返す */
  contactsOn(direction: Direction): Contact<GGObject>[] {
    return contactsOn(this._contacts, direction);
  }

  get alive(): boolean {
    return this._alive;
  }

  get x(): number {
    return this.shape.x;
  }
  set x(v: number) {
    this.shape.x = v;
  }
  get y(): number {
    return this.shape.y;
  }
  set y(v: number) {
    this.shape.y = v;
  }

  get w(): number {
    if (this.kind === "box") {
      const r = this.shape as Phaser.GameObjects.Rectangle;
      return r.width * Math.abs(r.scaleX);
    }
    if (this.kind === "circle") {
      const c = this.shape as Phaser.GameObjects.Arc;
      return c.radius * 2 * Math.abs(c.scaleX);
    }
    // 左右反転（横の倍率がマイナス）でも大きさはプラスにする
    return Math.abs((this.shape as Phaser.GameObjects.Image).displayWidth);
  }
  set w(v: number) {
    if (this.kind === "box") {
      const r = this.shape as Phaser.GameObjects.Rectangle;
      r.setSize(v, r.height);
    } else if (this.kind === "circle") {
      (this.shape as Phaser.GameObjects.Arc).setRadius(v / 2);
    } else if (this.kind === "image") {
      const img = this.shape as Phaser.GameObjects.Image;
      img.setDisplaySize(v, img.displayHeight);
    }
  }

  get h(): number {
    if (this.kind === "box") {
      const r = this.shape as Phaser.GameObjects.Rectangle;
      return r.height * Math.abs(r.scaleY);
    }
    if (this.kind === "circle") return this.w;
    return Math.abs((this.shape as Phaser.GameObjects.Image).displayHeight);
  }
  set h(v: number) {
    if (this.kind === "box") {
      const r = this.shape as Phaser.GameObjects.Rectangle;
      r.setSize(r.width, v);
    } else if (this.kind === "circle") {
      (this.shape as Phaser.GameObjects.Arc).setRadius(v / 2);
    } else if (this.kind === "image") {
      const img = this.shape as Phaser.GameObjects.Image;
      img.setDisplaySize(img.displayWidth, v);
    }
  }

  /** 円の半径（circle 以外では w の半分） */
  get r(): number {
    return this.w / 2;
  }
  set r(v: number) {
    this.w = v * 2;
  }

  get color(): string | number {
    return this._color;
  }
  set color(v: string | number) {
    this._color = v;
    if (this.kind === "box" || this.kind === "circle") {
      (this.shape as Phaser.GameObjects.Rectangle).setFillStyle(toColorNumber(v));
    } else if (this.kind === "text") {
      (this.shape as Phaser.GameObjects.Text).setColor(toCssColor(v));
    } else if (this.kind === "image") {
      (this.shape as Phaser.GameObjects.Image).setTint(toColorNumber(v));
    }
  }

  get text(): string {
    if (this.kind === "text" || this.kind === "emoji") {
      return (this.shape as Phaser.GameObjects.Text).text;
    }
    return "";
  }
  set text(v: string | number) {
    if (this.kind === "text" || this.kind === "emoji") {
      (this.shape as Phaser.GameObjects.Text).setText(String(v));
    }
  }

  /** 回転（度） */
  get angle(): number {
    return this.shape.angle;
  }
  set angle(v: number) {
    this.shape.angle = v;
  }

  get scale(): number {
    return Math.abs(this.shape.scaleX);
  }
  set scale(v: number) {
    this.shape.setScale(v);
    this.applyTextFlip();
  }

  get alpha(): number {
    return this.shape.alpha;
  }
  set alpha(v: number) {
    this.shape.alpha = v;
  }

  get visible(): boolean {
    return this.shape.visible;
  }
  set visible(v: boolean) {
    this.shape.visible = v;
  }

  /** 重なり順（大きいほど手前） */
  get layer(): number {
    return this.shape.depth;
  }
  set layer(v: number) {
    this.shape.setDepth(v);
  }

  /** 左右反転（画像・絵文字向け） */
  get flip(): boolean {
    if (this.kind === "emoji" || this.kind === "text") return this._textFlip;
    return this.kind === "image" ? (this.shape as Phaser.GameObjects.Image).flipX : false;
  }
  set flip(v: boolean) {
    if (this.kind === "emoji" || this.kind === "text") {
      this._textFlip = Boolean(v);
      this.applyTextFlip();
    } else if (this.kind === "image") {
      (this.shape as Phaser.GameObjects.Image).setFlipX(v);
    }
  }

  /**
   * 文字・絵文字の左右反転は、横の倍率をマイナスにして行う。
   * Phaser の文字の flipX は高解像度（setResolution）のぶん反転の軸がずれ、見た目が当たり判定から横にずれるため。
   */
  private _textFlip = false;
  private applyTextFlip() {
    if (this.kind !== "emoji" && this.kind !== "text") return;
    const sx = Math.abs(this.shape.scaleX);
    this.shape.scaleX = this._textFlip ? -sx : sx;
  }

  /** エンジン内部用: Phaser のオブジェクト（デバッグ表示・状態の書き出しに使う） */
  _shape(): Shape {
    return this.shape;
  }

  /** エンジン内部用: 状態一覧に出す短い名前 */
  _label(): string {
    switch (this.kind) {
      case "emoji":
        return `絵文字 ${this.text}`;
      case "text":
        return `文字「${this.text.slice(0, 20)}」`;
      case "image":
        return `画像 ${(this.shape as Phaser.GameObjects.Image).texture.key}`;
      case "box":
        return `四角（${String(this._color)}）`;
      case "circle":
        return `円（${String(this._color)}）`;
    }
  }

  destroy(): void {
    if (!this._alive) return;
    this._alive = false;
    this._contacts = [];
    this.shape.destroy();
  }
}

/** 重なっているか、押し戻されて触れているか（押し戻すと重ならなくなるので、両方を見る） */
export function hit(a: GGObject, b: GGObject): boolean {
  if (!a || !b || !a.alive || !b.alive || a === b) return false;
  const result = isTouching(a, b) || areasHit(a._area(), b._area());
  if (result) {
    const now = performance.now();
    a._hitAt = now;
    b._hitAt = now;
  }
  return result;
}
