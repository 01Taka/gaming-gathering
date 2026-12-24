// 新しい作品の作品ID
import { newGameId } from "../../packages/shared/src/index.ts";
import { getStudio, remember, setStudio } from "./state.ts";

/** このブラウザのほかの作品とぶつからない、新しい作品ID */
export function uniqueGameId(): string {
  const { projects, pendingId } = getStudio();
  const used = new Set([pendingId, ...projects.map((p) => p.gameId)]);
  let id;
  do id = newGameId();
  while (used.has(id));
  return id;
}

/** 「新しく作る」の依頼文に入れる作品ID を用意する。もう作品になっていたら、次の ID に替える */
export function preparePendingId() {
  const { projects, pendingId } = getStudio();
  if (pendingId && !projects.some((p) => p.gameId === pendingId)) return;
  const id = uniqueGameId();
  setStudio({ pendingId: id });
  remember("pendingGameId", id);
}

/** 用意した作品ID で作品ができたら、次の「新しく作る」用に作り直す */
export function takePendingId(id: string) {
  if (id !== getStudio().pendingId) return;
  setStudio({ pendingId: "" });
  preparePendingId();
}
