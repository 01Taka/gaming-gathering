// 作品を開く・作る・消す
import {
  GAME_ID_RE,
  MEMBER_ID_RE,
  readMeta,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { askOk } from "./ask.ts";
import { readWishes } from "./asset-work.ts";
import { readCover, readCoverInput, readCoverPast, readCoverPins, stopShooting } from "./cover.ts";
import { deleteProject, newProjectKey, type Project, saveProject } from "./db.ts";
import { runGame } from "./game.ts";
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
import { resumeWaiting } from "./submit-flow.ts";
import { reloadVersions } from "./versions.ts";
import { uniqueGameId } from "./work-ids.ts";

/** 作品を開いて、そのまま動かす */
export async function openProject(p: Partial<Project>) {
  await savePendingEdits();
  stopShooting();
  const { updatedAt: _, ...saved } = p;
  const { studentId, memberId } = getStudio().draft;
  const draft: Draft = {
    ...emptyDraft,
    ...saved,
    wishes: readWishes(p.wishes),
    cover: readCover(p.cover),
    coverInput: readCoverInput(p.coverInput),
    coverPast: readCoverPast(p.coverPast),
    coverPins: readCoverPins(p.coverPins),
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

/** 新しい作品を始める。作品として保存するのは、はじめてコードを貼ったとき */
export async function startNewDraft() {
  await openProject({ key: "", purpose: "new" });
}

/** 作品を作って開く。作品ID は、使えるものがなければ新しく付ける */
export async function createProject(fields: Partial<Project>) {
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
  await openProject(p);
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
  const { draft, projects } = getStudio();
  if (p.key !== draft.key) return;
  if (projects[0]) await openProject(projects[0]);
  else await startNewDraft();
}
