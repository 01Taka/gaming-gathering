// 素材ライブラリ（library/catalog.json）が決まりどおりかを確かめる（npm test）
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { GENRES, libraryIdsIn, validateCatalog } from "../apps/studio/library.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const libDir = join(root, "library");

// 本物の catalog.json
const catalog = JSON.parse(readFileSync(join(libDir, "catalog.json"), "utf8"));
const errors = validateCatalog(catalog, (file) => existsSync(join(libDir, file)));
assert.deepEqual(errors, [], `library/catalog.json に問題があります:\n${errors.join("\n")}`);

// おすすめのサイト: ジャンルごとに https の URL
const sites = JSON.parse(readFileSync(join(libDir, "sites.json"), "utf8"));
for (const genre of Object.keys(GENRES)) {
  assert.ok(
    Array.isArray(sites[genre]) && sites[genre].length > 0,
    `sites.json に ${genre} がありません`,
  );
  for (const s of sites[genre]) {
    assert.ok(s.name, "サイトの name がありません");
    assert.match(s.url, /^https:\/\//);
  }
}

// ---- チェックそのものが正しく動くか（作り物の catalog で） ----
const good = {
  id: "se-coin",
  name: "コイン",
  genre: "se",
  kind: "sound",
  file: "se/coin.ogg",
  tags: ["アイテム"],
  source: "https://example.com/coin",
  author: "someone",
  license: "CC0",
  builtin: true,
};
const ok = (assets) => validateCatalog({ assets }, () => true);
assert.deepEqual(ok([good]), []);
assert.deepEqual(
  ok([good, { ...good, id: "icon-heart", genre: "icon", kind: "image", file: "icon/heart.png" }]),
  [],
);

const failsWith = (asset, pattern) => {
  const errs = ok([asset]);
  assert.ok(
    errs.some((e) => pattern.test(e)),
    `${JSON.stringify(asset)} が通ってしまいました: ${errs}`,
  );
};
failsWith({ ...good, id: "coin" }, /id は/);
failsWith({ ...good, id: "bgm-coin" }, /「se-」で始めて/);
failsWith({ ...good, license: "CC-BY" }, /license/);
failsWith({ ...good, kind: "image" }, /kind/);
failsWith({ ...good, file: "bgm/coin.ogg" }, /file は/);
failsWith({ ...good, file: "se/coin.png" }, /拡張子/);
failsWith({ ...good, file: "se/../x.ogg" }, /file は/);
failsWith({ ...good, name: "" }, /name/);
failsWith({ ...good, source: "" }, /source/);
failsWith({ ...good, author: undefined }, /author/);
failsWith({ ...good, genre: "music" }, /genre/);
assert.ok(ok([good, { ...good }]).some((e) => /同じ id/.test(e)));
assert.ok(validateCatalog({ assets: [good] }, () => false).some((e) => /がありません/.test(e)));
assert.deepEqual(validateCatalog({}), ['catalog.json に "assets" の配列がありません']);

// コードの中のライブラリの素材ID
const code = `g.sound.play("se-coin"); g.add.image('icon-heart', {}); const s = "se-unknown"; // se-coin`;
const cat = { assets: [good, { ...good, id: "icon-heart" }] };
assert.deepEqual(libraryIdsIn(code, cat), ["icon-heart", "se-coin"]);

console.log(`library: OK（素材 ${catalog.assets.length} 件）`);
