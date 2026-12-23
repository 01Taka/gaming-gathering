import { getStudio, setStudio } from "./state.ts";

export type Choice = { label: string; value: string; primary?: boolean };

/** ボタンを並べた確認の画面（ChoiceDialog.tsx）を出し、押されたボタンの値を返す。閉じたら "cancel" */
export function ask(message: string, choices: Choice[]): Promise<string> {
  answer("cancel"); // 前の確認が残っていたら、やめたことにする
  return new Promise((resolve) => setStudio({ asking: { message, choices, resolve } }));
}

export function answer(value: string) {
  const { asking } = getStudio();
  setStudio({ asking: null });
  asking?.resolve(value);
}
