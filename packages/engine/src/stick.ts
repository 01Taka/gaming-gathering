// スマホのスティックとボタンの計算。画面には触れないので、そのままテストできる
import { textWidth } from "../../shared/src/control-icons.ts";
import type { ControlItem } from "../../shared/src/controls.ts";
import { phrases, wrapText } from "../../shared/src/title-screen.ts";
import type { ButtonName } from "./types.ts";

/** スティックが入る方向（度。右が 0、下が 90）。作品が使わない方向には入らない */
export function stickAngles(items: ControlItem[]): number[] {
  const has = (icon: string) => items.some((item) => item.icon === icon);
  if (has("move")) return [0, 45, 90, 135, 180, 225, 270, 315];
  if (has("horizontal") && has("vertical")) return [0, 90, 180, 270];
  if (has("horizontal")) return [0, 180];
  return has("vertical") ? [90, 270] : [];
}

/** 入れるのに必要な傾きと、入ったあとに抜ける傾き（1 がふち）。差を付けて、境目でふらつかないようにする */
const ENTER = 0.3;
const LEAVE = 0.2;
/** 隣の方向へは、境目をこの角度だけこえてから移る */
const STICKY = 7;

const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** 指の位置（中心から。1 がふち）から、入る方向を決める。入らなければ null。current は今入っている方向 */
export function pickAngle(
  angles: number[],
  x: number,
  y: number,
  current: number | null,
): number | null {
  // 左右だけの作品では、指が上下にずれても効くように、使う向きだけを見る
  const dx = angles.some((a) => a % 180 !== 90) ? x : 0;
  const dy = angles.some((a) => a % 180 !== 0) ? y : 0;
  if (!angles.length || Math.hypot(dx, dy) < (current === null ? ENTER : LEAVE)) return null;
  const finger = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (current !== null && gap(finger, current) <= 180 / angles.length + STICKY) return current;
  return angles.reduce((best, a) => (gap(finger, a) < gap(finger, best) ? a : best));
}

/** その方向で押すボタン。ななめは2つ */
export function buttonsAt(angle: number | null): ButtonName[] {
  if (angle === null) return [];
  const buttons: ButtonName[] = [];
  if (gap(angle, 0) < 90) buttons.push("right");
  if (gap(angle, 180) < 90) buttons.push("left");
  if (gap(angle, 90) < 90) buttons.push("down");
  if (gap(angle, 270) < 90) buttons.push("up");
  return buttons;
}

const LARGEST = 19;
const SMALLEST = 11;
const HOLD = /^長押しで[、\s]*/;

/** 丸いボタンに入れる文字。「長押しで」は別に小さく出す。入らなければ outside を true にして、ボタンの下に出す */
export function buttonLabel(text: string, diameter: number) {
  const rest = text.replace(HOLD, "");
  const hold = rest !== "" && rest !== text;
  const main = hold ? rest : text;
  const width = diameter * 0.8;
  const height = diameter * 0.62 - (hold ? 12 : 0);
  for (let size = LARGEST; size >= SMALLEST; size--) {
    if (phrases(main).some((p) => textWidth(p.trimEnd(), size) > width)) continue;
    const lines = wrapText(main, size, width);
    if (lines.length * size * 1.2 <= height) return { hold, size, lines, outside: false };
  }
  return { hold, size: SMALLEST, lines: [main], outside: true };
}
