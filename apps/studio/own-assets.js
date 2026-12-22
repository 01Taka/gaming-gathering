// オリジナル素材（部員が自分で用意したファイル）の決まりごと。画面にも保存にもよらない計算だけを置く。
// ファイル・名前・フォルダはこのブラウザの全作品で共有し、どの素材ID に割り当てるかは作品ごとに持つ。
//   共有: { id, label, ext, size, dataUrl, genre, folder, addedAt }
//   作品: own = { [素材ID]: オリジナル素材の id }（1つの素材ID に1つ、1つの素材は1つの素材ID にだけ）
import { ASSET_TYPES } from "./rules.js";
import { GENRES } from "./library.js";

/** 名前とフォルダの長さ */
export const LABEL_MAX = 30;

export function newOwnId() {
  return `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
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

/** その素材を、この作品のどの素材ID に割り当てているか（なければ ""） */
export function slotOf(own, assetId) {
  return Object.keys(own).find((slot) => own[slot] === assetId) ?? "";
}

/**
 * 素材を素材ID に割り当てた、新しい対応表を返す。
 * その素材ID に入っていた素材は moveOldTo に移す（"" ならこの作品から外す）
 */
export function assignOwn(own, assetId, slot, moveOldTo = "") {
  const next = { ...own };
  const old = next[slot];
  const from = slotOf(next, assetId);
  if (from) delete next[from];
  if (old && old !== assetId && moveOldTo && !next[moveOldTo]) next[moveOldTo] = old;
  next[slot] = assetId;
  return next;
}

/**
 * 作品に付いていた素材（前の版の作品や、読み込んだ ZIP の素材）を、共有の素材に入れる。
 * 同じジャンルで中身も同じファイルは1つにまとめる（同じ作品の2か所で使っているときは分けておく）。
 * @returns {{ own: Record<string, string>, added: object[] }} 作品の対応表と、新しく保存する素材
 */
export function absorbAssets(items, shared, makeId = newOwnId) {
  const own = {};
  const added = [];
  for (const item of items) {
    if (!ASSET_TYPES[item.ext] || !item.dataUrl) continue;
    const genre = genreOf(item);
    const taken = new Set(Object.values(own));
    let a = [...shared, ...added].find(
      (o) => o.genre === genre && o.dataUrl === item.dataUrl && !taken.has(o.id),
    );
    if (!a) {
      a = {
        id: makeId(),
        label: uniqueLabel(String(item.label ?? "").trim() || item.name || "素材", [
          ...shared,
          ...added,
        ]),
        ext: item.ext,
        size: item.size,
        dataUrl: item.dataUrl,
        genre,
        folder: String(item.folder ?? "")
          .trim()
          .slice(0, LABEL_MAX),
        addedAt: Date.now(),
      };
      added.push(a);
    }
    if (item.fallback && !own[item.fallback]) own[item.fallback] = a.id;
  }
  return { own, added };
}

/**
 * 素材を作品ごとに持っていた前の版のデータを、共有の形に直す。
 * @returns {{ projects: object[], added: object[] }} 書き換える作品と、新しく保存する素材
 */
export function migrateProjects(projects, shared, makeId = newOwnId) {
  const changed = [];
  const added = [];
  for (const p of projects) {
    if (!p.assets) continue;
    const { assets, assetSeq: _seq, ...rest } = p;
    const r = absorbAssets(assets, [...shared, ...added], makeId);
    added.push(...r.added);
    changed.push({ ...rest, own: { ...r.own, ...p.own } });
  }
  return { projects: changed, added };
}
