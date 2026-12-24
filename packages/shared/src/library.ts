// 素材ライブラリ（library/catalog.json）の決まりごと。制作ページ・ビルド・テストで共通に使う
// 設計: docs/plans/asset-library.md
import { ASSET_TYPES, type AssetKind, extOf } from "./files.ts";

export type Genre = "se" | "bgm" | "icon" | "bg";

/** ジャンル: フォルダ名・ID の頭・素材の種類 */
export const GENRES: Record<Genre, { label: string; kind: AssetKind }> = {
  se: { label: "効果音", kind: "sound" },
  bgm: { label: "BGM", kind: "sound" },
  icon: { label: "アイコン", kind: "image" },
  bg: { label: "背景", kind: "image" },
};

/** ライブラリの素材ID: <ジャンル>-<半角の小文字・数字・-> */
export const LIBRARY_ID_RE = /^(se|bgm|icon|bg)-[a-z0-9][a-z0-9-]{0,40}$/;

/** ライブラリの素材1つ */
export type LibraryAsset = {
  id: string;
  genre: Genre;
  kind: AssetKind;
  name: string;
  /** library/ からの相対パス */
  file: string;
  license: string;
  /** 出どころの URL かメンバーID */
  source: string;
  author: string;
  tags?: string[];
  /** 小ジャンル */
  group?: string;
};

/** library/catalog.json の中身。groups は小ジャンルの名前で、並べる順番にもなる */
export type Catalog = {
  assets: LibraryAsset[];
  groups?: Partial<Record<Genre, string[]>>;
};

/** 今ライブラリに入れてよいライセンス */
export const LICENSES = ["CC0"];

/**
 * catalog.json の中身を確かめ、問題の一覧を返す（空なら OK）。
 * fileExists(path) は library/ からの相対パスのファイルがあるかを返す関数（ブラウザでは省略可）
 */
