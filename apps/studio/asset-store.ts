// 素材そのもの: 素材ライブラリ（library/）と、このブラウザのオリジナル素材（全作品で共有）
import {
  ASSET_TYPES,
  type AssetKind,
  BUILTIN_SE,
  type Catalog,
  compactAssetLines,
  defaultStandIn,
  extOf,
  type Genre,
  genreOfId,
  GENRES,
  type LibraryAsset,
  OWN_ID_RE,
  standInKind,
} from "../../packages/shared/src/index.ts";
import { listOwnAssets, type OwnAsset } from "./db.ts";
import { setStudio } from "./state.ts";
import { bytesToDataUrl, fresh } from "./ui.ts";

/** 素材を読み直したことを、画面（React）に知らせる */
const tellRead = () => setStudio(({ assetsRead }) => ({ assetsRead: assetsRead + 1 }));

// ---------------- ライブラリ ----------------

type Library = {
  assets: LibraryAsset[];
  byId: Map<string, LibraryAsset>;
  groups: NonNullable<Catalog["groups"]>;
  sites: Partial<Record<Genre, { name: string; url: string }[]>>;
  loaded: boolean;
  failed: boolean;
};

/** library/ の素材の一覧（catalog.json）と、おすすめのサイト */
export const lib: Library = {
  assets: [],
  byId: new Map(),
  groups: {},
  sites: {},
  loaded: false,
  failed: false,
};
/** ライブラリを読み終わるまで待つため */
let ready = Promise.resolve();
export const libraryReady = () => ready;

export function loadLibrary() {
  ready = readLibrary();
  return ready;
}

async function readLibrary() {
  try {
    const [catalog, sites] = await Promise.all([
      fetch(fresh("../library/catalog.json")).then((r) => (r.ok ? r.json() : Promise.reject())),
      fetch(fresh("../library/sites.json")).then((r) => (r.ok ? r.json() : {})),
    ]);
    lib.assets = Array.isArray(catalog.assets) ? catalog.assets : [];
    lib.groups = catalog.groups && typeof catalog.groups === "object" ? catalog.groups : {};
    lib.sites = sites && typeof sites === "object" ? sites : {};
  } catch {
    lib.failed = true;
  }
  lib.byId = new Map(lib.assets.map((a) => [a.id, a]));
  lib.loaded = true;
  tellRead();
}

export function libUrl(a: LibraryAsset): string {
  return `../library/${a.file}`;
}

/** ライブラリの素材の data URL（ゲーム画面に渡すため。一度読んだら覚えておく） */
const libDataUrls = new Map<string, string>();

