// 当たり判定の形。見た目とは別に「四角・円・カプセル」と大きさを選べる。
// 回転（angle）を付けると、当たり判定も見た目といっしょに回る。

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
      /** 見た目の中心からのずれ（回転していないときの向きで書く） */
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

/**
 * 実際の当たり判定（画面の座標）。angle はラジアンで、中心のまわりに時計回り（画面の y は下向き）。
 * 円は回しても同じなので angle を持たない。
 */
export type Area =
  | { shape: "box"; x: number; y: number; w: number; h: number; angle: number }
  | { shape: "circle"; x: number; y: number; r: number }
  | { shape: "capsule"; x: number; y: number; w: number; h: number; angle: number }
  | { shape: "none"; x: number; y: number; w: number; h: number; angle: number };

/** 見た目の中心・大きさ・回転（度）と hitbox の指定から、当たり判定の範囲を出す */
export function areaOf(
  spec: HitboxSpec,
  x: number,
  y: number,
  viewW: number,
  viewH: number,
  angleDeg = 0,
): Area {
  const angle = Number.isFinite(angleDeg) ? (angleDeg * Math.PI) / 180 : 0;
  // 中心からのずれも、物といっしょに回す
  const [ox, oy] = rotate(spec.x, spec.y, angle);
  const cx = x + ox;
  const cy = y + oy;
  if (spec.shape === "circle") {
    const r =
      spec.r ?? (spec.w !== undefined ? spec.w / 2 : (Math.min(viewW, viewH) / 2) * spec.size);
    return { shape: "circle", x: cx, y: cy, r: Math.max(0, r) };
  }
  const w = spec.w ?? (spec.r !== undefined ? spec.r * 2 : viewW * spec.size);
  const h = spec.h ?? (spec.r !== undefined ? spec.r * 2 : viewH * spec.size);
  return { shape: spec.shape, x: cx, y: cy, w: Math.max(0, w), h: Math.max(0, h), angle };
}

function rotate(x: number, y: number, angle: number): [number, number] {
  if (angle === 0) return [x, y];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c];
}

type Prim =
  | { kind: "rect"; x: number; y: number; w: number; h: number; angle: number }
  | { kind: "circle"; x: number; y: number; r: number };

/** 形を「四角」と「円」の組み合わせにばらす（カプセル = 真ん中の四角 + 両はしの円） */
function prims(a: Area): Prim[] {
  if (a.shape === "none") return [];
  if (a.shape === "circle") return [{ kind: "circle", x: a.x, y: a.y, r: a.r }];
  if (a.shape === "box") return [{ kind: "rect", x: a.x, y: a.y, w: a.w, h: a.h, angle: a.angle }];
  const r = Math.min(a.w, a.h) / 2;
  const wide = a.w >= a.h;
  const half = (wide ? a.w : a.h) / 2 - r;
  const [dx, dy] = rotate(wide ? half : 0, wide ? 0 : half, a.angle);
  return [
    {
      kind: "rect",
      x: a.x,
      y: a.y,
      w: wide ? half * 2 : a.w,
      h: wide ? a.h : half * 2,
      angle: a.angle,
    },
    { kind: "circle", x: a.x - dx, y: a.y - dy, r },
    { kind: "circle", x: a.x + dx, y: a.y + dy, r },
  ];
}

type Rect = Extract<Prim, { kind: "rect" }>;
type Circle = Extract<Prim, { kind: "circle" }>;

/** 四角の4つの角（画面の座標） */
function corners(b: Rect): [number, number][] {
  const hw = b.w / 2;
  const hh = b.h / 2;
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([px, py]) => {
    const [rx, ry] = rotate(px, py, b.angle);
    return [b.x + rx, b.y + ry] as [number, number];
  });
}

