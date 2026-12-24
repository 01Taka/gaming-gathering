// サムネイル（遊んでいる場面の画像）の決まり
import { formatSize, LIMITS } from "./files.ts";

/** 作品のフォルダに入れるサムネイルのファイル名と、大きさ */
export const COVER_FILE = "cover.jpg";
export const COVER_WIDTH = 640;
export const COVER_HEIGHT = 360;

/**
 * サムネイルに使えるファイルか確かめる（JPEG の印・縦横・容量）。使えなければわけを、使えるなら "" を返す
 */
export function coverProblem(bytes: Uint8Array): string {
  if (bytes.length > LIMITS.cover)
    return `大きすぎます（${formatSize(bytes.length)}、上限 ${formatSize(LIMITS.cover)}）`;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return "JPEG ではありません";
  // 区切り（FF xx 長さ）を順にたどって、縦横が書いてあるところ（SOF）を探す
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const mark = bytes[at + 1];
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      const height = bytes[at + 5] * 256 + bytes[at + 6];
      const width = bytes[at + 7] * 256 + bytes[at + 8];
      return width === COVER_WIDTH && height === COVER_HEIGHT
        ? ""
        : `大きさが ${COVER_WIDTH}×${COVER_HEIGHT} ではありません`;
    }
    at += 2 + bytes[at + 2] * 256 + bytes[at + 3];
  }
  return "JPEG として読めません";
}

/** サムネイルの data URL を中身（バイト列）にする。サムネイルに使えなければ null */
export function coverBytes(url: unknown): Uint8Array<ArrayBuffer> | null {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(url ?? ""));
  if (!m || m[1].length > LIMITS.cover * 1.4) return null;
  try {
    const bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
    return coverProblem(bytes) ? null : bytes;
  } catch {
    return null;
  }
}
