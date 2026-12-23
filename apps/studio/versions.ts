// 作品の版（これまでに貼ったコード）を読むところ
import { readMeta } from "../../packages/shared/src/index.ts";
import type { HistoryItem } from "./db.ts";
import { getStudio } from "./state.ts";

/** 日時の短い書き方（例 12/23 14:05） */
export const shortTime = (at: number) =>
  new Date(at).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** 試しに遊んでいる古い版（最新を遊んでいるなら undefined） */
export function playingVersion({ versions, playSeq } = getStudio()): HistoryItem | undefined {
  return playSeq === null ? undefined : versions.find((h) => h.seq === playSeq);
}

/** 後の版のメモに「この ver のバグを直した」と書かれていれば、その修正の内容を返す */
export function brokenVersion(h: HistoryItem, versions = getStudio().versions): string {
  if (h.ver === null) return "";
  const { ver } = h;
  const fix = versions.find(
    (o) => o !== h && o.notes?.bugfixOf === ver && (o.ver === null || o.ver > ver),
  );
  if (!fix) return "";
  const what = fix.notes?.bugfix;
  return `ver ${fix.ver ?? "?"} で直したバグ${what ? `: ${what}` : ""}`;
}

/** 版の一覧に出す名前（⚠ バグあり・🔧 バグを直した版の印つき） */
export function versionLabel(h: HistoryItem, versions = getStudio().versions): string {
  const fixed = (h.notes?.bugfixOf ?? null) !== null;
  const mark = brokenVersion(h, versions) ? `⚠ バグあり　` : fixed ? "🔧 " : "";
  const ver = h.ver !== null ? `ver ${h.ver}` : "ver なし";
  return `${mark}${ver}　${h.title || ""}（${shortTime(h.savedAt)}）`;
}

/** いちばん大きい ver + 1（前の版に戻って作るときも、ver が重ならないように） */
export function nextVer(): number {
  const { versions, draft } = getStudio();
  const vers = [readMeta(draft.code).ver, ...versions.map((h) => h.ver)];
  return Math.max(0, ...vers.filter((v) => v !== null)) + 1;
}
