// AI が書いた改善案（#GG-NOTES）と「できない」答え（#GG-REQUEST）を、開発者のスプレッドシートへ自動で送る。
// 送り先は Google Apps Script（tools/feedback-sheet/Code.gs）。
// 同じものを二度送らないように、本文から作った「目印（fp）」をブラウザに残す（受け口でも重複を捨てる）。

import { readMeta } from "../../packages/shared/src/index.ts";
import { getOutbox, getSetting, listPendingOutbox, putOutbox, setSetting } from "./db.ts";
import { getStudio } from "./state.ts";

/** 送る1件。学籍番号は入れない（送り先のシートは部員みんなが見るので、メンバーIDだけ） */
export type FeedbackItem = {
  /** 本文から作った目印 */
  fp: string;
  /** 改善案か、「できない」答えか */
  kind: "idea" | "request";
  gameId: string;
  title: string;
  memberId: string;
  ver: number | "";
  /** 送ったときのエンジンのバージョン */
  engine: string;
  /** 「ほしい機能: …」の行 */
  wanted: string;
  text: string;
};
type NewItem = Pick<FeedbackItem, "kind" | "text"> & { ver: number | null };

/** 1つのブラウザから1日に送る上限（送りすぎ防止） */
const DAILY_LIMIT = 30;

const { feedbackUrl = "", engineVersion = "" } = window.GG_SITE ?? {};

/** このサイトに、送り先が設定してあるか */
export const feedbackEnabledBySite = () => feedbackUrl.startsWith("https://");

/** 空白・改行の違いをならす（同じ文か比べるとき） */
export const sameText = (text: string) => text.replace(/\s+/g, " ").trim();

async function hash(text: string) {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 「ほしい機能: …」の行を取り出す（シートが本文から取り出せなかったときの予備） */
function wantedOf(text: string) {
  const m = /ほしい機能\s*[:：]\s*(.+)/.exec(text);
  return m ? m[1].trim() : "";
}

/** 開いている作品から、送る1件を作る */
async function makeItem({ kind, text, ver }: NewItem): Promise<FeedbackItem> {
  const { code, gameId, memberId } = getStudio().draft;
  text = text.trim();
  return {
    fp: await hash(`${gameId}\n${kind}\n${sameText(text)}`),
    kind,
    gameId,
    title: readMeta(code).title,
    memberId,
    ver: ver ?? "",
    engine: engineVersion,
    wanted: wantedOf(text),
    text: text.slice(0, 4000),
  };
}

/** 改善案・できないことを送信待ちに入れて送る（同じものは二度送らない） */
export async function sendFeedback(list: NewItem[]) {
  if (!feedbackEnabledBySite()) return;
  try {
    await enqueue(await Promise.all(list.map(makeItem)));
    await flush();
  } catch (err) {
    console.warn(err);
  }
}

/** まだ送っていないものだけを「送信待ち」に入れる */
async function enqueue(items: FeedbackItem[]) {
  for (const item of items) {
    if (await getOutbox(item.fp)) continue;
    await putOutbox({ fp: item.fp, state: "pending", item, at: Date.now() });
  }
}

let flushing = false;

/** 送信待ちを送る。失敗したら送信待ちのまま残し、次の機会にもう一度送る */
export async function flush() {
  if (flushing || !feedbackEnabledBySite()) return;
  if ((await getSetting("sendFeedback")) === false) return;
  flushing = true;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const count = await getSetting<{ day: string; n: number }>("feedbackCount");
    const used = count?.day === today ? count.n : 0;
    const room = Math.max(0, DAILY_LIMIT - used);
    const batch = (await listPendingOutbox()).slice(0, Math.min(room, 10));
    if (batch.length === 0) return;

    const accepted = await post(batch.map((e) => e.item));
    const sent = batch.filter((e) => accepted.has(e.fp));
    for (const e of sent) await putOutbox({ ...e, state: "sent" });
    await setSetting("feedbackCount", { day: today, n: used + sent.length });
  } catch (err) {
    console.warn("改善案を送れませんでした（あとでもう一度送ります）", err);
  } finally {
    flushing = false;
  }
}

/** 受け口に送り、受け取ってもらえたものの目印を返す */
async function post(items: FeedbackItem[]): Promise<Set<string>> {
  const res = await fetch(feedbackUrl, {
    method: "POST",
    // text/plain にすると、Apps Script へ事前確認（CORS のプリフライト）なしで送れる
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ items }),
  });
  const data = (await res.json()) as { ok?: boolean; accepted?: string[]; duplicate?: string[] };
  if (data?.ok !== true) throw new Error("受け口がエラーを返しました");
  return new Set([...(data.accepted ?? []), ...(data.duplicate ?? [])]);
}
