// 当たり判定の形。見た目とは別に「四角・円・カプセル」と大きさを選べる。
// 回転（angle）は当たり判定には効かない（いつも水平・垂直のまま）。

export type HitShape = "box" | "circle" | "capsule" | "none";

/** g.add.* の hitbox オプション / obj.hitbox に書けるもの */
export type HitboxInput =
  | HitShape
  | number
  | {
      shape?: HitShape;
      /** 見た目に対する大きさの割合（0.5 なら半分）。w / h / r を書いたときはそちらが優先 */
      size?: number;
      w?: number;
      h?: number;
      r?: number;
      /** 見た目の中心からのずれ */
      x?: number;
      y?: number;
    };

export interface HitboxSpec {
  shape: HitShape;
  size: number;
  w?: number;
  h?: number;
  r?: number;
  x: number;
  y: number;
}

const SHAPES: HitShape[] = ["box", "circle", "capsule", "none"];

function finite(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** 書かれた hitbox を整える。おかしな値は分かりやすいエラーにする */
export function parseHitbox(input: unknown, defaultShape: HitShape): HitboxSpec {
  const spec: HitboxSpec = { shape: defaultShape, size: 1, x: 0, y: 0 };
  if (input === undefined || input === null) return spec;
  if (typeof input === "string") {
    if (!SHAPES.includes(input as HitShape)) throw badShape(input);
    spec.shape = input as HitShape;
    return spec;
  }
  if (typeof input === "number") {
    if (!(input > 0))
      throw new Error(`hitbox の数（大きさの割合）は 0 より大きくしてください: ${input}`);
    spec.size = input;
    return spec;
  }
  if (typeof input !== "object") throw badShape(String(input));
  const o = input as Record<string, unknown>;
  if (o.shape !== undefined) {
    if (!SHAPES.includes(o.shape as HitShape)) throw badShape(String(o.shape));
    spec.shape = o.shape as HitShape;
  }
  spec.size = finite(o.size) ?? 1;
  spec.w = finite(o.w);
  spec.h = finite(o.h);
  spec.r = finite(o.r);
  spec.x = finite(o.x) ?? 0;
  spec.y = finite(o.y) ?? 0;
  return spec;
}

function badShape(v: string) {
  return new Error(
    `hitbox の形「${v}」は使えません。"box"（四角）・"circle"（円）・"capsule"（カプセル）・"none"（当たらない）から選んでください。`,
  );
}

/** 実際の当たり判定（画面の座標） */
export type Area =
  | { shape: "box"; x: number; y: number; w: number; h: number }
  | { shape: "circle"; x: number; y: number; r: number }
  | { shape: "capsule"; x: number; y: number; w: number; h: number }
  | { shape: "none"; x: number; y: number; w: number; h: number };

/** 見た目の中心・大きさと hitbox の指定から、当たり判定の範囲を出す */
export function areaOf(spec: HitboxSpec, x: number, y: number, viewW: number, viewH: number): Area {
  const cx = x + spec.x;
  const cy = y + spec.y;
  if (spec.shape === "circle") {
    const r =
      spec.r ?? (spec.w !== undefined ? spec.w / 2 : (Math.min(viewW, viewH) / 2) * spec.size);
    return { shape: "circle", x: cx, y: cy, r: Math.max(0, r) };
  }
  const w = spec.w ?? (spec.r !== undefined ? spec.r * 2 : viewW * spec.size);
  const h = spec.h ?? (spec.r !== undefined ? spec.r * 2 : viewH * spec.size);
  return { shape: spec.shape, x: cx, y: cy, w: Math.max(0, w), h: Math.max(0, h) };
}

type Prim =
  | { kind: "rect"; x: number; y: number; w: number; h: number }
  | { kind: "circle"; x: number; y: number; r: number };

/** 形を「四角」と「円」の組み合わせにばらす（カプセル = 真ん中の四角 + 両はしの円） */
function prims(a: Area): Prim[] {
  if (a.shape === "none") return [];
  if (a.shape === "circle") return [{ kind: "circle", x: a.x, y: a.y, r: a.r }];
  if (a.shape === "box") return [{ kind: "rect", x: a.x, y: a.y, w: a.w, h: a.h }];
  const r = Math.min(a.w, a.h) / 2;
  if (a.w >= a.h) {
    const half = a.w / 2 - r;
    return [
      { kind: "rect", x: a.x, y: a.y, w: half * 2, h: a.h },
      { kind: "circle", x: a.x - half, y: a.y, r },
      { kind: "circle", x: a.x + half, y: a.y, r },
    ];
  }
  const half = a.h / 2 - r;
  return [
    { kind: "rect", x: a.x, y: a.y, w: a.w, h: half * 2 },
    { kind: "circle", x: a.x, y: a.y - half, r },
    { kind: "circle", x: a.x, y: a.y + half, r },
  ];
}

function primHit(p: Prim, q: Prim): boolean {
  if (p.kind === "rect" && q.kind === "rect") {
    return Math.abs(p.x - q.x) * 2 < p.w + q.w && Math.abs(p.y - q.y) * 2 < p.h + q.h;
  }
  if (p.kind === "circle" && q.kind === "circle") {
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    const rr = p.r + q.r;
    return dx * dx + dy * dy < rr * rr;
  }
  const c = (p.kind === "circle" ? p : q) as Extract<Prim, { kind: "circle" }>;
  const b = (p.kind === "rect" ? p : q) as Extract<Prim, { kind: "rect" }>;
  const nx = Math.max(b.x - b.w / 2, Math.min(c.x, b.x + b.w / 2));
  const ny = Math.max(b.y - b.h / 2, Math.min(c.y, b.y + b.h / 2));
  const dx = c.x - nx;
  const dy = c.y - ny;
  return dx * dx + dy * dy < c.r * c.r;
}

export function areasHit(a: Area, b: Area): boolean {
  const pa = prims(a);
  const pb = prims(b);
  return pa.some((p) => pb.some((q) => primHit(p, q)));
}

/** 当たり判定を囲む四角（画面外チェックなどに使う） */
export function areaBounds(a: Area) {
  const hw = a.shape === "circle" ? a.r : a.w / 2;
  const hh = a.shape === "circle" ? a.r : a.h / 2;
  return { left: a.x - hw, right: a.x + hw, top: a.y - hh, bottom: a.y + hh };
}
