// 物理の第1段階（packages/engine/src/physics.ts）のテスト。角・速い物・動く床・触れている向きを見る
import assert from "node:assert/strict";

import { areaOf, areasHit } from "../packages/engine/src/hitbox.ts";
import {
  contactsOn,
  directionOf,
  isTouching,
  stepPhysics,
} from "../packages/engine/src/physics.ts";

const DT = 1 / 60;
const GRAVITY = 1500;

function make(shape, x, y, w, h, more = {}) {
  const { angle = 0, ...rest } = more;
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    alive: true,
    solid: false,
    blocked: false,
    _contacts: [],
    _area() {
      return areaOf({ shape, size: 1, x: 0, y: 0 }, this.x, this.y, w, h, angle);
    },
    ...rest,
  };
}
const wall = (x, y, w, h, more) => make("box", x, y, w, h, { solid: true, ...more });
const player = (x, y, more) => make("box", x, y, 40, 40, { blocked: true, ...more });
const ball = (x, y, r, more) => make("circle", x, y, r * 2, r * 2, { blocked: true, ...more });
const sides = (o) => [...new Set(o._contacts.map((c) => directionOf(c.normal)))].sort().join(" ");
const near = (a, b, msg, tolerance = 0.01) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${msg ?? ""} ${a} ≒ ${b}`);
/** frames フレーム動かす。before は生徒の update にあたる */
function run(objects, frames, before = () => {}, dt = DT) {
  for (let i = 0; i < frames; i++) {
    before(i);
    stepPhysics(objects, dt);
  }
}

// ---- solid・blocked を書かなければ、今までどおり ----
{
  const a = make("box", 0, 0, 40, 40, { vx: 60, vy: -30 });
  const b = make("box", 30, 0, 40, 40);
  const passing = make("box", 200, 0, 40, 40, { vx: -6000 });
  run([a, b, passing, wall(100, 0, 20, 200)], 1);
  near(a.x, 1);
  near(a.y, -0.5);
  near(passing.x, 100, "blocked でなければ壁を通る");
  assert.deepEqual(a._contacts, []);
}

// ---- 床に立つ・歩く・ジャンプする ----
{
  const p = player(100, 100);
  const floor = wall(300, 300, 600, 40);
  const world = [p, floor];
  const fall = () => (p.vy += GRAVITY * DT);
  run(world, 120, fall);
  near(p.y, 260, "床の上で止まる");
  assert.equal(p.vy, 0, "vy がたまらない");
  assert.equal(sides(p), "down");
  assert.deepEqual(p._contacts[0].normal, { x: 0, y: -1 });
  assert.equal(p._contacts[0].other, floor);
  assert.ok(isTouching(p, floor) && isTouching(floor, p));
  assert.equal(contactsOn(p._contacts, "down").length, 1);
  assert.equal(contactsOn(p._contacts, "left").length, 0);
  assert.throws(() => contactsOn(p._contacts, "bottom"), /向き「bottom」/);
  // 重力を足さず、止まっていても、立っていることは分かる
  run(world, 3);
  assert.equal(sides(p), "down");
  p.vy = -650;
  run(world, 1);
  assert.equal(sides(p), "", "ジャンプした瞬間に床から離れる（2段ジャンプにならない）");
}

// ---- 並んだ四角の床のつなぎ目・壁のつなぎ目で引っかからない ----
for (const make1 of [player, (x, y) => ball(x, y, 20)]) {
  const p = make1(40, 180);
  const tiles = Array.from({ length: 30 }, (_, i) => wall(20 + i * 40, 220, 40, 40));
  run([...tiles, p], 180, () => {
    p.vx = 300;
    p.vy += GRAVITY * DT;
  });
  near(p.x, 40 + 300 * 3, "床のつなぎ目で止まらない", 0.5);
  near(p.y, 180, "床のつなぎ目で浮かない", 0.05);
}
for (const make1 of [player, (x, y) => ball(x, y, 20)]) {
  const p = make1(100, 0);
  const tiles = Array.from({ length: 30 }, (_, i) => wall(140, i * 40, 40, 40));
  run([...tiles, p], 60, () => {
    p.vx = 300;
    p.vy = 400;
  });
  near(p.x, 100, "壁ぎわ");
  near(p.y, 400, "壁に押しつけていても、すべり落ちる", 0.5);
  assert.equal(sides(p), "right", "横の壁を床とまちがえない");
}

// ---- 部屋のすみ・天井 ----
{
  const p = player(100, 100);
  const world = [p, wall(200, 100, 40, 400), wall(100, 200, 400, 40)];
  run(world, 60, () => {
    p.vx = 500;
    p.vy = 500;
  });
  near(p.x, 160);
  near(p.y, 160);
  assert.equal(sides(p), "down right");
  const q = player(100, 100, { vy: -600 });
  run([q, wall(100, 0, 400, 40)], 10);
  near(q.y, 40);
  assert.equal(q.vy, 0);
}

// ---- 速すぎてもすり抜けない（うすい壁・遅いフレーム・4倍速） ----
for (const speed of [500, 2000, 10000, 25000]) {
  for (const dt of [1 / 144, 1 / 60, 1 / 20, 1 / 5]) {
    for (const make1 of [player, (x, y) => ball(x, y, 6)]) {
      const p = make1(100, 100);
      run([p, wall(600, 100, 4, 400)], 200, () => (p.vx = speed), dt);
      assert.ok(p.x < 600, `速さ ${speed}・dt ${dt} で壁を抜けた: ${p.x}`);
      assert.equal(sides(p), "right");
    }
  }
}

// ---- 円: 床の角に乗ると normal が斜めになり、転がり落ちる ----
{
  const floor = wall(0, 100, 200, 40); // 右上の角は (100, 80)
  const b = ball(110, 40, 20);
  let slanted = null;
  run([b, floor], 60, () => {
    b.vy += GRAVITY * DT;
    const c = b._contacts[0];
    if (c && !slanted) slanted = c;
  });
  assert.ok(slanted.normal.x > 0.3 && slanted.normal.y < -0.3, "角では斜め");
  near(Math.hypot(slanted.normal.x, slanted.normal.y), 1, "長さは1", 1e-9);
  assert.ok(b.x > 120 && b.y > 100, "角から転がり落ちる");
  // ちょうど45度は上下を優先（角に乗った円もジャンプできる）
  const s = Math.SQRT1_2;
  assert.equal(directionOf({ x: s, y: -s }), "down");
  assert.equal(directionOf({ x: -s, y: s }), "up");
  assert.equal(directionOf({ x: 1, y: 0 }), "left");
  assert.equal(directionOf({ x: -1, y: 0 }), "right");
}

// ---- 円の壁・カプセル ----
{
  const p = player(0, 0, { vx: 300 });
  run([p, make("circle", 200, 0, 100, 100, { solid: true })], 60, () => (p.vx = 300));
  near(p.x, 130, "円の壁の手前で止まる");
  const c = make("capsule", 0, 0, 40, 80, { blocked: true });
  run([c, wall(0, 200, 400, 40)], 60, () => (c.vy += GRAVITY * DT));
  near(c.y, 140, "カプセルも床に立つ");
  assert.equal(sides(c), "down");
}

// ---- 動く床 ----
{
  const lift = wall(200, 300, 200, 20, { vx: 120, vy: -60 });
  const p = player(200, 270);
  run([p, lift], 60, () => (p.vy += GRAVITY * DT));
  near(lift.x, 320);
  near(p.x, 320, "横に運ばれる", 2.1);
  near(p.y, lift.y - 30, "上に運ばれる");
  assert.equal(sides(p), "down");
  lift.vy = 200;
  run([p, lift], 60, () => {
    p.vy += GRAVITY * DT;
    assert.equal(sides(p), "down", "下がる床でも、立ったまま");
  });
  near(p.y, lift.y - 30, "下がる床について行く");
  // 運ばれた先に壁があれば、壁で止まる
  const stop = wall(p.x + 60, p.y, 40, 2000);
  lift.vx = 600;
  lift.vy = 0;
  run([p, lift, stop], 10, () => (p.vy += GRAVITY * DT));
  near(p.x, stop.x - 40, "運ばれても壁にめり込まない");
}
// 速い壁に押される（すり抜けない）
{
  const p = player(200, 0);
  const pusher = wall(100, 0, 20, 200, { vx: 6000 });
  run([p, pusher], 5);
  near(p.x, pusher.x + 30, "押される");
  assert.equal(sides(p), "left");
}

// ---- x を直接書きかえても、壁の外へ戻る ----
{
  const p = player(100, 100);
  const tiles = Array.from({ length: 6 }, (_, i) => wall(200, 20 + i * 40, 40, 40));
  run([p, ...tiles], 60, () => (p.x += 5));
  near(p.x, 160);
  near(p.y, 100, "上や下へ飛ばされない");
  assert.equal(sides(p), "right");
}

// ---- 当たらない組み合わせ ----
{
  const p = player(100, 100, { vx: 600 });
  run([p, make("none", 150, 100, 40, 40, { solid: true })], 60);
  near(p.x, 700, 'hitbox: "none" の壁には当たらない');
  const a = player(0, 0, { vx: 60 });
  const b = player(30, 0);
  run([a, b], 60);
  near(a.x, 60, "blocked どうしはぶつからない");
  // 消えた壁・外した blocked には触れていない
  const floor = wall(0, 40, 400, 40);
  const q = player(0, 0);
  run([q, floor], 1);
  assert.ok(isTouching(q, floor));
  floor.alive = false;
  assert.ok(!isTouching(q, floor));
  q.blocked = false;
  run([q], 1);
  assert.deepEqual(q._contacts, []);
}

// ---- 回した壁は、回っていない外側の四角（第3段階まで） ----
{
  const p = player(0, 0);
  run([p, wall(200, 0, 100, 20, { angle: 90 })], 60, () => (p.vx = 400));
  near(p.x, 170, "90度なら見た目どおり");
}

// ---- でたらめに動かしても、壁にめり込まず、部屋の外に出ない ----
{
  let seed = 7;
  const random = (a, b) => {
    seed = (seed * 16807) % 2147483647;
    return a + (seed / 2147483647) * (b - a);
  };
  for (let round = 0; round < 40; round++) {
    const room = [
      wall(640, -20, 1360, 40),
      wall(640, 740, 1360, 40),
      wall(-20, 360, 40, 800),
      wall(1300, 360, 40, 800),
    ];
    for (let i = 0; i < 12; i++) {
      // 100px おきに置くので、すき間は物より広い
      const x = 160 + (i % 6) * 190;
      const y = 200 + Math.floor(i / 6) * 260;
      const shape = ["box", "circle", "capsule"][i % 3];
      room.push(make(shape, x, y, random(20, 90), random(20, 90), { solid: true }));
    }
    const shape = ["box", "circle", "capsule"][round % 3];
    const o = make(shape, 640, 60, random(10, 50), random(10, 50), { blocked: true });
    run([o, ...room], 400, (i) => {
      if (i % 20 === 0) {
        o.vx = random(-4000, 4000);
        o.vy = random(-4000, 4000);
      }
      o.vy += GRAVITY * DT;
      assert.ok(o.x > 0 && o.x < 1280 && o.y > 0 && o.y < 720, `部屋の外: ${o.x}, ${o.y}`);
      const a = o._area();
      for (const w of room) {
        if (!areasHit(a, w._area())) continue;
        // 計算の誤差（0.01px まで）は重なりに数えない
        const small = {
          ...a,
          ...(a.shape === "circle" ? { r: a.r - 0.01 } : { w: a.w - 0.02, h: a.h - 0.02 }),
        };
        assert.ok(!areasHit(small, w._area()), `めり込み: round ${round} frame ${i}`);
      }
    });
  }
}

console.log("physics: OK");
