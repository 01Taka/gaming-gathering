// 作品が使う操作（game.js の controls）の決まり。エンジン・制作ページ・サイトで共通

/** 操作の種類。move は上下左右の4つをまとめたもの、mouse はタッチもふくむ */
export type ControlKind = "move" | "space" | "shift" | "mouse";

/** 操作の種類の名前 */
export const CONTROL_KINDS: Record<ControlKind, string> = {
  move: "移動（矢印・WASD）",
  space: "スペース",
  shift: "シフト",
  mouse: "マウス・タッチ",
};

/** 作品が使う操作のテンプレート。1つ選んで game.js の controls に書く */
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

export function isControls(value: unknown): value is string {
  return typeof value === "string" && Object.hasOwn(CONTROLS, value);
}

/** 作品が使う操作の種類。書いていない・まちがっているときは全部 */
export function controlKinds(controls: unknown): ControlKind[] {
  return isControls(controls) ? CONTROLS[controls] : CONTROLS.all;
}

/** 画面に出す文（例「移動（矢印・WASD）・スペース」） */
export function controlsText(controls: unknown): string {
  return controlKinds(controls)
    .map((k) => CONTROL_KINDS[k])
    .join("・");
}

/** 操作の種類ごとの、キーの絵に書く文字 */
export const KEY_LABELS: Record<ControlKind, string[]> = {
  move: ["←", "→", "↑", "↓"],
  space: ["スペース"],
  shift: ["シフト"],
  mouse: ["マウス"],
};

/** 使う操作を、キーの絵に書く文字にする */
export const keyLabels = (controls: unknown): string[] =>
  controlKinds(controls).flatMap((k) => KEY_LABELS[k]);

/** 今の操作に kind を足せる、いちばん少ないテンプレート */
export function controlsWith(controls: unknown, kind: ControlKind): string {
  const need = [...controlKinds(controls), kind];
  return Object.keys(CONTROLS)
    .filter((name) => need.every((k) => CONTROLS[name].includes(k)))
    .sort((a, b) => CONTROLS[a].length - CONTROLS[b].length)[0];
}
