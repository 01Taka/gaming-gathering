// サムネイルのタブで変える、タイトル画面の名前と説明
import { parseSetup, readMeta } from "../../packages/shared/src/index.ts";
import { madeByStudio, warnPasteMistake } from "./paste.ts";
import { getStudio, setStudio } from "./state.ts";
import { toast } from "./ui.ts";
import { editNames } from "./versions.ts";

export type ThumbTexts = { title: string; description: string };
const LABELS = { title: "名前", description: "説明" };

/** 今の名前と説明 */
function thumbTexts(): ThumbTexts {
  const { title, description } = readMeta(getStudio().draft.code);
  return { title, description };
}

/** 名前や説明をコードに書き戻す。次にゲームへ戻ったら、新しいタイトル画面から動かし直す */
function writeTexts(fields: Partial<ThumbTexts>) {
  editNames(fields);
  setStudio({ titleChanged: true });
}

/** 手で直したとき */
export function editThumb(fields: Partial<ThumbTexts>) {
  setStudio({ thumbUndo: null }); // 手で直した分まで戻さないように
  if (fields.title !== "") writeTexts(fields); // 名前がないとエンジンが動かない
}

/** サムネイルの修正依頼への答えを反映する。変えるのは、このタブに出ている項目だけ */
export async function pasteThumb(text: string) {
  if (madeByStudio(text)) {
    await warnPasteMistake(
      "今コピーされているのは、制作ページで作った「AI に送る文章」です。\n先に ChatGPT に送り、返ってきた答えをコピーしてから貼り付けてください。",
    );
    return;
  }
  if (/GG\s*\.\s*defineGame/.test(text)) {
    await warnPasteMistake(
      "これはゲームのコードです。ここでは名前・説明だけを変えられます。\nゲームのコードは、上の「📋 貼り付けて実行」で貼ってください。",
    );
    return;
  }
  const answer = parseSetup(text) ?? {};
  const before = thumbTexts();
  const fields: Partial<ThumbTexts> = {};
  for (const key of ["title", "description"] as const)
    if (answer[key] && answer[key] !== before[key]) fields[key] = answer[key];
  const changed = Object.keys(fields) as (keyof ThumbTexts)[];
  if (!changed.length) {
    await warnPasteMistake(
      Object.keys(answer).length
        ? "今のサムネイルと同じ内容だったので、何も変えていません。"
        : "名前・説明が見つかりませんでした。\n「修正依頼をコピー」した文章への AI の答えを、コードブロックごとコピーして貼り付けてください。",
    );
    return;
  }
  writeTexts(fields);
  setStudio({ thumbUndo: before });
  toast(`サムネイルの${changed.map((k) => LABELS[k]).join("・")}を変えました`);
}

/** 「貼り付ける前に戻す」 */
export function undoThumb() {
  const { thumbUndo } = getStudio();
  if (!thumbUndo) return;
  setStudio({ thumbUndo: null });
  writeTexts(thumbUndo);
  toast("貼り付ける前に戻しました");
}
