// 学籍番号とメンバーID
import { MEMBER_ID_RE, readMeta, toMemberId } from "../../packages/shared/src/index.ts";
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

/** メンバーIDが変わったときにすること（前のIDで提出した作品を移す） */
let onChanged = (_oldMemberId: string) => {};
export const whenIdentityChanges = (act: typeof onChanged) => (onChanged = act);

/** 学籍番号（またはメンバーID）を入れて、ブラウザに覚える。使えるメンバーIDにならなければ false */
export async function setIdentity(value: string): Promise<boolean> {
  const { memberId, studentId } = await toMemberId(value);
  if (!memberId) return false;
  const old = getStudio().draft;
  setDraft({ studentId, memberId });
  remember("studentId", studentId);
  remember("memberId", memberId);
  // 学籍番号を入れる前に作った作品には、ここで作者が入る
  if (!hasMemberId(readMeta(old.code).author)) fillAuthor();
  // 入力の画面を閉じてから
  if (hasMemberId(old.memberId) && old.memberId !== memberId)
    setTimeout(() => onChanged(old.memberId), 0);
  return true;
}
