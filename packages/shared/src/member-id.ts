// メンバーID: 公開リポジトリ・提出・文化祭で、学籍番号の代わりに使う名前（例: 2026-maple-otter）。
// 学籍番号から毎回同じIDが計算されるので、発行も申告もいらない（どのPCでも同じになる）。
// 学籍番号そのものはブラウザの外（公開される場所）に出さない。
//
// ⚠ 計算のしかた・単語リストの中身や順番を変えると、全員のメンバーIDが変わる。変えないこと。
//   学籍番号の形が変わったときは、STANDARD_FORMAT と standardIndex() だけを直し、
//   今までの形の学籍番号のIDが変わらないことを tests/member-id.test.mjs で確かめる。
//
// 決まり（今の学籍番号の形: 英字1文字 + 数字5桁。数字の先頭2桁が入学年度）
// - 入学年度の下1桁・英字・後ろ3桁の数字から 0〜259999 の番号を作り、決まった並べ替えをして
//   2つの単語（各512語）に当てはめる。10年分（26万人）にそれぞれ別の単語の組み合わせが付くので、
//   続いた10年度のあいだに入学した人どうしで単語の部分が同じになることはない。
// - 形が合わない学籍番号も止めない。ハッシュから「x-単語-単語-2桁」を作る（重なる確率はとても小さい）。
// - 部員が特別に発行したIDなど、ハイフンを含むIDはそのままメンバーIDとして使える。
import { WORDS_A, WORDS_B } from "./member-words.ts";

/** 学籍番号の形（大文字にしてから比べる） */
export const STANDARD_FORMAT = /^([A-Z])(\d{2})(\d{3})$/;

/** メンバーIDとして使える文字（フォルダ名にもなる）。ハイフンを1つ以上含む */
export const MEMBER_ID_RE = /^(?=.*-)[a-z0-9][a-z0-9-]{2,39}$/;

const SIZE = 260000; // 10年 × 英字26 × 数字1000
const MULTIPLIER = 7919; // SIZE と互いに素（並べ替えを1対1にするため）
const OFFSET = 104729;

/** 全角を半角に、小文字を大文字にし、前後の空白を消す */
export function normalizeStudentId(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .trim()
    .toUpperCase();
}

/** 今の形の学籍番号なら 0〜259999 の番号と入学年度を返す。形が違えば null */
export function standardIndex(studentId: unknown): { index: number; year: number } | null {
  const m = STANDARD_FORMAT.exec(normalizeStudentId(studentId));
  if (!m) return null;
  const letter = m[1].charCodeAt(0) - 65;
  const yy = Number(m[2]);
  const num = Number(m[3]);
  return { index: (yy % 10) * 26000 + letter * 1000 + num, year: 2000 + yy };
}

function wordsAt(n: number): string {
  return `${WORDS_A[Math.floor(n / 512) % 512]}-${WORDS_B[n % 512]}`;
}

export type MemberIdResult = {
  /** 決められなければ "" */
  memberId: string;
  /** standard = 今の形の学籍番号から / fallback = 形が違う学籍番号から / direct = メンバーIDをそのまま */
  kind: "standard" | "fallback" | "direct";
  studentId: string;
};

/** 入力（学籍番号、またはメンバーID）からメンバーIDを決める */
export async function toMemberId(value: unknown): Promise<MemberIdResult> {
  const raw = String(value ?? "")
    .normalize("NFKC")
    .trim();
  if (!raw) return { memberId: "", kind: "direct", studentId: "" };
  // ハイフンを含むものはメンバーIDとして受け取る（学籍番号にはハイフンがない）
  if (raw.includes("-")) {
    const id = raw.toLowerCase();
    return { memberId: MEMBER_ID_RE.test(id) ? id : "", kind: "direct", studentId: "" };
  }
  const studentId = normalizeStudentId(raw);
  const std = standardIndex(studentId);
  if (std) {
    const n = (std.index * MULTIPLIER + OFFSET) % SIZE;
    return { memberId: `${std.year}-${wordsAt(n)}`, kind: "standard", studentId };
  }
  if (!/^[A-Z0-9]{3,20}$/.test(studentId)) return { memberId: "", kind: "fallback", studentId };
  const bytes = new Uint8Array(
    await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(studentId)),
  );
  const h = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  const two = String(Math.floor(h / (512 * 512)) % 100).padStart(2, "0");
  return { memberId: `x-${wordsAt(h % (512 * 512))}-${two}`, kind: "fallback", studentId };
}
