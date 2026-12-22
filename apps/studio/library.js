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
  // 小ジャンル（groups）: { ジャンル: [小ジャンルの名前, …] }。並べる順番にもなる
  const groups = catalog.groups ?? {};
  if (typeof groups !== "object" || Array.isArray(groups)) {
    errors.push('"groups" は { ジャンル: [小ジャンルの名前] } の形にしてください');
  } else {
    for (const [genre, list] of Object.entries(groups)) {
      if (!GENRES[genre]) errors.push(`groups の ${genre} はジャンルではありません`);
      if (!Array.isArray(list) || !list.every((g) => typeof g === "string" && g.trim()))
        errors.push(`groups.${genre} は小ジャンルの名前の配列にしてください`);
    }
  }
  const ids = new Set();
  const files = new Set();
  catalog.assets.forEach((a, i) => {
    const where = `assets[${i}]${a && a.id ? `（${a.id}）` : ""}`;
    const bad = (msg) => errors.push(`${where}: ${msg}`);
    if (!a || typeof a !== "object") return bad("中身がありません");
    if (!LIBRARY_ID_RE.test(a.id || ""))
      bad("id は「ジャンル-英小文字」の形にしてください（例 se-coin）");
    else if (/^[a-z]+-mine-/.test(a.id))
      bad("「〇〇-mine-」で始まる id はオリジナル素材の ID なので使えません");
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
    if (a.group !== undefined) {
      const list = Array.isArray(groups[a.genre]) ? groups[a.genre] : null;
      if (typeof a.group !== "string" || !a.group.trim())
        bad("group は小ジャンルの名前にしてください");
      else if (list && !list.includes(a.group))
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

/** コードの中の文字列（"…" '…' `…`）に出てくるライブラリの素材IDを、catalog にあるものだけ返す */
export function libraryIdsIn(code, catalog) {
  const known = new Map(catalog.assets.map((a) => [a.id, a]));
  const used = new Set();
  for (const m of code.matchAll(/["'`]((?:se|bgm|icon|bg)-[a-z0-9-]+)["'`]/g)) {
    if (known.has(m[1])) used.add(m[1]);
  }
  return [...used].sort();
}

/** エンジンに内蔵の効果音（ファイルがなくても鳴る） */
export const BUILTIN_SE = {
  jump: "ジャンプ",
  coin: "コイン",
  shoot: "発射",
  hit: "当たる",
  explosion: "爆発",
  powerup: "パワーアップ",
  click: "クリック",
};

/** コードの中の g.sound.play("…") に直接書いてある、内蔵の効果音 */
export function builtinSeIn(code) {
  const used = new Set();
  for (const m of code.matchAll(/\bsound\s*\.\s*play\s*\(\s*["'`]([a-z]+)["'`]/g)) {
    if (Object.hasOwn(BUILTIN_SE, m[1])) used.add(m[1]);
  }
  return [...used].sort();
}

/**
 * オリジナル素材の ID（se-mine-k7q2xm など）。登録したときに決まり、どの作品でも同じ。
 * 提出した作品ではファイルがないので、standIns の代わりの素材になる。決めていなければ、音は鳴らず、背景は白、アイコンは黒い四角（エンジンがそう扱う）
 */
export const OWN_ID_RE = /^(se|bgm|icon|bg)-mine-([a-z0-9][a-z0-9-]{0,29})$/;

/** 代わりを決めていないオリジナル素材の色（エンジンの scene.ts と同じ） */
export const DEFAULT_COLOR = { icon: "#000000", bg: "#ffffff" };

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const EMOJI_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;

/** 素材ID のジャンル（se-coin → se） */
export function genreOfId(id) {
  return Object.hasOwn(BUILTIN_SE, id) ? "se" : id.slice(0, id.indexOf("-"));
}

/**
 * オリジナル素材の代わりに書いた値の種類。使えない値なら ""
 * @param {string} genre オリジナル素材のジャンル
 * @param {string | null} value
 * @param {(id: string) => { genre: string } | undefined} find ライブラリの素材をさがす関数
 * @returns {"library" | "builtin" | "color" | "emoji" | ""}
 */
export function standInKind(genre, value, find) {
  if (!value) return "";
  if (genre === "se" && Object.hasOwn(BUILTIN_SE, value)) return "builtin";
  if (find(value)?.genre === genre) return "library";
  if (GENRES[genre].kind !== "image") return "";
  if (COLOR_RE.test(value)) return "color";
  // 長い文章は絵文字として扱わない（1文字でも、組み合わせの絵文字は長くなる）
  return genre === "icon" && value.length <= 16 && EMOJI_RE.test(value) ? "emoji" : "";
}

/** コードの中の文字列に出てくるオリジナル素材の ID */
export function ownIdsIn(code) {
  const used = new Set();
  for (const m of code.matchAll(/["'`]((?:se|bgm|icon|bg)-mine-[a-z0-9-]+)["'`]/g)) {
    if (OWN_ID_RE.test(m[1])) used.add(m[1]);
  }
  return [...used].sort();
}

/**
 * コードに書かれているのに、ライブラリにない素材ID（AI が作ってしまった ID など）。
 * 「se-」などで始まる文字列だけを見る
 */
export function unknownLibraryIdsIn(code, catalog) {
  const known = new Set(catalog.assets.map((a) => a.id));
  const unknown = new Set();
  for (const m of code.matchAll(/["'`]((?:se|bgm|icon|bg)-[a-z0-9-]+)["'`]/g)) {
    if (!known.has(m[1]) && !OWN_ID_RE.test(m[1])) unknown.add(m[1]);
  }
  return [...unknown].sort();
}

/**
 * AI に送る素材一覧の行。番号だけ違う素材（se-ui-switch-1 〜 38 など）は1行にまとめる。
 * 例: 「- se-impact-glass-heavy-0〜4: 衝撃（ガラス・強） 0〜4」
 * @param {{ id: string, name: string }[]} assets 並べたい順
 * @returns {string[]}
 */
export function compactAssetLines(assets) {
  const runs = [];
  for (const a of assets) {
    const idm = /^(.*-)(\d+)$/.exec(a.id);
    const nm = / (\d+)$/.exec(a.name);
    const last = runs.at(-1);
    if (idm && nm && Number(idm[2]) === Number(nm[1])) {
      const n = Number(idm[2]);
      const base = a.name.slice(0, -nm[0].length);
      if (last && last.prefix === idm[1] && last.base === base && n === last.to + 1) {
        last.to = n;
        continue;
      }
      runs.push({ prefix: idm[1], base, from: n, to: n, a });
      continue;
    }
    runs.push({ a });
  }
  return runs.map((r) =>
    r.prefix === undefined || r.from === r.to
      ? `- ${r.a.id}: ${r.a.name}`
      : `- ${r.prefix}${r.from}〜${r.to}: ${r.base} ${r.from}〜${r.to}`,
  );
}

/** ライブラリの素材を、ジャンルの順・名前の順に並べる */
export function sortLibrary(assets) {
  const order = Object.keys(GENRES);
  return [...assets].sort(
    (a, b) => order.indexOf(a.genre) - order.indexOf(b.genre) || a.name.localeCompare(b.name, "ja"),
  );
}

/** スプライトシートの分け方から、コマの数を出す */
export function gridSize(width, height, { w, h, margin = 0, spacing = 0 }) {
  if (!(w > 0 && h > 0)) return { cols: 0, rows: 0 };
  const cols = Math.max(0, Math.floor((width - 2 * margin + spacing) / (w + spacing)));
  const rows = Math.max(0, Math.floor((height - 2 * margin + spacing) / (h + spacing)));
  return { cols, rows };
}

/** index 番目（左上から右へ数える）のコマの位置 */
export function cellRect(index, cols, { w, h, margin = 0, spacing = 0 }) {
  const col = index % cols;
  const row = Math.floor(index / cols);
  return { x: margin + col * (w + spacing), y: margin + row * (h + spacing), w, h };
}

/** 1方向（横か縦）について、コマの大きさ・余白・すき間の見当を付ける */
function guessAxis(empty, size) {
  // 中身がある列（行）のかたまりの始まり
  const starts = [];
  for (let i = 0; i < size; i++) if (!empty[i] && (i === 0 || empty[i - 1])) starts.push(i);
  if (starts.length < 2) return { w: size, margin: 0, spacing: 0 };
  const diffs = starts
    .slice(1)
    .map((s, i) => s - starts[i])
    .sort((a, b) => a - b);
  const pitch = diffs[Math.floor(diffs.length / 2)]; // 真ん中の値（ずれに強い）
  if (size % pitch === 0) return { w: pitch, margin: 0, spacing: 0 };
  for (let spacing = 0; spacing <= 4; spacing++) {
    for (let margin = 0; margin <= 4; margin++) {
      const w = pitch - spacing;
      const n = Math.round((size - 2 * margin + spacing) / pitch);
      if (w > 0 && 2 * margin + n * w + (n - 1) * spacing === size) return { w, margin, spacing };
    }
  }
  return { w: pitch, margin: 0, spacing: 0 };
}

/**
 * 透明なすき間から、スプライトシートの分け方の見当を付ける。
 * alphaAt(x, y) は 0〜255 の不透明さを返す関数。見当が付かなければ全体を1コマにする
 */
export function detectGrid(alphaAt, width, height) {
  const colEmpty = [];
  for (let x = 0; x < width; x++) {
    let empty = true;
    for (let y = 0; y < height && empty; y++) if (alphaAt(x, y) > 0) empty = false;
    colEmpty.push(empty);
  }
  const rowEmpty = [];
  for (let y = 0; y < height; y++) {
    let empty = true;
    for (let x = 0; x < width && empty; x++) if (alphaAt(x, y) > 0) empty = false;
    rowEmpty.push(empty);
  }
  const x = guessAxis(colEmpty, width);
  const y = guessAxis(rowEmpty, height);
  // 余白とすき間は縦横で同じことが多いので、小さいほうにそろえない（それぞれの見当を使う）
  return {
    w: x.w,
    h: y.w,
    margin: Math.min(x.margin, y.margin),
    spacing: Math.max(x.spacing, y.spacing),
  };
}
