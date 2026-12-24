// 貼り付けたコードを、作品に入れる
import {
  GAME_ID_RE,
  MEMBER_ID_RE,
  type parseSetup,
  readMeta,
  sanitizeSlug,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { ask, type Choice } from "./ask.ts";
import { takePastedAssets } from "./asset-state.ts";
import { mergeControlTexts } from "./control-texts.ts";
import { newProjectKey, type Project } from "./db.ts";
import { createProject, openWork } from "./projects.ts";
import { revertTarget } from "./prompt-form.ts";
import { editDraft, getStudio, remember, setDraft, setStudio } from "./state.ts";
import { toast } from "./ui.ts";
import { nextVer, reloadVersions, sameExceptNames } from "./versions.ts";
import { takePendingId, uniqueGameId } from "./work-ids.ts";

type Setup = NonNullable<ReturnType<typeof parseSetup>>;
type Meta = ReturnType<typeof readMeta>;

/**
 * 貼り付けたコードを今の作品に入れてよいか確かめて、入れる。
 * 作品の情報（作品ID・名前・説明など）は制作ページが管理して、コードに書き戻す。
 * AI が決めた名前（#GG-SETUP）を使うのは、新しい作品のときだけ。
 * コードを入れたら true を返す
 */
export async function placePastedCode(code: string, setup: Setup): Promise<boolean> {
  const { draft, projects, pendingId } = getStudio();
  const pasted = readMeta(code);
  const hasWork = Boolean(draft.key && draft.code.trim());
  // 今の作品の ID。まだ作品がないときは「新しく作る」の依頼文で渡した ID
  const curId = hasWork ? draft.gameId : pendingId;
  const newId = pasted.id;

  if (GAME_ID_RE.test(newId) && newId !== curId) {
    const existing = projects.find((p) => p.key !== draft.key && p.gameId === newId);
    // まだ作品がなく、ほかの作品のコードでもないときは、AI が ID を写し間違えたとみなして直す
    if (hasWork || existing) {
      const choice = await askIdMismatch({ newId, hasWork, existing });
      if (choice === "cancel") return false;
      if (choice === "open" && existing) {
        if (await openWork(existing))
          toast(
            `「${readMeta(existing.code).title || newId}」を開きました。貼り付けるときは、もう一度「貼り付けて実行」を押してください`,
          );
        return false;
      }
      if (choice === "new") {
        const id = hasWork ? uniqueGameId() : curId;
        const { code: placed } = await takePastedAssets(code, null, []);
        const fixed = fillMeta(placed, { id, setup, prev: readMeta(""), ver: 1 });
        if (hasWork) await createProject({ code: fixed, gameId: id });
        else putCode(fixed, id, { ver: 1, prev: null });
        takePendingId(id);
        return true;
      }
      // "import": 今の作品に取り込む（下へ）
    }
  }

  const notices: string[] = [];
  const before = hasWork ? (revertTarget() ?? draft).code : null;
  const taken = await takePastedAssets(code, before, notices);
  code = taken.code;
  const merged = mergeControlTexts(code, draft.code, draft.controlTexts);
  code = merged.code;
  notices.push(...merged.notices);

  const prevMeta = readMeta(draft.code);
  const ver = hasWork ? (sameExceptNames(code, draft.code) ? prevMeta.ver : nextVer()) : 1;
  // 今回のコードの元にした版: 「前のバージョンに戻して作る」ならその版、ほかは今の最新
  const base = hasWork ? (revertTarget() ?? prevMeta).ver : null;
  if (hasWork && newId && newId !== curId)
    notices.push(`作品IDを ${curId} に書き換えて取り込みました`);
  const fixed = fillMeta(code, {
    id: curId,
    setup,
    prev: hasWork ? prevMeta : readMeta(""),
    ver,
    notices,
  });
  setDraft({ wishes: taken.wishes, controlTexts: merged.controlTexts });
  putCode(fixed, curId, ver === prevMeta.ver && hasWork ? draft.basedOn : { ver, prev: base });
  if (!hasWork) takePendingId(curId);
  return true;
}

/** 作品ID が違うときに聞く（ほかの作品を開く・新しい作品・今の作品に取り込む・キャンセル） */
function askIdMismatch({
  newId,
  hasWork,
  existing,
}: {
  newId: string;
  hasWork: boolean;
  existing?: Project;
}) {
  const otherTitle = existing ? readMeta(existing.code).title || newId : "";
  const curTitle = readMeta(getStudio().draft.code).title || "今の作品";
  const choices: Choice[] = [];
  if (existing) choices.push({ value: "open", label: `「${otherTitle}」を開く`, look: "primary" });
  choices.push({
    value: "new",
    label: "新しい作品として始める",
    look: existing ? undefined : "primary",
  });
  if (hasWork) choices.push({ value: "import", label: `「${curTitle}」に取り込む` });
  choices.push({ value: "cancel", label: "キャンセル" });
  const whose = existing
    ? `このブラウザにある「${otherTitle}」のコードのようです（作品ID ${newId}）。`
    : `作品ID（${newId}）が違います。`;
  const message = hasWork
    ? `貼り付けたコードは、今開いている「${curTitle}」とは別の作品のものです。${whose}どうしますか？`
    : `貼り付けたコードは、${whose}どうしますか？`;
  return ask(message, choices);
}

/** AI が名前を書かなかったときの、仮の名前（title がないとエンジンが動かない） */
const NO_TITLE = "名前のないゲーム";

/**
 * 作品の情報をコードに書き戻す。
 * 今ある作品（prev）の値をそのまま使い、コードに書いてあっても取り込まない（変えるのはサムネイルのタブ）。
 * 新しい作品では、AI の #GG-SETUP → コードに書いてある値 の順に使う
 */
function fillMeta(
  code: string,
  {
    id,
    setup,
    prev,
    ver,
    notices = [],
  }: {
    id: string;
    setup: Setup;
    prev: Meta;
    ver: number | null;
    notices?: string[];
  },
): string {
  const pasted = readMeta(code);
  // 仮の名前のままなら、安全な名前も仮の "game" なので、あとから来た値を使う
  if (prev.title === NO_TITLE)
    prev = { ...prev, title: "", slug: prev.slug === "game" ? "" : prev.slug };
  const first = (key: "title" | "slug" | "description") => prev[key] || setup[key] || pasted[key];
  const title = first("title");
  const author = [prev.author, getStudio().draft.memberId].find((a) => MEMBER_ID_RE.test(a));
  if (!title) notices.push("名前がまだありません。「サムネイル」のタブで付けてください");
  if ([pasted.title, setup.title].some((t) => prev.title && t && t !== prev.title))
    notices.push(
      `名前は「${prev.title}」のままにしました。変えるときは「サムネイル」のタブで直してください`,
    );
  if (notices.length) toast(notices.join("。"), 8000, { warn: true });
  return setMetaFields(code, {
    gameId: id,
    ver,
    author: author ?? (pasted.author || prev.author || "未入力"),
    title: title || NO_TITLE,
    slug: sanitizeSlug(first("slug")),
    description: first("description") || undefined,
  });
}

/** コードを作品に入れて保存する。作品がまだなければ、ここで作品ができる */
function putCode(code: string, gameId: string, basedOn: Project["basedOn"]) {
  let { key } = getStudio().draft;
  if (!key) {
    key = newProjectKey();
    remember("lastProject", key);
  }
  editDraft({ key, gameId, basedOn, code });
  setStudio({ thumbUndo: null }); // 貼ったコードの操作の説明まで、前に戻さないように
  if (getStudio().lastRun === "ok") setStudio({ lastRun: null });
  reloadVersions();
}
