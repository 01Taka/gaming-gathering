// この作品の素材の状態: コードと、覚えてある変更（wishes）を合わせて読むところ。貼り付けたコードを整え、AI に伝える材料も作る。
// 計算は asset-work.ts、画面は AssetEditor.tsx と AssetWarning.tsx
import {
  defaultStandIn,
  type Genre,
  GENRES,
  hideAssets,
  hideImports,
  libraryIdsIn,
  nullImagesIn,
  OWN_ID_RE,
  ownIdsIn,
  readAssets,
  setAssets,
  unknownLibraryIdsIn,
} from "../../packages/shared/src/index.ts";
import {
  assetName,
  describeAsset,
  importedText,
  lib,
  libDataUrl,
  libraryReady,
  ownAssets,
  ownById,
  promptName,
  standInOf,
} from "./asset-store.ts";
import {
  type Assets,
  assetsInCode,
  type CodeAssets,
  countWishes,
  desiredAssets,
  dropMissing,
  importsOf,
  readWishes,
  standInOnly,
  takeCode,
  unmetWishes,
  usedAssets,
} from "./asset-work.ts";
import type { Project, Wishes } from "./db.ts";
import { type AssetState, swapsText } from "./prompts.ts";
import { getStudio } from "./state.ts";
import { toast } from "./ui.ts";

export const hasCode = () => Boolean(getStudio().draft.code.trim());

/** ファイルを消したオリジナル素材は、コードで使っているときだけ数える */
export const exists = (id: string, used: Set<string>) =>
  !OWN_ID_RE.test(id) || Boolean(ownById(id)) || used.has(id);

/** 前に読んだコードの状態。1文字打つたびに何度も聞かれるので、コードと素材が同じあいだは読み直さない */
let cache: { code: string; library: unknown; own: unknown; state: CodeAssets } | null = null;

/** コードに書いてある状態（使っていなくて、ファイルも消した素材は除く） */
function stateOf(code: string): CodeAssets {
  if (cache?.code === code && cache.library === lib.byId && cache.own === ownAssets)
    return cache.state;
  const base = assetsInCode(code, lib);
  const standIns = Object.entries(base.standIns).filter(([id]) => exists(id, base.used));
  const state = { ...base, standIns: Object.fromEntries(standIns) };
  cache = { code, library: lib.byId, own: ownAssets, state };
  return state;
}

/** 覚えてある変更（ファイルを消した素材のものは除く） */
const savedWishes = (used: Set<string>) =>
  dropMissing(readWishes(getStudio().draft.wishes), (id) => exists(id, used));

export type AssetsNow = {
  /** コードの状態 */
  base: CodeAssets;
  /** まだコードに入っていない変更 */
  wishes: Wishes;
  /** 変更が全部入ったときの状態 */
  now: Assets;
};

/** 開いている作品の、今の状態 */
export function current(): AssetsNow {
  const base = stateOf(getStudio().draft.code);
  const wishes = unmetWishes(base, savedWishes(base.used));
  return { base, wishes, now: desiredAssets(base, wishes) };
}

/** まだコードに入っていない変更の説明（1件につき1行） */
export function changeLines({ wishes, now } = current()): string[] {
  const standIn = (id: string) => `代わりは${standInOf(id, now.standIns[id]).text}`;
  return [
    ...Object.entries(wishes.imports).map(([id, wanted]) => {
      if (!wanted) return `${assetName(id)}の取り込みをやめる`;
      return `${assetName(id)}を取り込む${OWN_ID_RE.test(id) ? `（${standIn(id)}）` : ""}`;
    }),
    ...standInOnly(wishes).map((id) => `${assetName(id)}の${standIn(id)}`),
    ...Object.entries(wishes.swaps).map(
      ([from, to]) => `${assetName(from)}を${assetName(to)}に入れ替える`,
    ),
  ];
}

/** まだコードに入っていない変更があるか */
export const hasWishes = () => hasCode() && countWishes(current().wishes) > 0;

/** 素材をジャンルごとに分ける（used（コードで使っている素材）が先、あとは名前の順）。素材のないジャンルは入れない */
export function assetsByGenre(ids: Iterable<string>, used: Set<string>) {
  const items = [...ids]
    .filter((id) => exists(id, used))
    .map(describeAsset)
    .filter((a) => a.source !== "missing" || OWN_ID_RE.test(a.id))
    .sort(
      (a, b) =>
        Number(used.has(b.id)) - Number(used.has(a.id)) || a.name.localeCompare(b.name, "ja"),
    );
  return Object.entries(GENRES)
    .map(([genre, { label }]) => ({
      genre: genre as Genre,
      label,
      items: items.filter((a) => a.genre === genre),
    }))
    .filter((g) => g.items.length > 0);
}

/** 今のコードに取り込んである素材（ジャンルごと）と、オリジナル素材の代わり */
export function importedAssets() {
  const { base } = current();
  return { genres: assetsByGenre(importsOf(base), base.used), standIns: base.standIns };
}

// ---------------- 作品とコード ----------------

/** 作品のオリジナル素材の ID: 使っているもの・取り込んだもの・これから取り込むもの（ファイルを消したものは、使っているときだけ） */
export function ownIdsOf(work: Pick<Project, "code" | "wishes">): string[] {
  const used = new Set(ownIdsIn(hideAssets(work.code)));
  const imported = Object.keys(readAssets(work.code).standIns);
  const { imports, swaps } = readWishes(work.wishes);
  const coming = [...Object.keys(imports).filter((id) => imports[id]), ...Object.values(swaps)];
  return [...new Set([...used, ...imported, ...coming.filter((id) => OWN_ID_RE.test(id))])]
    .filter((id) => exists(id, used))
    .sort();
}

