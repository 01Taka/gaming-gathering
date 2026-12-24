// ワンクリック提出: 作品を中継（Apps Script、tools/submit-relay/Code.gs）に送る。
// 中継は「メンバーID＋作品ID」ごとの作品の鍵を確かめてから、GitHub Actions の「作品の提出」を動かす。
// 作品の鍵は、はじめて提出するときにこのブラウザが作って作品に保存する（バックアップZIPにも入る）。

import type { LastSubmit } from "./db.ts";

const submitUrl = window.GG_SITE?.submitUrl ?? "";

export const oneClickEnabled = () => submitUrl.startsWith("https://");

/** 中継の返事 */
export type RelayAnswer = {
  ok: boolean;
  /** 受け付けた・調べた結果 */
  state?: string;
  /** 起動テストの結果（"" はまだ。undefined は起動テストのない前の中継） */
  launch?: string;
  message?: string;
  prUrl?: string;
  /** 断られたわけ */
  code?: string;
  ticket?: string;
  /** サムネイルが届いた */
  cover?: boolean;
  /** 結果が届かないまま時間が過ぎた */
  timeout?: boolean;
};

export type SubmitStage = "submitting" | "checking" | "waiting" | "approved" | "failed";

export const WORK_KEY_RE = /^[0-9a-f]{64}$/;

/** 作品の鍵（推測できない長い文字）を作る */
export function newWorkKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 中継の返事が「まだ結果待ち」か */
export const isPending = (state: string | undefined) => state === "受付";
/** これより前の結果は、もう待たない */
export const WAIT_MAX_MS = 24 * 3600 * 1000;
/** ほかのメンバーIDに移している途中か。そのあいだは、開く・消す・提出することをできなくする */
export const isMoving = (s: LastSubmit | null) =>
  s?.kind === "move" && isPending(s.state) && !s.timeout && Date.now() - s.at < WAIT_MAX_MS;

/** 起動テスト（ブラウザで動かすチェック）で止める結果 */
export const LAUNCH_FAILED = ["hang", "boot-error"];

/**
 * 最後の提出の段階:
 * submitting（提出中）→ checking（自動チェック中）→ waiting（PR のマージ待ち）→ approved（マージ済み）、または failed（提出失敗）
 */
export function submitStage(
  s: Pick<LastSubmit, "kind" | "state" | "launch" | "merged" | "prUrl"> | null,
): SubmitStage | null {
  if (!s) return null;
  if (isPending(s.state)) return "submitting";
  if (s.state !== "ok" && s.state !== "same") return "failed";
  if (s.kind === "submit" && s.launch === "") return "checking";
  if (s.kind === "submit" && LAUNCH_FAILED.includes(s.launch ?? "")) return "failed";
  // 前と同じ内容で、待っている PR もなければ、もう公開されている
  const published = s.kind === "submit" && s.state === "same" && !s.prUrl;
  return s.merged || published ? "approved" : "waiting";
}

