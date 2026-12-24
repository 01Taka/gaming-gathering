// サムネイルのタブで変える、タイトル画面の名前・説明・操作の説明
import {
  CONTROL_NAMES,
  type ControlIcon,
  parseSetup,
  readMeta,
  setControlTexts,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { noteEdits, setLock, type Texts, textsIn } from "./control-texts.ts";
import { madeByStudio, warnPasteMistake } from "./paste.ts";
import { editDraft, getStudio, setDraft, setStudio } from "./state.ts";
import { toast } from "./ui.ts";
import { editSameVersion } from "./versions.ts";

export type ThumbTexts = { title: string; description: string; controls: Texts };
const LABELS = { title: "名前", description: "説明" };
const ICONS = Object.keys(CONTROL_NAMES) as ControlIcon[];

/** 今の名前・説明・操作の説明 */
function thumbTexts(): ThumbTexts {
  const { code } = getStudio().draft;
  const { title, description } = readMeta(code);
  return { title, description, controls: textsIn(code) };
}

/** 直したところをコードに書き戻す。次にゲームへ戻ったら、新しいタイトル画面から動かし直す */
function writeTexts({ controls = {}, ...names }: Partial<ThumbTexts>) {
  const { code, controlTexts } = getStudio().draft;
  setDraft({ controlTexts: noteEdits(controlTexts, code, controls) });
  editSameVersion(setMetaFields(setControlTexts(code, controls), names));
  setStudio({ titleChanged: true });
}

/** 手で直したとき */
export function editThumb(fields: Partial<ThumbTexts>) {
  setStudio({ thumbUndo: null }); // 手で直した分まで戻さないように
  // 名前や操作の説明がないと、エンジンが動かない
  if (fields.title !== "" && !Object.values(fields.controls ?? {}).includes("")) writeTexts(fields);
}

/** 操作の説明をロックする・外す */
export function lockControl(icon: ControlIcon, locked: boolean) {
  const { code, controlTexts } = getStudio().draft;
  editDraft({ controlTexts: setLock(controlTexts, code, icon, locked) });
}

/** ロックしてある操作 */
export function lockedIcons(): ControlIcon[] {
  const { controlTexts } = getStudio().draft;
  return ICONS.filter((icon) => controlTexts[icon]?.locked);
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
      "これはゲームのコードです。ここでは名前・説明・操作の説明だけを変えられます。\nゲームのコードは、上の「📋 貼り付けて実行」で貼ってください。",
    );
    return;
  }
  const answer = parseSetup(text) ?? {};
  const before = thumbTexts();
  const fields: Partial<ThumbTexts> = {};
  const changed: string[] = [];
  for (const key of ["title", "description"] as const)
    if (answer[key] && answer[key] !== before[key]) {
      fields[key] = answer[key];
      changed.push(LABELS[key]);
    }
  // この作品で使っていない操作と、ロックした操作は変えない
  const controls: Texts = {};
  const refused: string[] = [];
  const locked = lockedIcons();
  for (const icon of ICONS) {
    if (!answer[icon] || answer[icon] === before.controls[icon]) continue;
    if (before.controls[icon] === undefined || locked.includes(icon))
      refused.push(CONTROL_NAMES[icon]);
    else controls[icon] = answer[icon];
  }
  if (Object.keys(controls).length) {
    fields.controls = controls;
    changed.push("操作の説明");
  }
  const why = `${refused.join("・")}の説明は、ロックしているか、この作品で使っていない操作なので、変えていません。`;
  if (!changed.length) {
    await warnPasteMistake(
      refused.length
        ? `${why}\n使うキーを変えたいときは、ゲームを作ったチャットで頼んでください。`
        : Object.keys(answer).length
          ? "今のサムネイルと同じ内容だったので、何も変えていません。"
          : "名前・説明・操作の説明が見つかりませんでした。\n「修正依頼をコピー」した文章への AI の答えを、コードブロックごとコピーして貼り付けてください。",
    );
    return;
  }
  writeTexts(fields);
  setStudio({ thumbUndo: before });
  toast(
    `サムネイルの${changed.join("・")}を変えました${refused.length ? `。${why}` : ""}`,
    refused.length ? 8000 : undefined,
  );
}

/** 「貼り付ける前に戻す」 */
export function undoThumb() {
  const { thumbUndo } = getStudio();
  if (!thumbUndo) return;
  setStudio({ thumbUndo: null });
  writeTexts(thumbUndo);
  toast("貼り付ける前に戻しました");
}