export function validateCatalog(data: unknown, fileExists?: (path: string) => boolean): string[] {
  const errors: string[] = [];
  // 人が書いたファイルなので、型のとおりとは限らない。1つずつ確かめる
  const catalog = data as { assets?: unknown; groups?: unknown } | null | undefined;
  if (!catalog || !Array.isArray(catalog.assets)) {
    return ['catalog.json に "assets" の配列がありません'];
  }
  const groups = (catalog.groups ?? {}) as Record<string, unknown>;
  if (typeof groups !== "object" || Array.isArray(groups)) {
    errors.push('"groups" は { ジャンル: [小ジャンルの名前] } の形にしてください');
  } else {
    for (const [genre, list] of Object.entries(groups)) {
      if (!Object.hasOwn(GENRES, genre)) errors.push(`groups の ${genre} はジャンルではありません`);
      if (!Array.isArray(list) || !list.every((g) => typeof g === "string" && g.trim()))
        errors.push(`groups.${genre} は小ジャンルの名前の配列にしてください`);
    }
  }
  const ids = new Set<unknown>();
  const files = new Set<string>();
  catalog.assets.forEach((a: (Partial<LibraryAsset> & { builtin?: unknown }) | null, i) => {
    const where = `assets[${i}]${a && a.id ? `（${a.id}）` : ""}`;
    const bad = (msg: string): void => {
      errors.push(`${where}: ${msg}`);
    };
    if (!a || typeof a !== "object") return bad("中身がありません");
    if (!LIBRARY_ID_RE.test(a.id || ""))
      bad("id は「ジャンル-英小文字」の形にしてください（例 se-coin）");
    else if (/^[a-z]+-mine-/.test(a.id || ""))
      bad("「〇〇-mine-」で始まる id はオリジナル素材の ID なので使えません");
    if (ids.has(a.id)) bad("同じ id がほかにもあります");
    ids.add(a.id);
    const genre = a.genre && GENRES[a.genre];
    if (!genre) bad(`genre は ${Object.keys(GENRES).join(" / ")} のどれかにしてください`);
    else if (a.id && !a.id.startsWith(`${a.genre}-`)) bad(`id は「${a.genre}-」で始めてください`);
    if (!a.name || typeof a.name !== "string") bad("name（日本語の名前）がありません");
    if (genre && a.kind !== genre.kind) bad(`kind は "${genre.kind}" にしてください`);
    if (!LICENSES.includes(a.license ?? "")) bad(`license は ${LICENSES.join(" / ")} だけです`);
    if (!a.source || typeof a.source !== "string")
      bad("source（出どころの URL かメンバーID）がありません");
    if (!a.author || typeof a.author !== "string") bad("author（作者）がありません");
    if (
      a.tags !== undefined &&
      !(Array.isArray(a.tags) && a.tags.every((t) => typeof t === "string"))
    )
      bad("tags は文字の配列にしてください");
    if (a.group !== undefined) {
      const list = a.genre && groups[a.genre];
      if (typeof a.group !== "string" || !a.group.trim())
        bad("group は小ジャンルの名前にしてください");
      else if (Array.isArray(list) && !list.includes(a.group))
        bad(`group「${a.group}」が groups.${a.genre} にありません`);
    }
    if (a.builtin !== undefined)
      bad("builtin はなくなりました（素材は AI が一覧から選び、使われたものを自動で取り込みます）");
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

/** ID だけ分かればよいときの catalog */
type IdList = { assets: { id: string }[] };

/** コードの中の文字列（"…" '…' `…`）に出てくるライブラリの素材IDを、catalog にあるものだけ返す */
export function libraryIdsIn(code: string, catalog: IdList): string[] {
  const known = new Set(catalog.assets.map((a) => a.id));
  const used = new Set<string>();
  for (const m of code.matchAll(/["'`]((?:se|bgm|icon|bg)-[a-z0-9-]+)["'`]/g)) {
    if (known.has(m[1])) used.add(m[1]);
  }
  return [...used].sort();
}

/** エンジンに内蔵の効果音（ファイルがなくても鳴る） */
export const BUILTIN_SE: Record<string, string> = {
  jump: "ジャンプ",
  coin: "コイン",
  shoot: "発射",
  hit: "当たる",
  explosion: "爆発",
  powerup: "パワーアップ",
  click: "クリック",
};

/** コードの中の g.sound.play("…") に直接書いてある、内蔵の効果音 */
export function builtinSeIn(code: string): string[] {
  const used = new Set<string>();
  for (const m of code.matchAll(/\bsound\s*\.\s*play\s*\(\s*["'`]([a-z]+)["'`]/g)) {
    if (Object.hasOwn(BUILTIN_SE, m[1])) used.add(m[1]);
  }
  return [...used].sort();
}

/**
 * オリジナル素材の ID（se-mine-k7q2xm など）。登録したときに決まり、どの作品でも同じ。
 * 提出した作品ではファイルがないので、standIns の代わりになる（初期値は game-code.ts の defaultStandIn）
 */
export const OWN_ID_RE = /^(se|bgm|icon|bg)-mine-([a-z0-9][a-z0-9-]{0,29})$/;

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const EMOJI_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;

/** 素材ID のジャンル（se-coin → se） */
export function genreOfId(id: string): Genre {
  return Object.hasOwn(BUILTIN_SE, id) ? "se" : (id.slice(0, id.indexOf("-")) as Genre);
}

/**
 * オリジナル素材（ジャンルは genre）の代わりに書いた値の種類。使えない値なら ""。
 * find は、ライブラリの素材を ID でさがす関数
 */
export function standInKind(
  genre: Genre,
  value: string | null | undefined,
  find: (id: string) => { genre: Genre } | undefined,
): "library" | "builtin" | "color" | "emoji" | "" {
  if (!value) return "";
  if (genre === "se" && Object.hasOwn(BUILTIN_SE, value)) return "builtin";
  if (find(value)?.genre === genre) return "library";
  if (GENRES[genre].kind !== "image") return "";
  if (COLOR_RE.test(value)) return "color";
  // 長い文章は絵文字として扱わない（1文字でも、組み合わせの絵文字は長くなる）
  return genre === "icon" && value.length <= 16 && EMOJI_RE.test(value) ? "emoji" : "";
}

/** コードの中の文字列に出てくるオリジナル素材の ID */
export function ownIdsIn(code: string): string[] {
  const used = new Set<string>();
  for (const m of code.matchAll(/["'`]((?:se|bgm|icon|bg)-mine-[a-z0-9-]+)["'`]/g)) {
    if (OWN_ID_RE.test(m[1])) used.add(m[1]);
  }
  return [...used].sort();
}

/**
 * コードに書かれているのに、ライブラリにない素材ID（AI が作ってしまった ID など）。
 * 「se-」などで始まる文字列だけを見る
 */
export function unknownLibraryIdsIn(code: string, catalog: IdList): string[] {
  const known = new Set(catalog.assets.map((a) => a.id));
  const unknown = new Set<string>();
  for (const m of code.matchAll(/["'`]((?:se|bgm|icon|bg)-[a-z0-9-]+)["'`]/g)) {
    if (!known.has(m[1]) && !OWN_ID_RE.test(m[1])) unknown.add(m[1]);
  }
  return [...unknown].sort();
}

/**
 * AI に送る素材一覧の行（渡した順）。番号だけ違う素材（se-ui-switch-1 〜 38 など）は1行にまとめる。
 * 例: 「- se-impact-glass-heavy-0〜4: 衝撃（ガラス・強） 0〜4」
 */
export function compactAssetLines(assets: { id: string; name: string }[]): string[] {
  const runs: { prefix: string; base: string; from: number; to: number; line: string }[] = [];
  for (const a of assets) {
    const idm = /^(.*-)(\d+)$/.exec(a.id);
    const nm = / (\d+)$/.exec(a.name);
    const last = runs.at(-1);
    const line = `- ${a.id}: ${a.name}`;
    if (idm && nm && Number(idm[2]) === Number(nm[1])) {
      const n = Number(idm[2]);
      const base = a.name.slice(0, -nm[0].length);
      if (last?.prefix === idm[1] && last.base === base && n === last.to + 1) {
        last.to = n;
        continue;
      }
      runs.push({ prefix: idm[1], base, from: n, to: n, line });
      continue;
    }
    runs.push({ prefix: "", base: "", from: 0, to: 0, line });
  }
  return runs.map((r) =>
    r.from === r.to ? r.line : `- ${r.prefix}${r.from}〜${r.to}: ${r.base} ${r.from}〜${r.to}`,
  );
}

/** ライブラリの素材を、ジャンルの順・名前の順に並べる */
export function sortLibrary<T extends { genre: Genre; name: string }>(assets: T[]): T[] {
  const order = Object.keys(GENRES);
  return [...assets].sort(
    (a, b) => order.indexOf(a.genre) - order.indexOf(b.genre) || a.name.localeCompare(b.name, "ja"),
  );
}