// ---------------- コードと素材 ----------------

const names = (ids: string[]) => ids.map(assetName).join("");

/**
 * 貼り付けたコードの素材を、今の作品に合わせて整える。合った変更は忘れる
 * @param code 貼り付けたコード
 * @param before 前のコード（「前のバージョンに戻して作る」なら戻る版。新しい作品なら null）
 * @param notices 知らせることがあれば足す
 */
export async function takePastedAssets(
  code: string,
  before: string | null,
  notices: string[],
): Promise<{ code: string; wishes: Wishes }> {
  await libraryReady();
  const written = assetsInCode(code, lib);
  if (before === null) {
    const assets = { imports: written.library, standIns: written.standIns };
    return { code: setAssets(code, assets), wishes: readWishes() };
  }
  const { assets, wishes, restored, kept, changed, added } = takeCode(
    written,
    stateOf(before),
    savedWishes(written.used),
    nullImagesIn(code),
  );
  if (restored.length)
    notices.push(`コードから抜けていた取り込みを補いました（${names(restored)}）`);
  if (kept.length)
    notices.push(`画像の代わりに null は使えないので、前の代わりにしました（${names(kept)}）`);
  for (const { id, from, to } of changed)
    notices.push(
      `${assetName(id)}の代わりが、${standInOf(id, from).text}から${standInOf(id, to).text}に変わりました`,
    );
  const left = countWishes(wishes);
  if (left) notices.push(`頼んだ素材の変更が、まだ ${left} 件コードに入っていません`);
  if (added.length) {
    const rest = added.length > 3 ? `ほか ${added.length - 3} 個` : "";
    toast(`コードで使われている素材を取り込みました: ${names(added.slice(0, 3))}${rest}`);
  }
  return { code: setAssets(code, assets), wishes };
}

/** ライブラリにない素材ID（AI が作ってしまったもの）があれば知らせる */
export async function warnUnknownAssets(code: string) {
  await libraryReady();
  if (lib.failed) return;
  const { own } = usedAssets(code, lib);
  const unknown = [
    ...unknownLibraryIdsIn(hideImports(code), lib),
    ...own.filter((id) => !ownById(id)),
  ];
  if (unknown.length) {
    toast(
      `素材一覧にない素材ID があります: ${unknown.join(", ")}。この音や画像は出ません。AI に「素材一覧にある素材IDだけを使って」と伝えてください`,
      8000,
      { warn: true },
    );
  }
}

/** ゲーム画面に渡す素材: コードに出てくるライブラリ・オリジナルの素材（代わりも入れる） */
export async function playAssets(code: string, { own = true } = {}) {
  await libraryReady();
  const assets: Record<string, string> = {};
  for (const id of libraryIdsIn(hideImports(code), lib)) {
    const url = await libDataUrl(id);
    if (url) assets[id] = url;
  }
  for (const id of own ? ownIdsIn(code) : []) {
    const a = ownById(id);
    if (a) assets[id] = a.dataUrl;
  }
  return assets;
}

/** 提出の前の確認に出す、オリジナル素材の項目。代わりが使えないものと、初期値のままのものを知らせる */
export function assetChecks(): { state: "ok" | "warn"; text: string }[] {
  const { code } = getStudio().draft;
  if (!hasCode()) return [];
  const { standIns } = readAssets(code);
  const items: ReturnType<typeof assetChecks> = [];
  let covered = 0;
  for (const id of usedAssets(code, lib).own) {
    const value = standIns[id] ?? defaultStandIn(id);
    const { ok, kind, text } = standInOf(id, value);
    if (ok && value !== defaultStandIn(id)) {
      covered++;
      continue;
    }
    const why = ok ? "代わりが初期値のままな" : `代わりの「${value}」が使えない`;
    const after = kind === "silent" ? "鳴りません" : `色（${text}）だけになります`;
    items.push({
      state: "warn",
      text: `オリジナル素材${assetName(id)}は、${why}ので、提出した作品では${after}（素材エディタで選べます）`,
    });
  }
  const lines = changeLines();
  if (lines.length)
    items.push({
      state: "warn",
      text: `まだコードに入っていない素材の変更があります（${lines.join("、")}）。このまま提出すると、今のコードのとおりになります`,
    });
  if (covered) {
    items.unshift({
      state: "ok",
      text: `オリジナル素材 ${covered} 個は、提出した作品では代わりの素材になります`,
    });
  }
  return items;
}

// ---------------- AI に送る文章 ----------------

/** 今のコードに取り込んである素材の一覧（なければ ""） */
export const importedAssetsText = () => importedText(importsOf(current().base));

/** 今のコードの素材（AI に送る形） */
export function codeAssets(): AssetState {
  const { library, standIns } = current().base;
  return { imports: library, standIns, fixed: [] };
}

/** 素材の理想の状態を伝える材料（一覧・imports と standIns・入れ替え） */
export function wishedAssets() {
  const { wishes, now } = current();
  const named = (id: string) => ({ id, name: promptName(id) });
  return {
    assetsText: importedText(importsOf(now)),
    assets: {
      imports: now.library,
      standIns: now.standIns,
      fixed: Object.keys(wishes.standIns).filter((id) => now.standIns[id] === defaultStandIn(id)),
    },
    swapsText: swapsText(
      Object.entries(wishes.swaps).map(([from, to]) => ({ from: named(from), to: named(to) })),
    ),
  };
}
