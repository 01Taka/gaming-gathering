// 開発エディタの入力欄: 選んでいる状況、書いた文章、送る文章の組み立て。画面は DevEditor.tsx
import { GAME_ID_RE, readMeta } from "../../packages/shared/src/index.ts";
import { codeAssets, hasWishes, importedAssetsText } from "./asset-state.ts";
import { catalogText } from "./asset-store.ts";
import type { FormValues } from "./db.ts";
import { buildPrompt, type BuiltPrompt, type Purpose, purposeById } from "./prompts.ts";
import { type CopiedForm, editDraft, getStudio, remember, setStudio } from "./state.ts";

/** 素材エディタの「ついでに頼みたいこと」を、開発エディタの入力欄と同じように覚えておく名前 */
export const SYNC_FORM = "sync";
/** サムネイルのタブの「どう直したい？」も同じ */
export const THUMB_FORM = "thumb";

/** 今選んでいる状況。コードがないあいだは「新しく作る」だけで、できたあとは、その代わりに「変えたい・足したい」がある */
export function currentPurpose({ draft } = getStudio()): Purpose {
  if (!draft.code.trim()) return purposeById("new");
  return purposeById(!draft.purpose || draft.purpose === "new" ? "chat" : draft.purpose);
}

export function selectPurpose(purpose: string) {
  editDraft({ purpose });
}

const NO_VALUES: FormValues = {};

/** 状況の入力欄に書いてある文章 */
export function formValues(id: string, { draft, newForm } = getStudio()): FormValues {
  return id === "new" ? newForm : (draft.prompts[id] ?? NO_VALUES);
}

export function setFormValues(id: string, fields: FormValues) {
  const values = { ...formValues(id), ...fields };
  if (id === "new") {
    setStudio({ newForm: values });
    remember("newPrompt", values);
  } else editDraft({ prompts: { ...getStudio().draft.prompts, [id]: values } });
}

/** 状況の入力欄のうち、クリアで消すもの（チェックボックスは書いた文章ではなく設定なので残す） */
export function clearableKeys(id: string): string[] {
  if (id === SYNC_FORM) return ["wish"];
  return purposeById(id)
    .fields.filter((f) => f.type !== "check")
    .map((f) => f.key);
}

/**
 * 状況の入力欄を空にする。
 * sent（コピーしたときの中身）があれば、そのあと書きかえた欄はまだ送っていないので残す
 */
export function clearForm(id: string, sent?: FormValues) {
  const values = formValues(id);
  const done = clearableKeys(id).filter((k) => !sent || (values[k] ?? "") === (sent[k] ?? ""));
  setFormValues(id, Object.fromEntries(done.map((k) => [k, ""])));
}

export function setCopiedForm(copiedForm: CopiedForm | null) {
  setStudio({ copiedForm });
  remember("lastCopiedForm", copiedForm);
}

/**
 * 貼り付けたコードが作品（key）に入ったら、送り終わった入力欄を空にする。
 * 「新しく作る」は、作品ができたら設定に関係なく空にする（次の作品のために）
 */
export function clearSentForm({ key, created }: { key: string; created: boolean }) {
  if (created) clearForm("new");
  const { copiedForm, autoClear } = getStudio();
  if (copiedForm?.key !== key) return; // ほかの作品の入力欄は、その作品に貼るまで待つ
  if (!created && autoClear) clearForm(copiedForm.id, copiedForm.values);
  setCopiedForm(null);
}

// ---------------- 送る文章 ----------------

/** 説明書の「game.js の形」に、この作品の作品ID を入れる */
function personalGuide({ draft, guide, pendingId } = getStudio()): string {
  const id = draft.code.trim() ? draft.gameId : pendingId;
  if (!GAME_ID_RE.test(id)) return guide;
  return guide.replace(
    /gameId:\s*"k7q2xm4p",\s*\/\/ 作品ID。.*$/m,
    `gameId: "${id}", // この作品の作品ID（このまま写す。自分で考えない）`,
  );
}

/** コードに文法エラーがないか（実行はしない。new Function は組み立てるだけで呼ばない） */
let parsed = { code: "", ok: false };
function parses(code: string): boolean {
  if (parsed.code !== code) {
    let ok = false;
    try {
      new Function(code);
      ok = Boolean(code.trim());
    } catch {
      // 文法エラー
    }
    parsed = { code, ok };
  }
  return parsed.ok;
}

/** 今の状況と入力から、AI に送る文章を組み立てる */
export function currentPrompt(state = getStudio()): BuiltPrompt {
  const { draft, versions, pendingId } = state;
  const { id } = currentPurpose(state);
  const values = formValues(id, state);
  const revertTo = versions.find((h) => String(h.seq) === values.ver);
  return buildPrompt(id, {
    values,
    guide: personalGuide(state),
    assetsText: importedAssetsText(),
    assets: codeAssets(),
    assetsPending: hasWishes(),
    catalogText: catalogText(),
    code: draft.code,
    codeParses: parses(draft.code),
    newGameId: draft.code.trim() ? draft.gameId : pendingId,
    history: [...versions].reverse(),
    requests: draft.requests,
    engineVersion: window.GG_SITE?.engineVersion ?? "",
    revertTo,
  });
}

/** 「前のバージョンに戻して作る」の文章を最後にコピーしたなら、戻る版（貼り付けたコードは、その答え） */
export function revertTarget() {
  const { copiedForm, draft, versions } = getStudio();
  if (copiedForm?.id !== "revert" || copiedForm.key !== draft.key) return undefined;
  return versions.find((h) => String(h.seq) === copiedForm.values.ver);
}

/** 今のコードの版 */
export const currentVer = () => readMeta(getStudio().draft.code).ver;
