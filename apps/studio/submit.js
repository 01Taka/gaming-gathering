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

/** 起動テスト（ブラウザで動かすチェック）で止める結果 */
export const LAUNCH_FAILED = ["hang", "boot-error"];

/**
 * 提出の段階。制作ページはこの5つで見せる:
 * submitting（提出中）→ checking（自動チェック中）→ waiting（提出完了・承認待ち）→ approved（承認済み）、または failed（提出失敗）
 * launch は中継が返す起動テストの結果（"" はまだ。undefined は起動テストのない前の中継）
 * @param {{ kind?: string, state?: string, launch?: string, merged?: boolean } | null} s
 */
export function submitStage(s) {
  if (!s) return null;
  if (isPending(s.state)) return "submitting";
  if (s.state !== "ok" && s.state !== "same") return "failed";
  if (s.kind === "submit" && s.launch === "") return "checking";
  if (s.kind === "submit" && LAUNCH_FAILED.includes(s.launch ?? "")) return "failed";
  return s.merged ? "approved" : "waiting";
}

/** 提出したコードの印（SHA-256 の頭16けた）。まったく同じコードかを比べるだけに使う */
export async function codeHash(code) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(code ?? "")));
  return [...new Uint8Array(buf)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * 前の提出とまったく同じコードを、同じメンバーID・作品IDでもう一度送ろうとしているか。
 * 失敗したとき・結果が届かなかったときは、同じコードでも送り直せる（中継や Actions の不調のことがあるので）
 */
export function isSameAsLast(s, { memberId, gameId, hash }) {
  if (!s || s.kind !== "submit" || !s.codeHash || s.codeHash !== hash) return false;
  if (s.memberId !== memberId || s.gameId !== gameId || s.timeout) return false;
  return submitStage(s) !== "failed";
}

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

/** @param {{ passphrase: string, memberId: string, gameId: string, key: string, title: string, code: string }} o */
// 学籍番号は送らない（中継のシートにも残さない。taka01）
export const sendSubmit = (o) => call({ action: "submit", ...o });

/** @param {{ passphrase: string, fromMemberId: string, memberId: string, gameId: string, key: string }} o */
export const sendMove = (o) => call({ action: "move", ...o });

export const askStatus = (ticket) => call({ action: "status", ticket });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 結果が届くまで待つ。PR ができたあとは、起動テストの結果（launch）が届くまで続けて待つ（onUpdate で途中の結果を知らせる）。
 * 届かないまま時間が過ぎたら、最後に分かった結果に timeout: true を付けて返す
 * @returns {Promise<{ ok: boolean, state?: string, launch?: string, message?: string, prUrl?: string, code?: string, timeout?: boolean }>}
 */
export async function waitResult(
  ticket,
  { timeoutMs = 8 * 60 * 1000, intervalMs = 6000, onUpdate = () => {} } = {},
) {
  const start = Date.now();
  let last = { ok: true, state: "受付" };
  while (Date.now() - start < timeoutMs) {
    await sleep(intervalMs);
    const r = await askStatus(ticket);
    if (r.ok && isPending(r.state)) continue;
    if (r.ok && r.launch === "" && (r.state === "ok" || r.state === "same")) {
      // PR はできた。起動テストの結果を待つ
      if (last.state !== r.state || last.prUrl !== r.prUrl) onUpdate(r);
      last = r;
      continue;
    }
    if (r.ok) return r;
    if (r.code !== "network") {
      // 原因を調べるときのために、問い合わせた受付番号をコンソールに残す
      console.warn("結果の問い合わせに失敗しました", { ticket, r });
      return r;
    }
  }
  return { ...last, timeout: true };
}

/**
 * PR がマージされたか（GitHub の公開 API。ログインなしで1時間に60回まで）。分からなければ null
 * @param {string} prUrl https://github.com/<owner>/<repo>/pull/<番号>
 */
export async function isMerged(prUrl) {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/.exec(prUrl || "");
  if (!m) return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/pulls/${m[3]}`, {
      headers: { accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const pr = await res.json();
    return Boolean(pr.merged_at);
  } catch {
    return null;
  }
}
