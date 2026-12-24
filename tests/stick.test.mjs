// スマホのスティックとボタンの計算（packages/engine/src/stick.ts）のテスト
import assert from "node:assert/strict";

import {
  buttonLabel,
  buttonsAt,
  knobAt,
  pickAngle,
  stickAngles,
} from "../packages/engine/src/stick.ts";
import { controlItems } from "../packages/shared/src/index.ts";

const angles = (controls) => stickAngles(controlItems(controls));
const eight = angles({ move: "移動" });
const four = angles({ move: { horizontal: "移動", vertical: "回す" } });
const sides = angles({ move: { horizontal: "移動" } });
const upDown = angles({ move: { vertical: "移動" } });
assert.equal(eight.length, 8);
assert.deepEqual(four, [0, 90, 180, 270]);
assert.deepEqual(sides, [0, 180]);
assert.deepEqual(upDown, [90, 270]);
assert.deepEqual(angles({ space: "跳ぶ" }), []);

/** 角度と傾きから、入る方向 */
const at = (set, deg, tilt = 0.8, current = null) => {
  const rad = (deg * Math.PI) / 180;
  return pickAngle(set, Math.cos(rad) * tilt, Math.sin(rad) * tilt, current);
};

// いちばん近い方向に入る。遊びの中では入らず、入ったあとは少し戻しても抜けない
assert.equal(at(eight, 50), 45);
assert.equal(at(eight, -50), 315);
assert.equal(at(eight, 350), 0);
assert.equal(at(eight, 0, 0.25), null);
assert.equal(at(eight, 0, 0.25, 0), 0);
assert.equal(at(eight, 0, 0.1, 0), null);
// 境目（22.5 度）を少しこえるまで、今の方向のまま
assert.equal(at(eight, 25), 45);
assert.equal(at(eight, 25, 0.8, 0), 0);
assert.equal(at(eight, 32, 0.8, 0), 45);
assert.equal(at(eight, -32, 0.8, 0), 315);
// 4方向では、ななめに入らない
assert.equal(at(four, 40), 0);
assert.equal(at(four, 50), 90);
// 左右か上下に固定する向きを決めるときは、遊びが少し広く、ななめの近くでは決めない
const first = (deg, tilt = 0.8) => {
  const rad = (deg * Math.PI) / 180;
  return pickAngle(four, Math.cos(rad) * tilt, Math.sin(rad) * tilt, null, true);
};
assert.equal(first(0, 0.33), null);
assert.equal(first(0, 0.37), 0);
for (const deg of [45, 135, -45, -135, 36, 54, -126]) assert.equal(first(deg), null, `${deg} 度`);
assert.equal(first(34), 0);
assert.equal(first(56), 90);
assert.equal(first(146), 180);
assert.equal(first(-124), 270);
// 左右だけなら、指が上下にずれても効く。真上や真下では入らないが、そこから少し横へずらすと入る
assert.equal(at(sides, 60), 0);
assert.equal(at(sides, 120), 180);
assert.equal(at(sides, 90), null);
assert.equal(at(upDown, 300), 270);
assert.equal(pickAngle(sides, 0.12, -0.8, null), 0);
assert.equal(pickAngle(sides, -0.12, -0.8, 0), 180);
assert.equal(pickAngle(sides, 0.01, -0.8, 0), null);
assert.equal(pickAngle(sides, 0.12, 0, null), null); // 中心の近くでは、今までどおり遊びがある
assert.equal(pickAngle(upDown, 0.8, 0.12, null), 90);

// つまみ: ふだんは溝の上。2方向では、使わない向きにも少し動くが、入った側にある
assert.deepEqual(knobAt(four, 0, 0.8, 0.3), { x: 0.5, y: 0 });
const knob = knobAt(sides, 180, -0.1, -0.9);
assert.ok(knob.x < -0.3 && knob.y < -0.3 && Math.hypot(knob.x, knob.y) < 0.51);

assert.deepEqual(
  eight.map((a) => buttonsAt(a).join("+")),
  ["right", "right+down", "down", "left+down", "left", "left+up", "up", "right+up"],
);
assert.deepEqual(buttonsAt(null), []);

// ボタンの文字: 言葉の途中で切らない。「長押しで」は分ける。長すぎるときは外に出す
assert.deepEqual(buttonLabel("ジャンプ", 96), {
  hold: false,
  size: 19,
  lines: ["ジャンプ"],
  outside: false,
});
assert.deepEqual(buttonLabel("ジャンプ", 78).lines, ["ジャンプ"]);
const dive = buttonLabel("長押しで潜って補給", 78);
assert.ok(dive.hold && !dive.outside);
assert.deepEqual(dive.lines, ["潜って", "補給"]);
assert.equal(buttonLabel("長押しで", 96).hold, false);
const long = "まわりの敵をぜんぶ吹き飛ばすとても強い必殺技を出す";
assert.deepEqual(buttonLabel(long, 78).lines, [long]);
assert.ok(buttonLabel(long, 78).outside);

console.log("stick: ok");
