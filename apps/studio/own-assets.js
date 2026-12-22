// オリジナル素材（部員が自分で用意したファイル）の決まりごと。画面にも保存にもよらない計算だけを置く。
// ファイル・名前・フォルダ・ID はこのブラウザの全作品で共有し、コードには ID を直接書く。
//   共有: { id: "se-mine-k7q2xm", label, ext, size, dataUrl, genre, folder, addedAt }
//   作品: own = 取り込んだ（AI に使ってよいと伝える）素材の ID の配列
//   ファイルがないときの代わりの素材は、コードの standIns に書く（rules.js の readAssets / setAssets）
import { ASSET_TYPES } from "./rules.js";
import { GENRES, OWN_ID_RE } from "./library.js";

/** 名前とフォルダの長さ */
export const LABEL_MAX = 30;

/** 素材の ID: <ジャンル>-mine-<6文字>。登録したときに1回だけ決める（見まちがえやすい l・o・0・1 は使わない） */
export function newOwnId(genre) {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const random = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return `${genre}-mine-${[...random].map((n) => chars[n % chars.length]).join("")}`;
}

/** コードに書ける ID。前の形の ID（o…）には「<ジャンル>-mine-」を付ける（何度やっても同じ ID になる） */
export function commonId(a) {
  return OWN_ID_RE.test(a.id) ? a.id : `${genreOf(a)}-mine-${a.id}`;
}

/** 素材のジャンル（書いていなければファイルの種類から決める） */
export function genreOf(a) {
  if (a.genre && GENRES[a.genre]) return a.genre;
  return ASSET_TYPES[a.ext]?.kind === "sound" ? "se" : "icon";
}

/** ほかの素材と同じ名前なら、後ろに番号を付ける（ジャンプ → ジャンプ 2） */
export function uniqueLabel(label, others) {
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
export function foldersOf(assets, genre) {
  const names = new Set(assets.filter((a) => a.genre === genre && a.folder).map((a) => a.folder));
  return [...names].sort((a, b) => a.localeCompare(b, "ja"));
}

/**
 * 読み込んだ ZIP の素材を、共有の素材に入れる。ID はコードに書いてあるので変えない。同じ ID がもうあれば、それを使う。
 * @returns {{ own: string[], added: object[] }} ZIP に入っていた素材の ID と、新しく保存する素材
 */
export function absorbAssets(items, shared, makeId = newOwnId) {
  const own = [];
  const added = [];
  for (const item of items) {
    if (!ASSET_TYPES[item.ext] || !item.dataUrl) continue;
    const genre = genreOf(item);
    const id = OWN_ID_RE.test(item.name) ? item.name : makeId(genre);
    own.push(id);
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
  return { own, added };
}
