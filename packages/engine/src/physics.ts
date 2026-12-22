// 物理の第1段階: 壁（solid）と、壁で止まる物（blocked）。
// Phaser にはさわらず、位置と速度と当たり判定の形だけで計算する（Node でテストできる）。
//
// 考え方: 物 a を点に縮め、そのぶん壁 b をふくらませる。四角・円・カプセルはどれも
// 「四角の芯 + まわりの丸み」なので、ふくらませた壁も「角の丸い四角」になり、
// 点がその中にあるかを見るだけで、どの組み合わせも同じ式で解ける。
import { type Area, areaBounds } from "./hitbox.ts";

export interface Contact<T = Body> {
  /** 触れている壁 */
  other: T;
  /** 壁から物へ向かう長さ1のベクトル（床の上なら { x: 0, y: -1 }） */
  normal: { x: number; y: number };
  /** このフレームに押し戻した深さ（触れているだけなら 0） */
  depth: number;
}

export type Direction = "up" | "down" | "left" | "right";
export const DIRECTIONS: Direction[] = ["up", "down", "left", "right"];

/** 物理が必要とするものだけ（GGObject がこの形を満たす） */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly alive: boolean;
  solid: boolean;
  blocked: boolean;
  _contacts: Contact[];
  _area(): Area;
}

/** これより浅い重なりは、計算の誤差として無視する */
const EPS = 1e-3;
/** すき間がこれ以下なら「触れている」とみなす */
const SKIN = 0.5;
/** 1フレームを分ける数の上限（とんでもない速さで固まらないように） */
const MAX_STEPS = 1000;
/** 押し戻しをくり返す回数の上限（せまいすき間にはさまれたとき用） */
const MAX_PUSHES = 8;

/** 角の丸い四角。hx・hy は芯の半分の大きさ、r は丸み。ox・oy は物の位置からのずれ */
interface Form {
  body: Body;
  ox: number;
  oy: number;
  hx: number;
  hy: number;
  r: number;
}

/** 計算中の壁。x・y は判定の中心 */
interface Wall extends Form {
  x: number;
  y: number;
}

/** 計算中の動く物。x・y は判定の中心 */
interface Mover extends Form {
  x: number;
  y: number;
  contacts: Contact[];
}

interface Overlap {
  nx: number;
  ny: number;
  depth: number;
}

function formOf(body: Body): Form | null {
  const a = body._area();
  if (a.shape === "none") return null;
  let hx: number;
  let hy: number;
  let r = 0;
  let cx = a.x;
  let cy = a.y;
  if (a.shape === "circle") {
    hx = 0;
    hy = 0;
    r = a.r;
  } else if (a.angle === 0) {
    hx = a.w / 2;
    hy = a.h / 2;
    if (a.shape === "capsule") {
      r = Math.min(hx, hy);
      hx -= r;
      hy -= r;
    }
  } else {
    // 回した四角・カプセルは、回っていない外側の四角として扱う（斜めの床は第3段階）
    const b = areaBounds(a);
    hx = (b.right - b.left) / 2;
    hy = (b.bottom - b.top) / 2;
    cx = (b.left + b.right) / 2;
    cy = (b.top + b.bottom) / 2;
  }
  const values = [cx, cy, hx, hy, r];
  if (!values.every(Number.isFinite) || hx + r <= 0 || hy + r <= 0) return null;
  return { body, ox: cx - body.x, oy: cy - body.y, hx, hy, r };
}

const isBoxPair = (m: Form, w: Form) => m.r + w.r === 0;

/** 物と壁の重なり。normal はいちばん浅く抜けられる向き。離れていれば depth がマイナス（すき間） */
function overlapOf(m: Mover, w: Wall): Overlap {
  const dx = m.x - w.x;
  const dy = m.y - w.y;
  const sx = dx < 0 ? -1 : 1;
  const sy = dy < 0 ? -1 : 1;
  const qx = Math.abs(dx) - (m.hx + w.hx);
  const qy = Math.abs(dy) - (m.hy + w.hy);
  const r = m.r + w.r;
  // 四角どうしの角と角は、面で触れていないので接触にしない
  if (r === 0 && qx > -EPS && qy > -EPS) return { nx: 0, ny: 0, depth: -Infinity };
  if (qx > 0 && qy > 0) {
    const d = Math.hypot(qx, qy);
    return { nx: (qx / d) * sx, ny: (qy / d) * sy, depth: r - d };
  }
  return qx > qy ? { nx: sx, ny: 0, depth: r - qx } : { nx: 0, ny: sy, depth: r - qy };
}

