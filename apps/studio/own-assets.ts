// オリジナル素材（部員が自分で用意したファイル）の決まりごと。画面にも保存にもよらない計算だけを置く。
// ファイル・名前・フォルダ・ID はこのブラウザの全作品で共有し、コードには ID を直接書く。
//   共有: { id: "se-mine-k7q2xm", label, ext, size, dataUrl, genre, folder, addedAt }
//   作品: 取り込んだ素材と、ファイルがないときの代わりは、コードの standIns にだけ書く（game-code.ts の readAssets / setAssets）
import { ASSET_TYPES, type Genre, GENRES, OWN_ID_RE } from "../../packages/shared/src/index.ts";
import type { OwnAsset } from "./db.ts";

/** 作品の ZIP に入っていた素材（name は拡張子を除いたファイル名） */
export type ZipAsset = Pick<OwnAsset, "ext" | "size" | "dataUrl"> & {
  name: string;
  label?: string;
  genre?: Genre;
  folder?: string;
};

/** 名前とフォルダの長さ */
export const LABEL_MAX = 30;

/** 素材の ID: <ジャンル>-mine-<6文字>。登録したときに1回だけ決める（見まちがえやすい l・o・0・1 は使わない） */
export function newOwnId(genre: Genre): string {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const random = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return `${genre}-mine-${[...random].map((n) => chars[n % chars.length]).join("")}`;
}

/** 素材のジャンル（書いていなければファイルの種類から決める） */
function genreOf(a: ZipAsset): Genre {
  if (a.genre && GENRES[a.genre]) return a.genre;
  return ASSET_TYPES[a.ext]?.kind === "sound" ? "se" : "icon";
}

/** ほかの素材と同じ名前なら、後ろに番号を付ける（ジャンプ → ジャンプ 2） */
export function uniqueLabel(label: string, others: { label: string }[]): string {
  const base = label.trim().slice(0, LABEL_MAX) || "素材";
  const used = new Set(others.map((a) => a.label));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const tail = ` ${n}`;
    const name = base.slice(0, LABEL_MAX - tail.length) + tail;
    if (!used.has(name)) return name;
  }
}

/** そのジャンルで使っているフォルダの名前（名前の順） */
export function foldersOf(assets: Pick<OwnAsset, "genre" | "folder">[], genre: Genre): string[] {
  const names = new Set(assets.filter((a) => a.genre === genre && a.folder).map((a) => a.folder));
  return [...names].sort((a, b) => a.localeCompare(b, "ja"));
}

/**
 * 読み込んだ ZIP の素材を、共有の素材に入れる。ID はコードに書いてあるので変えない。同じ ID がもうあれば、それを使う。
 * 返すのは、新しく保存する素材
 */
export function absorbAssets(items: ZipAsset[], shared: OwnAsset[], makeId = newOwnId): OwnAsset[] {
  const added: OwnAsset[] = [];
  for (const item of items) {
    if (!ASSET_TYPES[item.ext] || !item.dataUrl) continue;
    const genre = genreOf(item);
    const id = OWN_ID_RE.test(item.name) ? item.name : makeId(genre);
    const all = [...shared, ...added];
    if (all.some((a) => a.id === id)) continue;
    added.push({
      id,
      label: uniqueLabel(String(item.label ?? "").trim() || item.name || "素材", all),
      ext: item.ext,
      size: item.size,
      dataUrl: item.dataUrl,
      genre,
      folder: String(item.folder ?? "")
        .trim()
        .slice(0, LABEL_MAX),
      addedAt: Date.now(),
    });
  }
  return added;
}
