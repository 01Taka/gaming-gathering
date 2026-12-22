// 物理（packages/engine/src/physics.ts）のテスト。角・速い物・動く床・触れている向きを見る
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
    angle,
    gravity: 0,
    bounce: 0,
    drag: 1,
    spin: 0,
    maxSpeed: Infinity,
    alive: true,
    solid: false,
    blocked: false,
    _contacts: [],
    _area() {
      return areaOf({ shape, size: 1, x: 0, y: 0 }, this.x, this.y, w, h, this.angle);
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
    const o = make(shape, 640, 60, random(10, 50), random(10, 50), {
      blocked: true,
      bounce: round % 2 ? 0.9 : 0,
      gravity: GRAVITY,
    });
    run([o, ...room], 400, (i) => {
      if (i % 20 === 0) {
        o.vx = random(-4000, 4000);
        o.vy = random(-4000, 4000);
      }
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

// ==== 第2段階: 重力・はね返り・空気の抵抗・回転・速さの上限 ====
const floorAt = (y) => wall(0, y, 4000, 40);

// ---- 重力: フレームの長さが変わっても、ジャンプの高さは同じ ----
for (const dt of [1 / 144, 1 / 60, 1 / 30]) {
  const p = player(0, 80, { gravity: 1500 });
  const world = [p, floorAt(120)];
  run(world, 3, undefined, dt);
  assert.equal(sides(p), "down");
  near(p.vy, 0, "立っているあいだ vy がたまらない", 1e-9);
  p.vy = -650;
  let top = p.y;
  run(world, Math.ceil(1.2 / dt), () => (top = Math.min(top, p.y)), dt);
  near(80 - top, 650 ** 2 / 3000, `dt ${dt} のジャンプの高さ`, 0.4);
  near(p.y, 80, "また床に立つ");
}
{
  const free = make("box", 0, 0, 40, 40, { gravity: 600 });
  run([free], 60);
  near(free.y, 300, "blocked でなくても落ちる");
  const up = player(0, 300, { gravity: -900 });
  run([up, floorAt(0)], 120);
  near(up.y, 40, "マイナスの重力なら天井に立つ");
  assert.equal(sides(up), "up");
}

// ---- はね返り ----
for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
  const b = ball(0, 100, 20, { gravity: 1500, bounce: 1 });
  let top = Infinity;
  let hits = 0;
  const watch = (i) => {
    if (i * dt > 15) top = Math.min(top, b.y);
    if (b._contacts.length > 0) hits += 1;
  };
  run([b, floorAt(520)], Math.round(20 / dt), watch, dt);
  assert.ok(hits > 8, "はね返ったフレームは contacts に入る");
  near(top, 100, `bounce: 1 なら同じ高さまで戻る（dt ${dt}）`, 5);
}
{
  const b = ball(0, 100, 20, { gravity: 1500, bounce: 0.6 });
  const world = [b, floorAt(520)];
  let rising = false;
  let top = Infinity;
  run(world, 90, () => {
    if (b.vy < 0) rising = true;
    if (rising) top = Math.min(top, b.y);
  });
  near(480 - top, 380 * 0.36, "0.6 倍の速さなら、高さは 0.36 倍", 2);
  run(world, 400);
  near(b.vy, 0, "最後は止まる", 1e-9);
  const y = b.y;
  run(world, 60, () => {
    near(b.y, y, "止まったあと震えない", 1e-6);
    assert.equal(sides(b), "down");
  });
}
// 重力のないボール: 遅くても止まらず、部屋の中を同じ速さで動き続ける
for (const speed of [5, 400, 3000]) {
  const b = ball(200, 200, 10, { vx: speed, vy: speed * 0.7, bounce: 1 });
  const room = [
    wall(-20, 200, 40, 500),
    wall(420, 200, 40, 500),
    wall(200, -20, 500, 40),
    wall(200, 420, 500, 40),
  ];
  run([b, ...room], 1200);
  near(Math.hypot(b.vx, b.vy), Math.hypot(speed, speed * 0.7), "速さが変わらない", 1e-6);
  assert.ok(b.x > 0 && b.x < 400 && b.y > 0 && b.y < 400);
}
{
  // 止まっている球を、動いてきた壁がはじく
  const b = ball(200, 0, 10, { bounce: 1 });
  run([b, wall(100, 0, 20, 200, { vx: 300 })], 60);
  near(b.vx, 600, "壁から見て同じ速さで離れる", 1e-6);
  // 上がる床の上でも、はねる物が落ち着いて運ばれる
  const lift = wall(0, 600, 400, 20, { vx: 20, vy: -60 });
  const c = ball(0, 500, 20, { gravity: 1500, bounce: 0.5 });
  run([c, lift], 300);
  near(c.y, lift.y - 30, "上がる床の上で落ち着く", 0.5);
  assert.equal(sides(c), "down");
  const gap = c.x - lift.x;
  run([c, lift], 30);
  near(c.x - lift.x, gap, "横にも運ばれる");
}

// ---- はね返りは、物と壁の大きいほう ----
for (const [own, floorBounce, ratio] of [
  [0, 0.8, 0.8],
  [0.8, 0, 0.8],
  [0.3, 0.8, 0.8],
  [0.8, 0.3, 0.8],
]) {
  const b = ball(0, 100, 20, { gravity: 1500, bounce: own });
  const floor = wall(0, 520, 400, 40, { bounce: floorBounce });
  while (b._contacts.length === 0) run([b, floor], 1);
  near(b.vy, -Math.sqrt(2 * 1500 * 380) * ratio, `bounce ${own} と ${floorBounce}`, 1);
}
{
  // bounce のない物は、はねる床からふつうの床に移ると止まる
  const p = player(0, 0, { gravity: 1500 });
  const world = [p, wall(0, 200, 100, 40, { bounce: 1 }), wall(300, 200, 400, 40)];
  run(world, 120);
  assert.ok(Math.abs(p.vy) > 0, "トランポリンの上では、はね続ける");
  p.x = 300;
  run(world, 120);
  near(p.vy, 0, "ふつうの床では止まる", 1e-9);
  assert.equal(sides(p), "down");
}

// ---- contacts の speed: ぶつかった瞬間だけ、壁に向かっていた速さが入る ----
for (const bounce of [0, 0.5]) {
  for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
    const p = player(0, 100, { gravity: 1500, vx: 200, bounce });
    const world = [p, wall(0, 520, 4000, 40)];
    while (p._contacts.length === 0) run(world, 1, undefined, dt);
    // 380px 落ちた速さ。横の速さ 200 は入らない
    near(p._contacts[0].speed, Math.sqrt(2 * 1500 * 380), `着地の速さ（dt ${dt}）`, 1);
    if (bounce === 0) {
      run(
        world,
        30,
        (i) => i > 0 && assert.equal(p._contacts[0].speed, 0, "立っているあいだは 0"),
        dt,
      );
    }
  }
}
{
  // 壁に押しつけたまま、並んだ壁にそって動いても、鳴り続けない
  const p = player(100, 0);
  const tiles = Array.from({ length: 30 }, (_, i) => wall(200, i * 40, 40, 40));
  let hits = 0;
  run([p, ...tiles], 90, () => {
    p.vx = 300;
    p.vy = 400;
    if (p._contacts.some((c) => c.speed > 0)) hits += 1;
  });
  assert.equal(hits, 1);
  // 止まっている物に壁がぶつかってきたときは、壁の速さ
  for (const x of [200, 203]) {
    const still = player(x, 0);
    const world = [still, wall(100, 0, 20, 200, { vx: 300 })];
    let max = 0;
    run(world, 60, () => (max = Math.max(max, ...still._contacts.map((c) => c.speed))));
    near(max, 300, "動く壁にぶつかられた速さ", 1e-6);
    assert.equal(still._contacts[0].speed, 0, "押され続けているあいだは 0");
  }
}

// ---- 空気の抵抗・上限・回転 ----
for (const dt of [1 / 144, 1 / 30]) {
  const o = make("box", 0, 0, 40, 40, { vx: 400, drag: 0.25, spin: 180 });
  run([o], Math.round(1 / dt), undefined, dt);
  near(o.vx, 100, "1秒で 0.25 倍");
  near(o.angle, 180, "1秒で 180 度");
}
{
  const o = make("box", 0, 0, 40, 40, { vx: 600, vy: 800, maxSpeed: 500 });
  run([o], 1);
  near(o.vx, 300, "向きは変わらない");
  near(o.vy, 400);
  const f = make("box", 0, 0, 40, 40, { gravity: 1500, maxSpeed: 500 });
  run([f], 120);
  near(f.vy, 500, "落ちる速さも上限まで");
  // 床の上で回る物は、外側の四角で止まるのでめり込まない
  const floor = floorAt(120);
  const s = player(100, 60, { gravity: 1500, spin: 90 });
  run([s, floor], 200, (i) => {
    if (i > 0)
      assert.ok(
        s._area().y + 20 <= 100.01 && !areasHit({ ...s._area(), w: 39.9, h: 39.9 }, floor._area()),
      );
  });
}

console.log("physics: OK");
