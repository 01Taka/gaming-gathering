// 当たり判定の計算（packages/engine/src/hitbox.ts）のテスト。回転した四角・カプセルも見る
import assert from "node:assert/strict";

import { areaBounds, areaOf, areasHit, outline } from "../packages/engine/src/hitbox.ts";

const box = (x, y, w, h, deg = 0) => areaOf({ shape: "box", size: 1, x: 0, y: 0 }, x, y, w, h, deg);
const circle = (x, y, r) => areaOf({ shape: "circle", size: 1, x: 0, y: 0, r }, x, y, 0, 0);
const capsule = (x, y, w, h, deg = 0) =>
  areaOf({ shape: "capsule", size: 1, x: 0, y: 0 }, x, y, w, h, deg);

// 回していないとき（今までと同じ）
assert.equal(areasHit(box(0, 0, 100, 20), box(60, 0, 30, 30)), true);
assert.equal(areasHit(box(0, 0, 100, 20), box(70, 0, 30, 30)), false);
assert.equal(areasHit(box(0, 0, 100, 20), circle(0, 25, 16)), true);
assert.equal(areasHit(box(0, 0, 100, 20), circle(0, 25, 10)), false);

// 細長い四角を 90 度回すと、縦長になる
assert.equal(areasHit(box(0, 0, 200, 20, 90), circle(80, 0, 10)), false, "横にはもうない");
assert.equal(areasHit(box(0, 0, 200, 20, 90), circle(0, 80, 10)), true, "縦に伸びている");
assert.equal(areasHit(box(0, 0, 200, 20, 90), box(0, 90, 10, 10)), true);
assert.equal(areasHit(box(0, 0, 200, 20, 90), box(90, 0, 10, 10)), false);

// 45 度: 斜めの線の上は当たり、線から離れた角は当たらない
assert.equal(areasHit(box(0, 0, 200, 10, 45), circle(50, 50, 5)), true);
assert.equal(areasHit(box(0, 0, 200, 10, 45), circle(50, -50, 5)), false);
assert.equal(areasHit(box(0, 0, 200, 10, 45), box(60, -60, 20, 20)), false);
assert.equal(areasHit(box(0, 0, 200, 10, 45), box(60, 60, 20, 20)), true);
assert.equal(areasHit(box(0, 0, 200, 10, 45), box(0, 0, 200, 10, -45)), true, "X の形");

// カプセルも回る
assert.equal(areasHit(capsule(0, 0, 200, 40, 90), circle(0, 95, 10)), true);
assert.equal(areasHit(capsule(0, 0, 200, 40, 90), circle(95, 0, 10)), false);

// 中心からのずれも回る
const shifted = areaOf({ shape: "circle", size: 1, x: 50, y: 0, r: 5 }, 0, 0, 0, 0, 90);
assert.ok(Math.abs(shifted.x) < 1e-9 && Math.abs(shifted.y - 50) < 1e-9);

// 囲む四角と外形
const b = areaBounds(box(0, 0, 200, 20, 90));
assert.ok(Math.abs(b.left + 10) < 1e-9 && Math.abs(b.bottom - 100) < 1e-9);
assert.equal(outline(box(0, 0, 10, 10)).length, 4);
assert.ok(outline(capsule(0, 0, 100, 20, 30)).length > 4);

console.log("hitbox: OK");
