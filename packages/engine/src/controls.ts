// 作品が使う操作（game.js の controls）。テンプレートから1つ選び、書いていない操作は効かない
import type { ButtonName } from "./types";

/** 操作の種類。move は上下左右の4つをまとめたもの、mouse はタッチもふくむ */
export type ControlKind = "move" | "space" | "shift" | "mouse";

/** テンプレート。制作ページの CONTROLS（apps/studio/rules.js）と同じにする（tests/controls.test.mjs が確かめる） */
export const CONTROLS: Record<string, ControlKind[]> = {
  space: ["space"],
  mouse: ["mouse"],
  move: ["move"],
  "move-space": ["move", "space"],
  "move-space-shift": ["move", "space", "shift"],
  "space-shift": ["space", "shift"],
  "space-mouse": ["space", "mouse"],
  "move-mouse": ["move", "mouse"],
  all: ["move", "space", "shift", "mouse"],
};

/** 操作の種類ごとの、キーの絵に書く文字。制作ページの KEY_LABELS（rules.js）と同じにする */
export const KEY_LABELS: Record<ControlKind, string[]> = {
  move: ["←", "→", "↑", "↓"],
  space: ["スペース"],
  shift: ["シフト"],
  mouse: ["マウス"],
};

/** 使える操作。書いていない作品（前に作ったもの）は全部使える */
export function kindsOf(controls: unknown): ReadonlySet<ControlKind> {
  return new Set(isControls(controls) ? CONTROLS[controls] : CONTROLS.all);
}

export function isControls(value: unknown): value is string {
  return typeof value === "string" && Object.hasOwn(CONTROLS, value);
}

export function kindOfButton(name: ButtonName): ControlKind {
  return name === "space" || name === "shift" ? name : "move";
}
