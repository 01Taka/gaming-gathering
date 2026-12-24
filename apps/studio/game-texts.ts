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

/** 画面にある物1つ（エンジンの describeObjects） */
type ScreenObject = {
  no: number;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  hitbox?: string;
  layer: number;
  visible: boolean;
  alpha: number;
  physics?: string;
  notes: string[];
};

type PlayEvent = { t: number; real: number; text: string; early?: true };

/** ゲームから離れたか遊び終わった瞬間の記録（エンジンの play-log.ts）。t はゲームの時間、real は実際の時間（秒） */
export type PlayRecord = {
  time: number;
  real: number;
  events: PlayEvent[];
  /** 最後に BGM を鳴らし始めたとき（10秒より前でも届く） */
  music?: PlayEvent | null;
  notices: { text: string; t: number }[];
  objects: ScreenObject[];
};

const OBJECTS_MAX = 60;
const EVENTS_MAX = 80;
/** ゲームの時計がこれだけ遅れたら、音とのズレの手がかりとして伝える（秒） */
const LATE_SEC = 0.3;

/** 直前10秒の記録（「ゲームがバグった」の依頼に入れる） */
export function recordText(record: PlayRecord): string {
  const { time, real, events, music, notices, objects: all } = record;
  const objects = all.slice(0, OBJECTS_MAX);
  const late = real - time > LATE_SEC;
  const found = [
    ...(late
      ? [
          `ゲームの時計（g.time・g.wait・g.every・dt）が、実際の時間より ${(real - time).toFixed(1)} 秒遅れている（ゲーム ${time} 秒、実際 ${real} 秒）。処理が重いか、途中で別の画面に移ったため。BGM は実際の時間で進むので、ゲームの動きとズレる`,
        ]
      : []),
    ...notices.map((n) => `${n.text}（${n.t} 秒に気づいた）`),
    ...objects.flatMap((o) =>
      o.notes
        .filter((n) => !notices.some((seen) => seen.text === `${o.label}: ${n}`))
        .map((n) => `最後の場面の #${o.no} ${o.label}: ${n}`),
    ),
  ];
  const shown = events.slice(-EVENTS_MAX);
  const line = (e: PlayEvent) =>
    `${e.early ? "開始前（カウントダウン中）" : `${e.t.toFixed(2)}秒${late ? `（実際は ${e.real.toFixed(2)}秒）` : ""}`} ${e.text}`;
  const inShown = (e: PlayEvent) => shown.some((s) => s.t === e.t && s.text === e.text);
  const lines = [
    "## 自動で気づいたこと（バグとは関係ないものもあります）",
    ...(found.length ? found.map((f) => `- ${f}`) : ["- 特になし"]),
    "",
    `## 直前10秒の記録（開始から ${time} 秒で終わり）`,
    ...(music && !inShown(music) ? [line(music)] : []),
    ...(shown.length < events.length ? [`…前の ${events.length - shown.length} 件は省略`] : []),
    ...shown.map(line),
    ...(shown.length ? [] : ["記録された出来事はありません"]),
    "",
    "## 最後の場面にあった物（作った順。layer が大きいほど手前、同じ layer なら後に作ったほうが手前）",
    "「大きさ」は見た目、「当たり判定」はぶつかったかを調べるときに使う形と大きさです（hitbox で変えられます）。画面は 1280×720 です。",
  ];
  for (const o of objects) {
    const hidden = !o.visible ? "・非表示" : o.alpha < 1 ? `・alpha ${o.alpha}` : "";
    const speed = o.vx || o.vy ? ` 速さ(${o.vx}, ${o.vy})` : "";
    const physics = o.physics ? ` ${o.physics}` : "";
    lines.push(
      `#${o.no} ${o.label}  位置(${o.x}, ${o.y})${speed} 大きさ ${o.w}×${o.h} 当たり判定 ${o.hitbox ?? "-"} layer ${o.layer}${hidden}${physics}`,
    );
  }
  if (all.length > objects.length) lines.push(`…ほか ${all.length - objects.length} 個`);
  return lines.join("\n");
}
