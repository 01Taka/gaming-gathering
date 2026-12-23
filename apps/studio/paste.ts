// クリップボードからの貼り付けと、取り違えの見分け
import { ask } from "./ask.ts";
import { THUMB_MARK } from "./prompts.ts";
import { setStudio } from "./state.ts";
import { copiedByStudio } from "./ui.ts";

/** コピーしてある文章を読んで then に渡す。読めないブラウザでは、貼り付け用の欄（PasteDialog.tsx）を出す */
export async function readPasted(then: (text: string) => void) {
  const text = await navigator.clipboard.readText().catch(() => "");
  if (text.trim()) then(text);
  else setStudio({ pasteInto: then });
}

/** AI に送る文章の目印（読み込み直したあとでも見分けられるように） */
const PROMPT_MARKS = [
  "ここまでが説明書です",
  "game.js を実行したら次のエラーが出ました",
  "メモ（#GG-NOTES）付きで1つのコードブロックで出力してください",
  "のコードは使いません。",
  THUMB_MARK,
];

/** 制作ページで作った文章なら、その種類（素材の名前なら "asset"、AI に送る文章なら "prompt" など） */
export function madeByStudio(text: string): string | null {
  const t = text.trim();
  const copied = copiedByStudio.find((c) => c.text === t);
  return copied?.kind ?? (PROMPT_MARKS.some((m) => t.includes(m)) ? "prompt" : null);
}

/** 貼り付けをやめたことを知らせる */
export const warnPasteMistake = (message: string) =>
  ask(message, [{ label: "わかった（貼り付けをやめる）", value: "ok", look: "primary" }]);
