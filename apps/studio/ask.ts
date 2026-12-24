// 確認・警告・入力の画面（ChoiceDialog.tsx）を出す。ブラウザの alert・confirm・prompt は使わない（見た目をそろえるため）
import { getStudio, setStudio } from "./state.ts";

export type Choice = { label: string; value: string; look?: "primary" | "danger" };

/** 答えを待っている画面 */
export type Asking = {
  message: string;
  choices: Choice[];
  /** 文字を入れてもらう欄を出す（answer には、入れた文字が届く） */
  input?: boolean;
  resolve: (value: string | null) => void;
};

/** 前に出した画面。閉じるまで、次の画面は待つ（答える前の確認が消えないように） */
let last: Promise<unknown> = Promise.resolve();

function show(content: Omit<Asking, "resolve">): Promise<string | null> {
  const shown = last.then(
    () => new Promise<string | null>((resolve) => setStudio({ asking: { ...content, resolve } })),
  );
  // 画面がいったん閉じてから、次を出す
  last = shown.then(() => new Promise((next) => setTimeout(next)));
  return shown;
}

/** 出している画面に答える。null は、選ばずに閉じたとき */
export function answer(value: string | null) {
  const { asking } = getStudio();
  setStudio({ asking: null });
  asking?.resolve(value);
}

/** ボタンを並べて選んでもらい、押されたボタンの値を返す。閉じたら "cancel" */
export const ask = async (message: string, choices: Choice[]): Promise<string> =>
  (await show({ message, choices })) ?? "cancel";

/** 知らせるだけの画面（alert の代わり） */
export async function notify(message: string) {
  await show({ message, choices: [{ label: "閉じる", value: "ok", look: "primary" }] });
}

/** 進めてよいか確かめる（confirm の代わり）。label は進めるボタンの言葉、danger は元に戻せないもの */
export async function askOk(message: string, label: string, { danger = false } = {}) {
  const answer = await ask(message, [
    { label, value: "ok", look: danger ? "danger" : "primary" },
    { label: "やめる", value: "cancel" },
  ]);
  return answer === "ok";
}

/** 1行の文字を入れてもらう（prompt の代わり）。やめたら null */
export const askText = (message: string) => show({ message, choices: [], input: true });
