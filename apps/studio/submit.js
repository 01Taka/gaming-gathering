// ワンクリック提出: 作品を中継（Apps Script、tools/submit-relay/Code.gs）に送る。
// 中継は「メンバーID＋作品ID」ごとの作品の鍵を確かめてから、GitHub Actions の「作品の提出」を動かす。
// 作品の鍵は、はじめて提出するときにこのブラウザが作って作品に保存する（バックアップZIPにも入る）。

const site = window.GG_SITE || {};

export function oneClickEnabled() {
  return typeof site.submitUrl === "string" && site.submitUrl.startsWith("https://");
}

export const WORK_KEY_RE = /^[0-9a-f]{64}$/;

/** 作品の鍵（推測できない長い文字）を作る */
export function newWorkKey() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 中継の返事が「まだ結果待ち」か */
export const isPending = (state) => state === "受付";

async function call(body) {
  let res;
  try {
    res = await fetch(site.submitUrl, {
      method: "POST",
      // text/plain にすると、Apps Script へ事前確認（CORS のプリフライト）なしで送れる
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
    });
  } catch {
    return {
      ok: false,
      code: "network",
      message:
        "提出の受け付けにつながりませんでした。インターネットにつながっているか確かめて、もう一度押してください。",
    };
  }
  try {
    return await res.json();
  } catch {
    return {
      ok: false,
      code: "network",
      message: "提出の受け付けから正しい返事が来ませんでした。少しあとでもう一度押してください。",
    };
  }
}

/** @param {{ passphrase: string, studentId: string, memberId: string, gameId: string, key: string, title: string, code: string }} o */
export const sendSubmit = (o) => call({ action: "submit", ...o });

/** @param {{ passphrase: string, studentId: string, fromMemberId: string, memberId: string, gameId: string, key: string }} o */
export const sendMove = (o) => call({ action: "move", ...o });

export const askStatus = (ticket) => call({ action: "status", ticket });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 結果が届くまで待つ。届かないまま時間が過ぎたら { ok: true, state: "受付", timeout: true }
 * @returns {Promise<{ ok: boolean, state?: string, message?: string, prUrl?: string, code?: string, timeout?: boolean }>}
 */
export async function waitResult(ticket, { timeoutMs = 6 * 60 * 1000, intervalMs = 6000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(intervalMs);
    const r = await askStatus(ticket);
    if (r.ok && !isPending(r.state)) return r;
    if (!r.ok && r.code !== "network") {
      // 原因を調べるときのために、問い合わせた受付番号をコンソールに残す
      console.warn("結果の問い合わせに失敗しました", { ticket, r });
      return r;
    }
  }
  return { ok: true, state: "受付", timeout: true };
}
