// 遊んでいる作品のことを、AI に貼れる文章にする
import { CONTROL_NAMES, type ControlInput, linesAround } from "../../packages/shared/src/index.ts";
import type { BlockedInput, GameError } from "./state.ts";

const ASK_ALL =
  "直した game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。";

/** 止まったゲームの修正依頼 */
export function errorText({ messageForAi, message, line }: GameError, code: string): string {
  const lines = [
    "game.js を実行したら次のエラーが出ました。",
    "",
    `エラー: ${messageForAi ?? message}`,
  ];
  const around = line ? linesAround(code, line) : "";
  if (around) lines.push("", "場所（→ の行。前後の行も付けています）:", "```js", around, "```");
  lines.push(
    "",
    "エラーの原因を直して、game.js の全文を、メモ（#GG-NOTES）付きで1つのコードブロックで出力してください。直したところはメモの「バグ修正」に書いてください。",
  );
  return lines.join("\n");
}

/** controls に書き足すときの書き方 */
const CONTROL_FORMS: Record<ControlInput, string> = {
  horizontal: 'move: { horizontal: "左右の説明" }（上下も使うなら vertical も書く）',
  vertical: 'move: { vertical: "上下の説明" }（左右も使うなら horizontal も書く）',
  space: 'space: "説明"',
  shift: 'shift: "説明"',
  drag: 'drag: "説明"',
  click: 'click: "説明"',
};

/** 効かない操作の修正依頼 */
export function blockedInputText({ input, used }: BlockedInput): string {
  const name = CONTROL_NAMES[input];
  const form = CONTROL_FORMS[input];
  const request = used
    ? `${name}の操作をしても効きません。コードでは使おうとしていますが、controls に書いていないので効かないようです。必要な操作なら controls に ${form} を足してください。なくても遊べるなら、controls はそのままにして、その操作を使うコードと画面の説明を消してください。`
    : `${name}でも操作できるようにしたいです。controls に ${form} を足して、その操作を使うコードを足してください。何に使うかは、このゲームに合うように決めてください。`;
  return `${request}\n\n${ASK_ALL}`;
}

/** マウスとキーの両方を使う作品を、片方だけにする依頼 */
export const ONE_INPUT_TEXT = `文化祭で遊んでもらいやすいように、マウスだけ、またはキーボードだけで遊べるゲームにしてください。どちらにするかは、このゲームのおもしろさが残るほうを選んでください。controls も、いちばん少ないものに書き直してください。

${ASK_ALL}`;

/** 画面にある物1つ（エンジンの snapshot） */
type SnapshotObject = {
  no: number;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hitbox?: string;
  layer: number;
  visible: boolean;
  alpha: number;
  physics?: string;
  notes: string[];
};
export type Snapshot = { phase: string; time: number; objects?: SnapshotObject[] };

const PHASE_NAMES: Record<string, string> = {
  play: "プレイ中",
  ending: "終わった直後",
  result: "結果画面",
  error: "エラーで停止",
};
const OBJECTS_MAX = 60;

/** 画面の状態（「ゲームがバグった」の依頼に入れる） */
export function snapshotText({ phase, time, objects: all = [] }: Snapshot): string {
  const objects = all.slice(0, OBJECTS_MAX);
  const lines = [
    `## おかしな場面の画面の状態（開始から ${time} 秒、${PHASE_NAMES[phase] || phase}）`,
    "",
    "### 画面にある物（作った順。layer が大きいほど手前、同じ layer なら後に作ったほうが手前）",
    "「大きさ」は見た目、「当たり判定」はぶつかったかを調べるときに使う形と大きさです（hitbox で変えられます）。",
  ];
  for (const o of objects) {
    const hidden = !o.visible ? "・非表示" : o.alpha < 1 ? `・alpha ${o.alpha}` : "";
    const physics = o.physics ? ` ${o.physics}` : "";
    lines.push(
      `#${o.no} ${o.label}  位置(${o.x}, ${o.y}) 大きさ ${o.w}×${o.h} 当たり判定 ${o.hitbox ?? "-"} layer ${o.layer}${hidden}${physics}`,
    );
  }
  if (all.length > objects.length) lines.push(`…ほか ${all.length - objects.length} 個`);
  const notes = objects.flatMap((o) => o.notes.map((n) => `- #${o.no} ${o.label}: ${n}`));
  lines.push("", "### 自動で気づいたこと", ...(notes.length ? notes : ["- 特になし"]));
  return lines.join("\n");
}
