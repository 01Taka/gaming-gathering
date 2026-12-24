// 作品ID と安全な名前（制作ページが管理する）

/**
 * 作品ID: 英小文字1文字 + 英小文字・数字7文字で、数字を1つ以上ふくむ（例 k7q2xm4p）。
 * 数字を入れるのは、AI が自分で考えた読める名前（例 shooting）を作品ID と取り違えないため
 */
export const GAME_ID_RE = /^[a-z](?=[a-z0-9]*\d)[a-z0-9]{7}$/;

/** 新しい作品ID を作る（数字だけにならないよう、最初は英小文字） */
export function newGameId(random: () => number = defaultRandom): string {
  // 見まちがえやすい l・o・0・1 は使わない（部員がシートや PR で読むため）
  const letters = "abcdefghijkmnpqrstuvwxyz";
  const chars = letters + "23456789";
  for (;;) {
    let id = letters[Math.floor(random() * letters.length)];
    for (let i = 0; i < 7; i++) id += chars[Math.floor(random() * chars.length)];
    if (GAME_ID_RE.test(id)) return id;
  }
}

function defaultRandom(): number {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

/** 安全な名前: 英小文字と - だけ、2〜21 文字。フォルダ名は <安全な名前>-<作品ID>（全体で 30 文字以内） */
export const SLUG_RE = /^[a-z](?:[a-z]|-(?=[a-z])){1,20}$/;

/** AI や人が書いた名前を、安全な名前の形に直す。直せないときは "game" */
export function sanitizeSlug(text: unknown): string {
  const s = String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 21)
    .replace(/-+$/, "");
  return SLUG_RE.test(s) ? s : "game";
}

/** 作品のフォルダ名 <安全な名前>-<作品ID>（人が一覧で見つけやすいよう、名前を先にする） */
export function workFolderName(id: string, slug: unknown): string {
  return `${sanitizeSlug(slug)}-${id}`;
}

/**
 * フォルダ名の作品ID。なければ空の文字（サンプルと、作品ID のない古い作品）。
 * 安全な名前に数字は入らないので、どこにあっても見分けられる（前の形 <作品ID>-<安全な名前> のリンクも読める）
 */
export function gameIdOf(folder: string): string {
  return folder.split("-").find((part) => GAME_ID_RE.test(part)) ?? "";
}

/**
 * 遊ばれた統計で作品を見分ける印。フォルダ名の作品ID（安全な名前やメンバーID が変わっても同じ）。
 * サンプルは samples/<名前>、作品ID のない古い作品はフォルダ名
 */
export function workKeyOf(path: string): string {
  const [group, ...rest] = path.replace(/^games\//, "").split("/");
  const folder = rest.at(-1) ?? "";
  if (group === "samples") return `samples/${folder}`;
  return gameIdOf(folder) || folder;
}