function addContact(m: Mover, w: Wall, nx: number, ny: number, depth: number) {
  const same = m.contacts.find(
    (c) => c.other === w.body && c.normal.x * nx + c.normal.y * ny > 0.99,
  );
  if (same) {
    same.normal = { x: nx, y: ny };
    same.depth = Math.max(same.depth, depth);
  } else {
    m.contacts.push({ other: w.body, normal: { x: nx, y: ny }, depth });
  }
}

/** normal に向かっていく分の速度だけを消す（すべる向きの速度は残す） */
function stopInto(b: Body, nx: number, ny: number) {
  const into = b.vx * nx + b.vy * ny;
  if (into >= 0) return;
  // 0 が -0 にならないように 0 を足す
  b.vx = b.vx - into * nx + 0;
  b.vy = b.vy - into * ny + 0;
}

/**
 * 重なりがなくなるまで押し戻す。深いものから順に戻すと、並んだ壁のつなぎ目に引っかからない。
 * moveX・moveY は直前に動かした量（縦か横の片方だけ）。四角どうしは、来た向きの反対へ戻す。
 */
function pushOut(m: Mover, walls: Wall[], moveX: number, moveY: number, record: boolean) {
  for (let i = 0; i < MAX_PUSHES; i++) {
    let best: Overlap | null = null;
    let bestWall: Wall | null = null;
    for (const w of walls) {
      let o = overlapOf(m, w);
      if (o.depth <= EPS) continue;
      if (isBoxPair(m, w)) {
        const back =
          moveX !== 0
            ? m.hx + w.hx + (m.x - w.x) * Math.sign(moveX)
            : m.hy + w.hy + (m.y - w.y) * Math.sign(moveY);
        // 動いた量より深いなら、動く前から重なっていた。そのときは浅いほうへ戻す
        if ((moveX !== 0 || moveY !== 0) && back <= Math.abs(moveX + moveY) + EPS * 2) {
          o = { nx: -Math.sign(moveX) + 0, ny: -Math.sign(moveY) + 0, depth: back };
        }
      }
      if (!best || o.depth > best.depth) {
        best = o;
        bestWall = w;
      }
    }
    if (!best || !bestWall) return;
    m.x += best.nx * best.depth;
    m.y += best.ny * best.depth;
    if (record) {
      addContact(m, bestWall, best.nx, best.ny, best.depth);
      stopInto(m.body, best.nx, best.ny);
    }
  }
}

/** 1回に動かしてよい量。物の半分より小さければ、うすい壁でも飛びこえない */
function stepsFor(m: Mover, distance: number) {
  const limit = Math.max(1, (Math.min(m.hx, m.hy) + m.r) * 0.9);
  return Math.min(MAX_STEPS, Math.max(1, Math.ceil(distance / limit)));
}

/** distance だけ動くあいだに触れるかもしれない壁 */
function nearby(m: Mover, walls: Wall[], distance: number) {
  const pad = distance * 2 + 2;
  return walls.filter(
    (w) =>
      Math.abs(m.x - w.x) <= m.hx + m.r + w.hx + w.r + pad &&
      Math.abs(m.y - w.y) <= m.hy + m.r + w.hy + w.r + pad,
  );
}

/** 決まった量だけ、壁で止まりながら動かす（動く床に運ばれる・押されるとき） */
function shift(m: Mover, dx: number, dy: number, walls: Wall[]) {
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return;
  const near = nearby(m, walls, distance);
  const steps = stepsFor(m, distance);
  for (let i = 0; i < steps; i++) {
    m.x += dx / steps;
    if (dx !== 0) pushOut(m, near, dx / steps, 0, false);
    m.y += dy / steps;
    if (dy !== 0) pushOut(m, near, 0, dy / steps, false);
  }
}

/** 物の速度で動かす。壁に当たると速度が変わるので、少しずつ進むたびに読み直す */
function moveByVelocity(m: Mover, walls: Wall[], dt: number) {
  const b = m.body;
  const distance = Math.hypot(b.vx, b.vy) * dt;
  if (distance === 0) return;
  const near = nearby(m, walls, distance);
  if (near.length === 0) {
    m.x += b.vx * dt;
    m.y += b.vy * dt;
    return;
  }
  const steps = stepsFor(m, distance);
  const h = dt / steps;
  // 横 → 縦に分けて動かすと、床の上を歩くときや壁ぎわを落ちるときに、角で引っかからない
  for (let i = 0; i < steps; i++) {
    const dx = b.vx * h;
    m.x += dx;
    if (dx !== 0) pushOut(m, near, dx, 0, true);
    const dy = b.vy * h;
    m.y += dy;
    if (dy !== 0) pushOut(m, near, 0, dy, true);
  }
}