/** 提出したコードの印（SHA-256 の頭16けた）。まったく同じコードかを比べるだけに使う */
export async function codeHash(code: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return [...new Uint8Array(buf)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * 前の提出とまったく同じコードを、同じメンバーID・作品IDでもう一度送ろうとしているか。
 * 失敗したとき・結果が届かなかったときは、同じコードでも送り直せる（中継や Actions の不調のことがあるので）
 */
export function isSameAsLast(
  s: LastSubmit | null,
  { memberId, gameId, hash }: { memberId: string; gameId: string; hash: string },
): boolean {
  if (!s || s.kind !== "submit" || !s.codeHash || s.codeHash !== hash) return false;
  if (s.memberId !== memberId || s.gameId !== gameId || s.timeout) return false;
  return submitStage(s) !== "failed";
}

/**
 * 今の作品の提出の状態。提出の画面のいちばん上に、どれか1つを出す:
 * never（まだ）・sending（今の内容をチェック中）・latest（今の内容が提出済み）・changed（前の提出のあとに変えた）・
 * failed（提出できなかった）・moved（作品の移動）・unknown（前に提出したが、今の内容と同じか分からない）
 */
export type SubmitState =
  "never" | "sending" | "latest" | "changed" | "failed" | "moved" | "unknown";

/** known: 今のメンバーID・作品IDで提出したことがある */
export function currentState(
  s: LastSubmit | null,
  now: { memberId: string; gameId: string; hash: string; known: boolean },
): SubmitState {
  if (s?.kind === "move") return "moved";
  if (!s || s.gameId !== now.gameId || (s.memberId && s.memberId !== now.memberId))
    return now.known ? "unknown" : "never";
  const stage = submitStage(s);
  if (stage === "failed") return "failed";
  if (s.codeHash && s.codeHash !== now.hash) return "changed";
  if (stage === "submitting" || stage === "checking") return "sending";
  return s.codeHash ? "latest" : "unknown";
}

async function call(body: Record<string, unknown>): Promise<RelayAnswer> {
  let res;
  try {
    res = await fetch(submitUrl, {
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
  const data: RelayAnswer | null = await res.json().catch(() => null);
  // Apps Script は、まれに中身のない { ok: true }（doGet の返事）を返す。受付番号も状態もなければ、返事とみなさない
  if (data && (!data.ok || data.ticket || data.state)) return data;
  return {
    ok: false,
    code: "network",
    message: "提出の受け付けから正しい返事が来ませんでした。少しあとでもう一度押してください。",
  };
}

/** 受付番号を作る。送る前にこちらで決めておくと、返事が届かなくても、受け付けられたかを聞ける */
const newTicket = () => {
  const random = crypto.getRandomValues(new Uint8Array(8));
  return `t${Date.now().toString(36)}${[...random].map((b) => (b % 36).toString(36)).join("")}`;
};

/**
 * 送る。返事が正しく届かなかったときは、受け付けられているかを受付番号で確かめる（Apps Script は、
 * 受け付けたのに返事だけがおかしいことがある）。受付番号を受け取らない前の中継では「見つからない」になる
 */
async function send(body: Record<string, unknown>): Promise<RelayAnswer> {
  const ticket = newTicket();
  const r = await call({ ...body, ticket });
  if (r.ok || r.code !== "network") return r;
  for (let i = 0; i < 5; i++) {
    await sleep(6000);
    const s = await askStatus(ticket);
    if (s.ok) return { ok: true, ticket, cover: true };
  }
  return {
    ok: false,
    code: "network",
    message:
      "受け付けから返事が来ず、届いたかどうかを確かめられませんでした。届いていれば、5分ほどでギャラリーに載ります。載らなければ、もう一度押してください。",
  };
}

/** 作品を送る。学籍番号は送らない（中継のシートにも残さない。taka01） */
export const sendSubmit = (o: {
  passphrase: string;
  memberId: string;
  gameId: string;
  key: string;
  title: string;
  code: string;
  cover: string;
}) => send({ action: "submit", ...o });

/** 提出した作品を、別のメンバーIDに移す */
export const sendMove = (o: {
  passphrase: string;
  fromMemberId: string;
  memberId: string;
  gameId: string;
  key: string;
  title: string;
}) => send({ action: "move", ...o });

/** 自信作の印を付け替える。works は、変える作品だけ */
export async function sendFavorite(o: {
  passphrase: string;
  memberId: string;
  works: { gameId: string; key: string; on: boolean }[];
}): Promise<RelayAnswer> {
  const r = await send({ action: "favorite", ...o });
  // 自信作を知らない、前の版の中継
  if (r.message === "知らない action です")
    return { ...r, message: "受け付けの準備がまだできていません。部員に知らせてください。" };
  return r;
}

const askStatus = (ticket: string) => call({ action: "status", ticket });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 結果が届くまで待つ。PR ができたあとは、起動テストの結果（launch）が届くまで続けて待つ（onUpdate で途中の結果を知らせる）。
 * 届かないまま時間が過ぎたら、最後に分かった結果に timeout: true を付けて返す。
 * 問い合わせを断られても、提出そのものは進んでいるので、失敗にはせずに聞き直す
 */
export async function waitResult(
  ticket: string,
  onUpdate: (r: RelayAnswer) => void,
): Promise<RelayAnswer> {
  const start = Date.now();
  let last: RelayAnswer = { ok: true, state: "受付" };
  while (Date.now() - start < 8 * 60 * 1000) {
    await sleep(6000);
    const r = await askStatus(ticket);
    if (r.ok && isPending(r.state)) continue;
    if (r.ok && r.launch === "" && (r.state === "ok" || r.state === "same")) {
      // PR はできた。起動テストの結果を待つ
      if (last.state !== r.state || last.prUrl !== r.prUrl) onUpdate(r);
      last = r;
      continue;
    }
    if (r.ok) return r;
    // 原因を調べるときのために、問い合わせた受付番号をコンソールに残す
    if (r.code !== "network") console.warn("結果の問い合わせに失敗しました", { ticket, r });
  }
  return { ...last, timeout: true };
}

/** PR がマージされたか（GitHub の公開 API。ログインなしで1時間に60回まで）。分からなければ null */
export async function isMerged(prUrl: string): Promise<boolean | null> {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/.exec(prUrl);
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
