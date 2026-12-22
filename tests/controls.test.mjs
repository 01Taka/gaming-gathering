// 使う操作（controls）の決まりごとのテスト
import assert from "node:assert/strict";

import {
  checkPackage,
  CONTROL_KINDS,
  CONTROLS,
  controlKinds,
  controlsText,
  controlsWith,
  controlsWithout,
  readMeta,
} from "../apps/studio/rules.js";
import * as engine from "../packages/engine/src/controls.ts";

// エンジンと制作ページのテンプレートは同じ
assert.deepEqual(engine.CONTROLS, CONTROLS);
assert.deepEqual(CONTROLS.all, Object.keys(CONTROL_KINDS));

// 書いていない・まちがっているときは全部使える
assert.deepEqual(controlKinds("move-space"), ["move", "space"]);
assert.deepEqual(controlKinds(""), CONTROLS.all);
assert.deepEqual(controlKinds("toString"), CONTROLS.all);
assert.deepEqual([...engine.kindsOf(undefined)], CONTROLS.all);
assert.equal(engine.isControls("toString"), false);
assert.equal(engine.kindOfButton("left"), "move");
assert.equal(engine.kindOfButton("shift"), "shift");
assert.equal(controlsText("space-mouse"), "スペース・マウス・タッチ");

// 足すときは、いちばん少ないテンプレート
assert.equal(controlsWith("move", "space"), "move-space");
assert.equal(controlsWith("space", "shift"), "space-shift");
assert.equal(controlsWith("move-space", "mouse"), "all");

// 使っていない操作をはずす。そのテンプレートがなければ減らさない
assert.equal(controlsWithout("move-space-shift", ["shift"]), "move-space");
assert.equal(controlsWithout("all", ["space", "shift"]), "move-mouse");
assert.equal(controlsWithout("all", ["shift"]), "");
assert.equal(controlsWithout("move", ["move"]), "");
assert.equal(controlsWithout("move-space", []), "");

// 提出のチェック
const check = (line) => {
  const code = `GG.defineGame({ api: 1, title: "t", ${line} setup(g) {} });`;
  return checkPackage([{ name: "game.js", data: new TextEncoder().encode(code) }]);
};
assert.equal(readMeta('GG.defineGame({ controls: "move", setup() {} });').controls, "move");
assert.deepEqual(check('controls: "move",').errors, []);
assert.deepEqual(check('controls: "move",').warnings, []);
assert.match(check("").warnings[0], /controls/);
assert.match(check('controls: "jump",').errors[0], /jump/);

console.log("controls: ok");
