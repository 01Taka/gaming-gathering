// 素材の「こうしたい」という変更（wishes）を足したり、やめたりする。
// 変更はコードに直接入れず、AI に頼む。貼り付けたコードが合うまで、違うところを目立たせる
import { LIMITS, OWN_ID_RE } from "../../packages/shared/src/index.ts";
import { askOk, notify } from "./ask.ts";
import { changeLines, current, hasCode, wishedAssets } from "./asset-state.ts";
import {
  dropWish,
  isImported,
  readWishes,
  unmetWishes,
  wishImport,
  wishStandIn,
  wishSwap,
} from "./asset-work.ts";
import type { Wishes } from "./db.ts";
import { formValues, setCopiedForm, setFormValues, SYNC_FORM } from "./prompt-form.ts";
import { buildAssetSyncPrompt } from "./prompts.ts";
import { editDraft, getStudio } from "./state.ts";
import { copyText, toast } from "./ui.ts";

/** コードともう合っている変更は覚えない */
function change(edit: (wishes: Wishes) => Wishes) {
  if (!hasCode()) {
    toast("先に「新しく作る」でゲームを作ってください", 4000, { warn: true });
    return;
  }
  const { base, wishes } = current();
  editDraft({ wishes: unmetWishes(base, edit(wishes)) });
}

/** もう1つ取り込めるか（入れ替えで使う素材も取り込むので、同じように数える）。だめなら知らせる */
function hasRoom(id: string): boolean {
  const { now } = current();
  if (!OWN_ID_RE.test(id) || isImported(now, id)) return true;
  if (Object.keys(now.standIns).length < LIMITS.assetCount) return true;
  notify(`1つの作品に取り込めるオリジナル素材は ${LIMITS.assetCount} 個までです`);
  return false;
}

export function importAsset(id: string) {
  if (hasRoom(id)) change((w) => wishImport(w, id, true));
}

export const stopImport = (id: string) => change((w) => wishImport(w, id, false));

export function swapAsset(from: string, to: string) {
  if (hasRoom(to)) change((w) => wishSwap(w, from, to));
}

export const setStandIn = (id: string, value: string | null) =>
  change((w) => wishStandIn(w, id, value));

/** 変更を1つやめて、今のコードに合わせる */
export const undoWish = (kind: keyof Wishes, id: string) => change((w) => dropWish(w, kind, id));

/** 変更を全部やめる。元に戻せないので、中身を見せて確かめる */
export async function discardWishes() {
  const lines = changeLines();
  const message = `まだゲームに入っていない変更（${lines.length} 件）を、すべてやめますか？ 元に戻せません。\n\n${lines
    .slice(0, 10)
    .map((text) => `・${text}`)
    .join("\n")}${lines.length > 10 ? `\nほか ${lines.length - 10} 件` : ""}`;
  if (await askOk(message, "変更をすべてやめる", { danger: true })) change(() => readWishes());
}

// ---------------- AI に頼む文章 ----------------

/** 「ついでに頼みたいこと」 */
export const extraWish = (state = getStudio()) => formValues(SYNC_FORM, state).wish ?? "";
export const setExtraWish = (wish: string) => setFormValues(SYNC_FORM, { wish });

export async function copyWishes() {
  const { assets, ...texts } = wishedAssets();
  const wish = extraWish();
  setCopiedForm({ id: SYNC_FORM, key: getStudio().draft.key, values: { wish } });
  await copyText(buildAssetSyncPrompt(assets, { ...texts, wish }), "prompt");
  toast("コピーしました。AI に送り、出てきたコードを貼り付けてください", 6000);
}
