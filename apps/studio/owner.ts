// 作品がどのメンバーIDのものか。編集する作品は、いつも今のメンバーIDのものにする（projects.ts の openWork）
import { MEMBER_ID_RE, readMeta } from "../../packages/shared/src/index.ts";
import type { Project, SubmittedAs } from "./db.ts";
import { getStudio } from "./state.ts";

type Work = Pick<Project, "code" | "gameId" | "submitKey" | "submittedAs">;

/** 作品の鍵で提出してあれば、そのときのID（移すには中継に頼む）。なければ null */
export const submittedOwner = (p: Work): SubmittedAs | null =>
  p.submitKey && p.submittedAs?.gameId === p.gameId ? p.submittedAs : null;

/** 作品のメンバーID。提出したときのID、なければコードの作者。まだ決まっていなければ "" */
export function ownerOf(p: Work): string {
  const { author } = readMeta(p.code);
  return submittedOwner(p)?.memberId ?? (MEMBER_ID_RE.test(author) ? author : "");
}

/** 今のメンバーIDの作品か。だれのものか決まっていない作品も入れる */
export function isMine(p: Work, memberId = getStudio().draft.memberId): boolean {
  const owner = ownerOf(p);
  return !owner || owner === memberId;
}
