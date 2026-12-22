// 作品が使っているライブラリの素材を、data URL にして集める（ビルド・起動テスト・サムネイルの撮影で使う）
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { libraryIdsIn } from "../apps/studio/library.js";
import { ASSET_TYPES, extOf, hideImports } from "../apps/studio/rules.js";

const libDir = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "library");
const catalog = JSON.parse(readFileSync(join(libDir, "catalog.json"), "utf8"));
const byId = new Map(catalog.assets.map((a) => [a.id, a]));

/** ファイルを data URL にする */
export function dataUrl(file) {
  return `data:${ASSET_TYPES[extOf(file)].mime};base64,${readFileSync(file).toString("base64")}`;
}

/** game.js のコードが使っているライブラリの素材を { 素材ID: data URL } にする */
export function libraryAssets(code) {
  return Object.fromEntries(
    libraryIdsIn(hideImports(code), catalog).map((id) => [
      id,
      dataUrl(join(libDir, byId.get(id).file)),
    ]),
  );
}