/** 動く床・動く壁を動かし、乗っている物を運び、ぶつかった物を押す */
function moveWall(w: Wall, walls: Wall[], movers: Mover[], dt: number) {
  const b = w.body;
  const dx = b.vx * dt;
  const dy = b.vy * dt;
  if ((dx === 0 && dy === 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  w.x += dx;
  w.y += dy;
  b.x += dx;
  b.y += dy;
  const others = walls.filter((o) => o !== w);
  for (const m of movers) {
    const riding = contactsOn(m.body._contacts, "down").some((c) => c.other === b);
    if (riding && m.body.vy >= 0) shift(m, dx, dy, others);
    // 壁から見ると、物のほうが反対向きに動いてくるのと同じ。速い壁でもすり抜けない
    const { x, y } = m;
    if (!riding) {
      m.x += dx;
      m.y += dy;
      shift(m, -dx, -dy, [w]);
    } else {
      pushOut(m, [w], 0, 0, false);
    }
    const pushX = m.x - x;
    const pushY = m.y - y;
    m.x = x;
    m.y = y;
    if (Math.abs(pushX) > EPS || Math.abs(pushY) > EPS) shift(m, pushX, pushY, others);
  }
}

/** 押し戻しが終わったあと、触れている壁を集める（止まっていても、立っていれば床が入る） */
function collectTouching(m: Mover, walls: Wall[]) {
  for (const w of nearby(m, walls, 0)) {
    const o = overlapOf(m, w);
    if (o.depth < -SKIN) continue;
    // 離れていくところ（ジャンプした瞬間など）は、もう触れていない
    if (m.body.vx * o.nx + m.body.vy * o.ny > EPS) continue;
    addContact(m, w, o.nx, o.ny, 0);
  }
}

function freeMove(b: Body, dt: number) {
  if (b.vx !== 0) b.x += b.vx * dt;
  if (b.vy !== 0) b.y += b.vy * dt;
}

/** 1フレーム分、すべての物を動かす。solid・blocked がなければ、速度のとおりに動かすだけ */
export function stepPhysics(objects: readonly Body[], dt: number): void {
  const walls: Wall[] = [];
  const movers: Mover[] = [];
  for (const b of objects) {
    if (!b.alive) continue;
    const blocked = b.blocked && !b.solid;
    const form = b.solid || blocked ? formOf(b) : null;
    const finite = Number.isFinite(b.vx) && Number.isFinite(b.vy);
    if (form && b.solid) walls.push({ ...form, x: b.x + form.ox, y: b.y + form.oy });
    else if (form && finite)
      movers.push({ ...form, x: b.x + form.ox, y: b.y + form.oy, contacts: [] });
    else freeMove(b, dt);
    if (!(form && blocked && finite) && b._contacts.length > 0) b._contacts = [];
  }

  // 1. 動く前から重なっていたら（x を直接書きかえた・大きくなったなど）、先に外へ出す
  for (const m of movers) pushOut(m, nearby(m, walls, 0), 0, 0, false);
  // 2. 壁を動かす
  for (const w of walls) moveWall(w, walls, movers, dt);
  // 3. 物を動かす
  for (const m of movers) {
    moveByVelocity(m, walls, dt);
    collectTouching(m, walls);
    m.body.x = m.x - m.ox;
    m.body.y = m.y - m.oy;
    m.body._contacts = m.contacts;
  }
}

/** 接触の向き。物から見て壁がある側（45度ずつ。ちょうど45度なら上下を優先する） */
export function directionOf(normal: { x: number; y: number }): Direction {
  if (Math.abs(normal.y) >= Math.abs(normal.x) - 1e-6) return normal.y < 0 ? "down" : "up";
  return normal.x < 0 ? "right" : "left";
}

export function contactsOn<T>(contacts: Contact<T>[], direction: Direction): Contact<T>[] {
  if (!DIRECTIONS.includes(direction)) {
    throw new Error(
      `向き「${String(direction)}」は使えません。"up"・"down"・"left"・"right" から選んでください。`,
    );
  }
  return contacts.filter((c) => directionOf(c.normal) === direction);
}

/** a と b が、押し戻された結果として触れているか */
export function isTouching(a: Body, b: Body): boolean {
  if (!a || !b || !a.alive || !b.alive || a === b) return false;
  return a._contacts.some((c) => c.other === b) || b._contacts.some((c) => c.other === a);
}
