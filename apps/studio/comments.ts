// 遊んだ人からのコメント。今のメンバーIDで提出した作品の分を、作品の鍵を見せて受け取る（受け口は tools/comments/Code.gs）。
// 画面は CommentDialog.tsx と、作品一覧（ProjectList.tsx）のボタン
import { create } from "zustand";

import type { CommentKind } from "../site/comment-kinds.ts";
import { askOk, notify } from "./ask.ts";
import { getSetting } from "./db.ts";
import { submittedOwner } from "./owner.ts";
import { getStudio, remember, useStudio } from "./state.ts";
import { copyText, toast } from "./ui.ts";

export type WorkComment = {
  id: string;
  /** 届いた時刻 */
  at: number;
  kind: CommentKind;
  text: string;
  ver: string;
  /** 「クリア ★2」など */
  result: string;
  device: string;
  /** 名乗ったメンバーID。本人かは確かめていない。なければ "" */
  from: string;
};

type Comments = {
  /** 作品ID → コメント（新しい順） */
  byWork: Record<string, WorkComment[]>;
  /** 作品ID → 最後に見たコメントの時刻。このブラウザの中だけ */
  seen: Record<string, number>;
  /** コメントを見ている作品 */
  open: { gameId: string; title: string; /** 開いたときまでに見ていた時刻 */ seen: number } | null;
};

const { commentsUrl = "" } = window.GG_SITE ?? {};

export const useComments = create<Comments>()(() => ({ byWork: {}, seen: {}, open: null }));
const { getState, setState } = useComments;

const NONE: WorkComment[] = [];

/** 作品のコメントと、まだ見ていない数 */
export function commentsOf({ byWork, seen }: Comments, gameId: string) {
  const list = byWork[gameId] ?? NONE;
  return { list, fresh: list.filter((c) => c.at > (seen[gameId] ?? 0)).length };
}

/** まだ見ていないコメントがあるか */
export const hasFresh = (s: Comments) =>
  Object.keys(s.byWork).some((id) => commentsOf(s, id).fresh);

// ---------------- 受け取る ----------------

type Answer = {
  ok?: boolean;
  id?: string;
  message?: string;
  works?: { gameId: string; comments: WorkComment[] }[];
};

async function post(body: Record<string, unknown>): Promise<Answer> {
  try {
    const res = await fetch(commentsUrl, {
      method: "POST",
      // text/plain にすると、Apps Script へ事前確認（CORS のプリフライト）なしで送れる
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
    });
    return (await res.json()) as Answer;
  } catch {
    return {};
  }
}

/** 今のメンバーIDで提出した作品の、鍵 */
function myKeys() {
  const { projects, draft } = getStudio();
  const keys = new Map<string, { memberId: string; gameId: string; key: string }>();
  for (const p of projects) {
    const owner = submittedOwner(p);
    if (owner && owner.memberId === draft.memberId)
      keys.set(owner.gameId, { ...owner, key: p.submitKey });
  }
  return keys;
}

const EVERY_MS = 5 * 60 * 1000;
/** 前に聞いた作品と時刻。同じ作品なら、5分に1回まで */
let last = { works: "", at: 0 };

/** コメントを読み直す。失敗しても知らせず、次に一覧を開いたときにまた試す */
async function refresh() {
  const works = [...myKeys().values()];
  const asked = JSON.stringify(works);
  if (asked === last.works && Date.now() - last.at < EVERY_MS) return;
  last = { works: asked, at: Date.now() };
  const answer = works.length ? await post({ action: "list", works }) : { ok: true, works: [] };
  if (last.works !== asked) return; // 待っているあいだに、メンバーIDを切り替えた
  if (!answer.ok || !Array.isArray(answer.works)) {
    last.at = 0;
    return;
  }
  const seen = (await getSetting<Comments["seen"]>("commentsSeen").catch(() => undefined)) ?? {};
  if (last.works !== asked) return;
  setState({ byWork: Object.fromEntries(answer.works.map((w) => [w.gameId, w.comments])), seen });
}

if (commentsUrl)
  useStudio.subscribe((now, before) => {
    // 開いたとき・メンバーIDを変えたとき・作品一覧に戻ったとき
    if (!now.draft.memberId || !now.tab) return;
    if (now.draft.memberId !== before.draft.memberId || now.tab !== before.tab) void refresh();
  });

// ---------------- 見る・使う・消す ----------------

/** 作品のコメントを開く。開いたら、全部見たことにする */
export function openComments(gameId: string, title: string) {
  const { byWork, seen } = getState();
  const next = { ...seen, [gameId]: byWork[gameId]?.[0]?.at ?? 0 };
  setState({ open: { gameId, title, seen: seen[gameId] ?? 0 }, seen: next });
  remember("commentsSeen", next);
}

export const closeComments = () => setState({ open: null });

/** コメントをもとに直してもらう文章。ゲームを作ったときのチャットに続けて送る */
export const requestText = ({ kind, text, ver }: WorkComment) =>
  [
    kind === "bug"
      ? "このゲームを遊んだ人から、うまく動かなかったと知らせがありました。原因を調べて直してください。"
      : "このゲームを遊んだ人から、こうするともっと良くなりそうという感想をもらいました。参考にして直してください。",
    "",
    `遊んだ人のコメント${ver && `（ver ${ver}）`}:`,
    "「",
    text,
    "」",
  ].join("\n");

export async function copyRequest(comment: WorkComment) {
  await copyText(requestText(comment));
  toast("コピーしました。ゲームを作ったときの AI のチャットに貼り付けて送ってください", 6000);
}

export async function hideComment(gameId: string, { id }: WorkComment) {
  const mine = myKeys().get(gameId);
  if (!mine) return;
  if (!(await askOk("このコメントを消しますか？ 元に戻せません。", "消す", { danger: true })))
    return;
  const answer = await post({ action: "hide", ...mine, id });
  if (!answer.ok || answer.id !== id) {
    notify(
      `コメントを消せませんでした。\n${answer.message ?? "少しあとで、もう一度試してください。"}`,
    );
    return;
  }
  const { byWork } = getState();
  setState({ byWork: { ...byWork, [gameId]: byWork[gameId].filter((c) => c.id !== id) } });
}
