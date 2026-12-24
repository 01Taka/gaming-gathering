// 作品を開く・作る・消す
import {
  GAME_ID_RE,
  MEMBER_ID_RE,
  readMeta,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { ask, askOk } from "./ask.ts";
import { readWishes } from "./asset-work.ts";
import { readCovers } from "./cover.ts";
import { deleteProject, newProjectKey, type Project, saveProject } from "./db.ts";
import { runGame } from "./game.ts";
import { setIdentity } from "./identity.ts";
import { isMine, ownerOf, submittedOwner } from "./owner.ts";
import {
  type Draft,
  emptyDraft,
  getStudio,
  reloadProjects,
  remember,
  savePendingEdits,
  scheduleSave,
  setStudio,
} from "./state.ts";
import { isMoving } from "./submit.ts";
import { moveWork, resumeWaiting } from "./submit-flow.ts";
import { reloadVersions } from "./versions.ts";
import { showTab } from "./views.ts";
import { uniqueGameId } from "./work-ids.ts";

/** 作品を開いて、そのまま動かす。今のメンバーIDのものか分からない作品は openWork で開く */
export async function openProject(p: Partial<Project>) {
  await savePendingEdits();
  const { updatedAt: _, ...saved } = p;
  const { studentId, memberId } = getStudio().draft;
  const draft: Draft = {
    ...emptyDraft,
    ...saved,
    wishes: readWishes(p.wishes),
    ...readCovers(p),
    studentId,
    memberId,
  };
  if (draft.code.trim()) {
    // 正しい作品ID がなければ、ここで付ける
    if (!GAME_ID_RE.test(draft.gameId)) draft.gameId = uniqueGameId();
    const meta = readMeta(draft.code);
    if (meta.id !== draft.gameId) draft.code = setMetaFields(draft.code, { gameId: draft.gameId });
    // 学籍番号を入れる前に作った作品には、ここで作者を入れる
    if (MEMBER_ID_RE.test(memberId) && !MEMBER_ID_RE.test(meta.author))
      draft.code = setMetaFields(draft.code, { author: memberId });
  }
  setStudio({
    draft,
    versions: [],
    playSeq: null,
    error: null,
    request: null,
    lastRun: null,
    titleChanged: false,
    thumbUndo: null,
  });
  if (draft.code !== (p.code ?? "")) scheduleSave();
  reloadVersions();
  if (draft.key) remember("lastProject", draft.key);
  resumeWaiting(draft);
  runGame();
}

/** 作品を開く。ほかのIDの作品なら、メンバーIDを切り替えるか、今のIDに移すかを聞く。開いたら true */
export async function openWork(p: Project): Promise<boolean> {
  if (isMine(p)) {
    await openProject(p);
    return true;
  }
  const { memberId } = getStudio().draft;
  const owner = ownerOf(p);
  const submitted = submittedOwner(p);
  const canMove = memberId && !isMoving(p.lastSubmit);
  const title = readMeta(p.code).title || "この作品";
  const lines = [`「${title}」は ${owner} の作品です。`];
  if (isMoving(p.lastSubmit)) lines.push(`今、${p.lastSubmit?.to} に移しています。`);
  if (canMove && submitted)
    lines.push(
      "移すと、提出した作品なので1〜3分かかります。先輩が確かめたあと、ギャラリーの作者の表示も変わります。",
    );
  const choice = await ask(lines.join("\n"), [
    { label: `${owner} に切り替えて開く`, value: "switch", look: "primary" },
    ...(canMove ? [{ label: `${memberId} に移す`, value: "move" }] : []),
    { label: "やめる", value: "cancel" },
  ]);
  if (choice === "switch") return changeIdentity(owner, p);
  if (choice !== "move") return false;
  const moving = moveWork(p);
  if (submitted) return false; // 結果が届くまでは、前のIDの作品のまま
  await moving;
  const moved = getStudio().projects.find((o) => o.key === p.key);
  if (moved) await openProject(moved);
  return Boolean(moved);
}

/** 今のメンバーIDの作品を開く（新しいものから）。なければ、新しい作品を始める */
export async function openOwnWork() {
  const mine = getStudio().projects.find((p) => isMine(p));
  await (mine ? openProject(mine) : startNewDraft());
}

/**
 * メンバーIDを切り替えて、そのIDの作品（next があればそれ）を開く。使えるメンバーIDにならなければ false。
 * 前のIDの作品は、移さずにそのまま残す
 */
export async function changeIdentity(value: string, next?: Project): Promise<boolean> {
  await savePendingEdits();
  const before = getStudio().draft.memberId;
  if (!(await setIdentity(value))) return false;
  await savePendingEdits();
  const { draft, projects } = getStudio();
  if (draft.memberId !== before) await claimWorks(projects, draft);
  if (next) await openProject(next);
  else if (draft.key && !isMine(draft)) {
    await openOwnWork();
    showTab("projects");
  }
  return true;
}

/** だれのものか決まっていない作品（学籍番号を入れる前に作ったもの）を、今のメンバーIDのものにする */
async function claimWorks(projects: Project[], { key, memberId }: Draft) {
  const free = projects.filter((p) => p.key !== key && p.code.trim() && !ownerOf(p));
  for (const p of free)
    await saveProject({ ...p, code: setMetaFields(p.code, { author: memberId }) });
  if (free.length) await reloadProjects();
}

/** 新しい作品を始める。作品として保存するのは、はじめてコードを貼ったとき */
export async function startNewDraft() {
  await openProject({ key: "", purpose: "new" });
}

/** 作品を作って開く。作品ID は、使えるものがなければ新しく付ける。ほかのIDの作品で、開かなかったら false */
export async function createProject(fields: Partial<Project>): Promise<boolean> {
  const { code = "", gameId = "" } = fields;
  const { studentId: _studentId, memberId: _memberId, ...empty } = emptyDraft;
  const p: Project = {
    ...empty,
    ...fields,
    key: newProjectKey(),
    gameId: [gameId, readMeta(code).id].find((id) => GAME_ID_RE.test(id)) ?? uniqueGameId(),
  };
  await saveProject(p);
  await reloadProjects();
  return openWork(p);
}

export async function removeProject(p: Project) {
  const title = readMeta(p.code).title || "この作品";
  const ok = await askOk(
    `「${title}」をこのブラウザから削除しますか？\nこれまでのバージョンも消えます。元に戻せないので、必要なら先にその作品を開いて、「保存・提出」の「この作品だけ書き出す」でファイルに残してください。`,
    "削除する",
    { danger: true },
  );
  if (!ok) return;
  await deleteProject(p.key);
  await reloadProjects();
  if (p.key === getStudio().draft.key) await openOwnWork();
}
