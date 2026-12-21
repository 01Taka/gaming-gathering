// AI が書いた改善案（#GG-NOTES）と「できない」答え（#GG-REQUEST）を、開発者のスプレッドシートへ自動で送る。
// 送り先は Google Apps Script（tools/feedback-sheet/Code.gs）。
// 同じものを二度送らないように、本文から作った「目印（fp）」をブラウザに残す（受け口でも重複を捨てる）。

import { getOutbox, getSetting, listPendingOutbox, putOutbox, setSetting } from "./store.js";

/** 1つのブラウザから1日に送る上限（送りすぎ防止） */
export const DAILY_LIMIT = 30;

const site = window.GG_SITE || {};

export function feedbackEnabledBySite() {
  return typeof site.feedbackUrl === "string" && site.feedbackUrl.startsWith("https://");
}

/** 空白・改行の違いをならす */
export function normalize(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

async function hash(text) {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 「ほしい機能: …」の行を取り出す（同じ要望を数えるため） */
export function wantedOf(text) {
  const m = /ほしい機能\s*[:：]\s*(.+)/.exec(String(text ?? ""));
  return m ? m[1].trim() : "";
}

/**
 * 送る1件を作る
 * 学籍番号は入れない（送り先のシートは部員みんなが見るので、メンバーIDだけ）
 * @param {{ kind: "idea" | "request", gameId: string, title: string, memberId: string, ver: number | null, text: string }} o
 */
export async function makeItem(o) {
  const text = String(o.text ?? "").trim();
  const wanted = wantedOf(text);
  return {
    fp: await hash(`${o.gameId}\n${o.kind}\n${normalize(text)}`),
    wantedFp: wanted ? await hash(normalize(wanted)) : "",
    kind: o.kind,
    gameId: o.gameId || "",
    title: o.title || "",
    memberId: o.memberId || "",
    ver: o.ver ?? "",
    engine: site.engineVersion || "", // 送ったときのエンジンのバージョン
    wanted,
    text: text.slice(0, 4000),
  };
}

/** まだ送っていないものだけを「送信待ち」に入れる。入れた数を返す */
export async function enqueue(items) {
  let added = 0;
  for (const item of items) {
    if (await getOutbox(item.fp)) continue;
    await putOutbox({ fp: item.fp, state: "pending", item, at: Date.now() });
    added++;
  }
  return added;
}

let flushing = false;

/**
 * 送信待ちを送る。失敗したら送信待ちのまま残し、次の機会にもう一度送る。
 * @returns {Promise<{ sent: number, pending: number, skipped?: string }>}
 */
export async function flush() {
  if (!feedbackEnabledBySite()) return { sent: 0, pending: 0, skipped: "no-url" };
  if ((await getSetting("sendFeedback")) === false) return { sent: 0, pending: 0, skipped: "off" };
  if (flushing) return { sent: 0, pending: 0, skipped: "busy" };
  flushing = true;
  try {
    const pending = await listPendingOutbox();
    if (pending.length === 0) return { sent: 0, pending: 0 };
    const today = new Date().toISOString().slice(0, 10);
    const count = (await getSetting("feedbackCount")) || {};
    const used = count.day === today ? count.n : 0;
    const room = Math.max(0, DAILY_LIMIT - used);
    const batch = pending.slice(0, Math.min(room, 10));
    if (batch.length === 0) return { sent: 0, pending: pending.length, skipped: "limit" };

    let accepted;
    try {
      const res = await fetch(site.feedbackUrl, {
        method: "POST",
        // text/plain にすると、Apps Script へ事前確認（CORS のプリフライト）なしで送れる
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        // 前の版で送信待ちに入ったものには学籍番号（studentId）が入っているので、外してから送る
        body: JSON.stringify({
          items: batch.map(({ item: { studentId: _sid, ...item } }) => item),
        }),
      });
      const data = await res.json();
      if (!data || data.ok !== true) throw new Error("受け口がエラーを返しました");
      accepted = new Set([...(data.accepted || []), ...(data.duplicate || [])]);
    } catch (err) {
      console.warn("改善案を送れませんでした（あとでもう一度送ります）", err);
      return { sent: 0, pending: pending.length, skipped: "error" };
    }
    let sent = 0;
    for (const e of batch) {
      if (!accepted.has(e.fp)) continue;
      await putOutbox({ ...e, state: "sent", sentAt: Date.now() });
      sent++;
    }
    await setSetting("feedbackCount", { day: today, n: used + sent });
    return { sent, pending: pending.length - sent };
  } finally {
    flushing = false;
  }
}
