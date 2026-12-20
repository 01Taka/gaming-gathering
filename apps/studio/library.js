// 素材ライブラリ（library/catalog.json）の決まりごと。制作ページ・ビルド・テストで共通に使う
// 設計: docs/plans/asset-library.md
import { ASSET_TYPES, extOf } from "./rules.js";

/** ジャンル: フォルダ名・ID の頭・素材の種類 */
export const GENRES = {
  se: { label: "効果音", kind: "sound" },
  bgm: { label: "BGM", kind: "sound" },
  icon: { label: "アイコン", kind: "image" },
  bg: { label: "背景", kind: "image" },
};

/** ライブラリの素材ID: <ジャンル>-<半角の小文字・数字・-> */
export const LIBRARY_ID_RE = /^(se|bgm|icon|bg)-[a-z0-9][a-z0-9-]{0,40}$/;

/** 今ライブラリに入れてよいライセンス */
export const LICENSES = ["CC0"];

/**
 * catalog.json の中身を確かめ、問題の一覧を返す（空なら OK）。
 * fileExists(path) は library/ からの相対パスのファイルがあるかを返す関数（ブラウザでは省略可）
 */
export function validateCatalog(catalog, fileExists) {
  const errors = [];
  if (!catalog || !Array.isArray(catalog.assets)) {
    return ['catalog.json に "assets" の配列がありません'];
  }
  const ids = new Set();
  const files = new Set();
  catalog.assets.forEach((a, i) => {
    const where = `assets[${i}]${a && a.id ? `（${a.id}）` : ""}`;
    const bad = (msg) => errors.push(`${where}: ${msg}`);
    if (!a || typeof a !== "object") return bad("中身がありません");
    if (!LIBRARY_ID_RE.test(a.id || ""))
      bad("id は「ジャンル-英小文字」の形にしてください（例 se-coin）");
    if (ids.has(a.id)) bad("同じ id がほかにもあります");
    ids.add(a.id);
    const genre = GENRES[a.genre];
    if (!genre) bad(`genre は ${Object.keys(GENRES).join(" / ")} のどれかにしてください`);
    else if (a.id && !a.id.startsWith(`${a.genre}-`)) bad(`id は「${a.genre}-」で始めてください`);
    if (!a.name || typeof a.name !== "string") bad("name（日本語の名前）がありません");
    if (genre && a.kind !== genre.kind) bad(`kind は "${genre.kind}" にしてください`);
    if (!LICENSES.includes(a.license)) bad(`license は ${LICENSES.join(" / ")} だけです`);
    if (!a.source || typeof a.source !== "string")
      bad("source（出どころの URL かメンバーID）がありません");
    if (!a.author || typeof a.author !== "string") bad("author（作者）がありません");
    if (
      a.tags !== undefined &&
      !(Array.isArray(a.tags) && a.tags.every((t) => typeof t === "string"))
    )
      bad("tags は文字の配列にしてください");
    if (a.builtin !== undefined && typeof a.builtin !== "boolean")
      bad("builtin は true か false です");
    const file = a.file || "";
    const type = ASSET_TYPES[extOf(file)];
    if (!genre || !file.startsWith(`${a.genre}/`) || file.includes("..")) {
      bad(`file は「${a.genre || "ジャンル"}/ファイル名」にしてください`);
    } else if (!type || type.kind !== genre.kind) {
      bad("file の拡張子がジャンルに合っていません");
    } else if (fileExists && !fileExists(file)) {
      bad(`library/${file} がありません`);
    }
    if (files.has(file)) bad("同じ file をほかの素材も使っています");
    files.add(file);
  });
  return errors;
}

/** コードの中の文字列（"…" '…' `…`）に出てくるライブラリの素材IDを、catalog にあるものだけ返す */
export function libraryIdsIn(code, catalog) {
  const known = new Map(catalog.assets.map((a) => [a.id, a]));
  const used = new Set();
  for (const m of code.matchAll(/["'`]((?:se|bgm|icon|bg)-[a-z0-9-]+)["'`]/g)) {
    if (known.has(m[1])) used.add(m[1]);
  }
  return [...used].sort();
}