/** 分離軸: 2つの四角を、どちらかの辺の向きに投げたとき、すき間があれば当たっていない */
function rectsHit(p: Rect, q: Rect): boolean {
  if (p.angle === 0 && q.angle === 0) {
    return Math.abs(p.x - q.x) * 2 < p.w + q.w && Math.abs(p.y - q.y) * 2 < p.h + q.h;
  }
  const cp = corners(p);
  const cq = corners(q);
  for (const angle of [p.angle, p.angle + Math.PI / 2, q.angle, q.angle + Math.PI / 2]) {
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    let minP = Infinity;
    let maxP = -Infinity;
    let minQ = Infinity;
    let maxQ = -Infinity;
    for (const [x, y] of cp) {
      const d = x * ax + y * ay;
      minP = Math.min(minP, d);
      maxP = Math.max(maxP, d);
    }
    for (const [x, y] of cq) {
      const d = x * ax + y * ay;
      minQ = Math.min(minQ, d);
      maxQ = Math.max(maxQ, d);
    }
    if (maxP <= minQ || maxQ <= minP) return false;
  }
  return true;
}

function rectCircleHit(b: Rect, c: Circle): boolean {
  // 円の中心を、四角が回っていない向きに直してから比べる
  const [lx, ly] = rotate(c.x - b.x, c.y - b.y, -b.angle);
  const nx = Math.max(-b.w / 2, Math.min(lx, b.w / 2));
  const ny = Math.max(-b.h / 2, Math.min(ly, b.h / 2));
  const dx = lx - nx;
  const dy = ly - ny;
  return dx * dx + dy * dy < c.r * c.r;
}

function primHit(p: Prim, q: Prim): boolean {
  if (p.kind === "rect" && q.kind === "rect") return rectsHit(p, q);
  if (p.kind === "circle" && q.kind === "circle") {
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    const rr = p.r + q.r;
    return dx * dx + dy * dy < rr * rr;
  }
  return p.kind === "rect" ? rectCircleHit(p, q as Circle) : rectCircleHit(q as Rect, p);
}

/** 実際の当たり判定（画面の座標） */
export function areasHit(a: Area, b: Area): boolean {
  const pa = prims(a);
  const pb = prims(b);
  return pa.some((p) => pb.some((q) => primHit(p, q)));
}

/** 当たり判定の外形の点（四角・カプセル。デバッグ表示で線を引くのに使う） */
export function outline(a: Area): { x: number; y: number }[] {
  if (a.shape === "circle") return [];
  const local: [number, number][] = [];
  if (a.shape === "capsule") {
    const r = Math.min(a.w, a.h) / 2;
    const wide = a.w >= a.h;
    const half = (wide ? a.w : a.h) / 2 - r;
    const steps = 10;
    // 両はしの半円を、時計回りにつなぐ
    for (const end of [1, -1]) {
      const [ex, ey] = wide ? [half * end, 0] : [0, half * end];
      const start = wide ? (end === 1 ? -Math.PI / 2 : Math.PI / 2) : end === 1 ? 0 : Math.PI;
      for (let i = 0; i <= steps; i++) {
        const t = start + (Math.PI * i) / steps;
        local.push([ex + Math.cos(t) * r, ey + Math.sin(t) * r]);
      }
    }
  } else {
    const hw = a.w / 2;
    const hh = a.h / 2;
    local.push([-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]);
  }
  return local.map(([px, py]) => {
    const [rx, ry] = rotate(px, py, a.angle);
    return { x: a.x + rx, y: a.y + ry };
  });
}

/** 当たり判定を囲む四角（回っていれば、回ったあとの形を囲む） */
export function areaBounds(a: Area) {
  if (a.shape === "circle") {
    return { left: a.x - a.r, right: a.x + a.r, top: a.y - a.r, bottom: a.y + a.r };
  }
  if (a.angle === 0 || a.shape === "none") {
    return { left: a.x - a.w / 2, right: a.x + a.w / 2, top: a.y - a.h / 2, bottom: a.y + a.h / 2 };
  }
  const pts = outline(a);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}
