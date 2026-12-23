// 提出用 ZIP の中身のチェック
import { CONTROLS } from "./controls.ts";
import { COVER_FILE, coverProblem } from "./cover.ts";
import { ASSET_NAME_RE, ASSET_TYPES, type AssetKind, extOf, formatSize, LIMITS } from "./files.ts";
import { readMeta } from "./game-code.ts";
import type { ZipFile } from "./zip.ts";

type PackageAsset = { name: string; ext: string; kind: AssetKind; data: ZipFile["data"] };

/** 提出用ZIPの中身を確かめる */
export function checkPackage(files: ZipFile[]) {
  const errors: string[] = [];
  const warnings: string[] = [];
  let code: string | null = null;
  let cover: ZipFile["data"] | null = null;
  const assets: PackageAsset[] = [];
  let total = 0;
  const seen = new Set<string>();

  // ZIPを作り直したときにできがちな「フォルダ名/」を外す
  const prefix = commonFolder(files.map((f) => f.name));

  for (const file of files) {
    const name = file.name.slice(prefix.length);
    if (name.startsWith("__MACOSX/") || /(^|\/)\.DS_Store$|(^|\/)Thumbs\.db$/.test(name)) {
      continue;
    }
    total += file.data.length;
    if (name === "game.js") {
      code = new TextDecoder().decode(file.data);
      if (file.data.length > LIMITS.code) {
        errors.push(
          `game.js が大きすぎます（${formatSize(file.data.length)}、上限 ${formatSize(LIMITS.code)}）`,
        );
      }
      continue;
    }
    if (name === "gg.json") continue;
    if (name === COVER_FILE) {
      // 使えないサムネイルは、ないのと同じにする
      const problem = coverProblem(file.data);
      if (problem)
        warnings.push(`サムネイル（${COVER_FILE}）は使えないので無視しました: ${problem}`);
      else cover = file.data;
      continue;
    }
    const m = /^assets\/([^/]+)$/.exec(name);
    if (!m) {
      warnings.push(`使わないファイルなので無視しました: ${name}`);
      total -= file.data.length;
      continue;
    }
    const ext = extOf(m[1]);
    const type = ASSET_TYPES[ext];
    const assetName = m[1].slice(0, m[1].length - ext.length - 1);
    if (!type) {
      errors.push(`この種類のファイルは使えません: ${name}`);
      continue;
    }
    if (!ASSET_NAME_RE.test(assetName)) {
      errors.push(`素材の名前は半角の小文字・数字・_ - だけにしてください: ${name}`);
      continue;
    }
    if (seen.has(assetName)) {
      errors.push(`同じ名前の素材が2つあります: ${assetName}`);
      continue;
    }
    seen.add(assetName);
    const limit = type.kind === "image" ? LIMITS.image : LIMITS.sound;
    if (file.data.length > limit) {
      errors.push(
        `${name} が大きすぎます（${formatSize(file.data.length)}、上限 ${formatSize(limit)}）`,
      );
    }
    assets.push({ name: assetName, ext, kind: type.kind, data: file.data });
  }

  if (code === null) errors.push("game.js が入っていません");
  else if (!/GG\s*\.\s*defineGame\s*\(/.test(code)) {
    errors.push("game.js に GG.defineGame( がありません");
  } else {
    const { controls } = readMeta(code);
    if (!controls) {
      warnings.push("controls（使う操作）が書いてないので、全部の操作を使う作品として扱います");
    } else if (!Object.hasOwn(CONTROLS, controls)) {
      errors.push(
        `controls（使う操作）の「${controls}」は使えません。${Object.keys(CONTROLS).join(" / ")} のどれかにしてください`,
      );
    }
  }
  if (assets.length > LIMITS.assetCount) {
    errors.push(`素材が多すぎます（${assets.length}個、上限 ${LIMITS.assetCount}個）`);
  }
  if (total > LIMITS.total) {
    errors.push(`全体が大きすぎます（${formatSize(total)}、上限 ${formatSize(LIMITS.total)}）`);
  }
  return { errors, warnings, code, cover, assets, prefix };
}

function commonFolder(names: string[]): string {
  const real = names.filter((n) => !n.startsWith("__MACOSX/"));
  if (real.length === 0 || real.includes("game.js")) return "";
  const first = real[0].split("/")[0] + "/";
  return real.every((n) => n.startsWith(first)) ? first : "";
}