export async function libDataUrl(id: string): Promise<string | null> {
  const known = libDataUrls.get(id);
  if (known) return known;
  const a = lib.byId.get(id);
  if (!a) return null;
  try {
    const res = await fetch(libUrl(a));
    if (!res.ok) return null;
    const url = await bytesToDataUrl(
      new Uint8Array(await res.arrayBuffer()),
      res.headers.get("content-type") || ASSET_TYPES[extOf(a.file)]?.mime,
    );
    libDataUrls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

const OTHER_GROUP = "その他";

export const groupOf = (a: { group?: string }) => a.group || OTHER_GROUP;

/** ジャンルの中の小ジャンル（catalog.json の groups の順。書いていないものは「その他」） */
export function groupsOf(genre: Genre, assets: { group?: string }[]): string[] {
  const order = [...(lib.groups[genre] ?? [])];
  for (const a of assets) {
    const g = groupOf(a);
    if (!order.includes(g)) order.push(g);
  }
  return order.filter((g) => assets.some((a) => groupOf(a) === g));
}

// ---------------- オリジナル素材 ----------------

/** オリジナル素材（全作品で共有）。コードには ID を直接書く */
export let ownAssets: OwnAsset[] = [];

export async function refreshOwnAssets() {
  ownAssets = await listOwnAssets();
  tellRead();
}

/** 名前やフォルダを変えた素材に取りかえる（保存はしない） */
export function replaceOwnAsset(asset: OwnAsset) {
  ownAssets = ownAssets.map((a) => (a.id === asset.id ? asset : a));
  tellRead();
}

export function ownById(id: string): OwnAsset | undefined {
  return ownAssets.find((a) => a.id === id);
}

// ---------------- 素材の見せ方 ----------------

/** 「無音」という音の ID（画面の中だけで使う。コードには null と書く） */
export const SILENT_ID = "silent";

/** 画面に出す素材1つ。ライブラリ・内蔵の音・オリジナル素材を、同じ形で扱う */
export type AssetItem = {
  id: string;
  genre: Genre;
  kind: AssetKind;
  name: string;
  /** 名前の下に出す小さな文字 */
  meta: string;
  src: string;
  source: "library" | "builtin" | "own" | "missing" | "silent" | "color" | "emoji";
};

export function describeAsset(id: string): AssetItem {
  const genre = genreOfId(id);
  const item = { id, genre, kind: GENRES[genre]?.kind ?? "image", name: id, meta: id, src: "" };
  if (id === SILENT_ID)
    return { ...item, kind: "sound", name: "無音", meta: "音は鳴りません", source: "silent" };
  if (Object.hasOwn(BUILTIN_SE, id))
    return { ...item, name: BUILTIN_SE[id], meta: "内蔵の音", source: "builtin" };
  const own = ownById(id);
  if (own) return { ...item, name: own.label, src: own.dataUrl, source: "own" };
  const a = lib.byId.get(id);
  if (a) return { ...item, name: a.name, src: libUrl(a), source: "library" };
  return { ...item, source: "missing" };
}

/** 画面での名前（例「コイン」（内蔵の音）） */
export function assetName(id: string): string {
  const { name, source } = describeAsset(id);
  if (source === "missing") return id;
  return `「${name}」${source === "builtin" ? "（内蔵の音）" : ""}`;
}

/** AI に送る文章での名前 */
export function promptName(id: string): string {
  return `${OWN_ID_RE.test(id) ? "自分の素材" : ""}${assetName(id)}`;
}

/** 代わりの見え方・聞こえ方 */
export type StandInLook = {
  /** 使える値か（使えなければ、初期値のときと同じになる） */
  ok: boolean;
  kind: "library" | "builtin" | "color" | "emoji" | "silent";
  /** 文章の中での呼び方 */
  text: string;
  /** 行に出す形 */
  item: AssetItem;
};

/** オリジナル素材の代わりが、提出した作品でどう見えるか・聞こえるか */
export function standInOf(id: string, value: string | null): StandInLook {
  const genre = genreOfId(id);
  // ライブラリを読めていないときは、使えないと決めつけない
  const find = (to: string) =>
    lib.byId.get(to) ?? (lib.loaded && !lib.failed ? undefined : { genre });
  const kind = standInKind(genre, value, find);
  if (kind === "library" || kind === "builtin")
    return { ok: true, kind, text: assetName(value!), item: describeAsset(value!) };
  if (GENRES[genre].kind === "sound") {
    const item = describeAsset(SILENT_ID);
    if (value) item.meta = `「${value}」は使えません`;
    return { ok: !value, kind: "silent", text: item.name, item };
  }
  const look = (kind ? value : defaultStandIn(id)) ?? "";
  const item: AssetItem = {
    id: look,
    genre,
    kind: "image",
    name: look,
    meta: "",
    src: "",
    source: "color",
  };
  if (!kind && value) item.meta = `「${value}」は使えません`;
  if (kind === "emoji") Object.assign(item, { name: "絵文字", source: "emoji" });
  return { ok: Boolean(kind), kind: kind || "color", text: look, item };
}

// ---------------- AI に送る一覧 ----------------

/** ジャンルごとの、コードでの使い方（AI に送る文章の見出し） */
const GENRE_USAGE: Record<Genre, string> = {
  icon: 'g.add.image({ x, y, name: "素材ID" }) で使う',
  bg: 'g.add.image({ x: 640, y: 360, name: "素材ID", w: 1280, h: 720, layer: 0 }) で使う',
  se: 'g.sound.play("素材ID") で使う',
  bgm: 'g.music.play("素材ID") で使う',
};

/** ジャンル → 小ジャンル → 素材の順に、AI に送る行を作る */
function assetListLines(
  assets: { id: string; name: string; genre: Genre; group?: string }[],
  { grouped = false } = {},
): string[] {
  const lines: string[] = [];
  for (const genre of Object.keys(GENRES) as Genre[]) {
    const list = assets.filter((a) => a.genre === genre);
    if (!list.length) continue;
    lines.push("", `### ${GENRES[genre].label}（${GENRE_USAGE[genre]}）`);
    if (!grouped) {
      lines.push(...compactAssetLines(list));
      continue;
    }
    for (const g of groupsOf(genre, list)) {
      const inGroup = list.filter((a) => groupOf(a) === g);
      lines.push("", `#### ${g}`, ...compactAssetLines(inGroup));
    }
  }
  return lines;
}

/** この作品に取り込んだ素材の一覧。なければ "" */
export function importedText(ids: string[]): string {
  const items = ids
    .map(describeAsset)
    .filter((a) => a.source !== "missing")
    .map((a) => (a.source === "own" ? { ...a, name: promptName(a.id) } : a));
  if (!items.length) return "";
  return [
    "## このゲームに取り込んだ素材",
    "",
    "コードでは素材ID を使ってください。私が素材名で頼んだときは、この一覧をもとに素材ID に置きかえてください。",
    "- 素材ID: 素材名",
    ...assetListLines(items),
  ].join("\n");
}

/** ライブラリの全素材の一覧（「素材に関する依頼」で送る）。読み込めていなければ "" */
export function catalogText(): string {
  if (!lib.assets.length) return "";
  return [
    "## 素材一覧（素材ライブラリ）",
    "",
    "コードでは素材ID を使ってください。素材名は元の英語のファイル名を訳したものです。",
    "「se-ui-switch-1〜38」のように番号の範囲を書いた行は、番号だけ違う似た音です（se-ui-switch-1 から se-ui-switch-38 まで使えます）。",
    "- 素材ID: 素材名",
    ...assetListLines(sortCatalog(lib.assets), { grouped: true }),
  ].join("\n");
}

/** catalog.json の並び（パックの中のファイル名の順）のまま、ジャンルの順に並べる */
function sortCatalog(assets: LibraryAsset[]): LibraryAsset[] {
  const order = Object.keys(GENRES);
  return [...assets].sort((a, b) => order.indexOf(a.genre) - order.indexOf(b.genre));
}
