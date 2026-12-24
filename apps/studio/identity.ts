// 学籍番号とメンバーID
import { MEMBER_ID_RE, readMeta, toMemberId } from "../../packages/shared/src/index.ts";
import { getSetting } from "./db.ts";
import { type Draft, getStudio, remember, setDraft } from "./state.ts";
import { editNames } from "./versions.ts";

export const hasMemberId = (memberId = getStudio().draft.memberId) => MEMBER_ID_RE.test(memberId);

/** 入れ間違いに気づけるように、制作ページの中では学籍番号もいっしょに見せる */
export const identityLabel = ({ memberId, studentId }: Draft = getStudio().draft) =>
  studentId ? `${memberId}（${studentId}）` : memberId;

/** コードの作者を、本人のメンバーIDにする */
export function fillAuthor() {
  if (hasMemberId()) editNames({ author: getStudio().draft.memberId });
}

/**
 * 学籍番号（またはメンバーID）を入れて、ブラウザに覚える。使えるメンバーIDにならなければ false。
 * 開いている作品はそのまま（作品も切り替えるなら projects.ts の changeIdentity）
 */
export async function setIdentity(value: string): Promise<boolean> {
  const { memberId, studentId: typed } = await toMemberId(value);
  if (!memberId) return false;
  // メンバーIDから学籍番号には戻せないので、入れたことのある学籍番号をIDごとに覚えておく
  const known = (await getSetting<Record<string, string>>("studentIds").catch(() => null)) ?? {};
  const old = getStudio().draft;
  if (old.memberId && old.studentId) known[old.memberId] = old.studentId;
  const studentId = typed || known[memberId] || "";
  if (studentId) known[memberId] = studentId;
  remember("studentIds", known);
  setDraft({ studentId, memberId });
  remember("studentId", studentId);
  remember("memberId", memberId);
  // 学籍番号を入れる前に作った作品には、ここで作者が入る
  if (!hasMemberId(readMeta(old.code).author)) fillAuthor();
  return true;
}
