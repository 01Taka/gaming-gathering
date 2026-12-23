// 作品が使う操作（game.js の controls）。書いていない操作は効かない
import type { ControlInput } from "../../shared/src/controls.ts";
import type { ButtonName } from "./types";

export function inputOfButton(name: ButtonName): ControlInput {
  if (name === "left" || name === "right") return "horizontal";
  if (name === "up" || name === "down") return "vertical";
  return name;
}
