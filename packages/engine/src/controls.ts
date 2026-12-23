// 作品が使う操作（game.js の controls）。テンプレートから1つ選び、書いていない操作は効かない
import { type ControlKind, controlKinds } from "../../shared/src/controls.ts";
import type { ButtonName } from "./types";

export { type ControlKind, CONTROLS, isControls, KEY_LABELS } from "../../shared/src/controls.ts";

/** 使える操作。書いていない作品（前に作ったもの）は全部使える */
export function kindsOf(controls: unknown): ReadonlySet<ControlKind> {
  return new Set(controlKinds(controls));
}

export function kindOfButton(name: ButtonName): ControlKind {
  return name === "space" || name === "shift" ? name : "move";
}
