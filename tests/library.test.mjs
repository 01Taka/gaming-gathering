// 素材ライブラリ（library/catalog.json）が決まりどおりかを確かめる（npm test）
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  cellRect,
  compactAssetLines,
  detectGrid,
  GENRES,
  gridSize,
  libraryIdsIn,
  nextOwnSlot,
  OWN_SLOT_RE,
  ownSlotsIn,
  unknownLibraryIdsIn,
  validateCatalog,
} from "../apps/studio/library.js";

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
// 小ジャンル
const grouped = { groups: { se: ["UI"] }, assets: [{ ...good, group: "UI" }] };
assert.deepEqual(
  validateCatalog(grouped, () => true),
  [],
);
assert.ok(
  validateCatalog({ ...grouped, assets: [{ ...good, group: "ないもの" }] }, () => true).some((e) =>
    /groups\.se にありません/.test(e),
  ),
);
assert.ok(
  validateCatalog({ groups: { music: ["x"] }, assets: [] }).some((e) =>
    /ジャンルではありません/.test(e),
  ),
);

// コードの中のライブラリの素材ID
const code = `g.sound.play("se-coin"); g.add.image('icon-heart', {}); const s = "se-unknown"; // se-coin`;
const cat = { assets: [good, { ...good, id: "icon-heart" }] };
assert.deepEqual(libraryIdsIn(code, cat), ["icon-heart", "se-coin"]);
assert.deepEqual(unknownLibraryIdsIn(code, cat), ["se-unknown"]);

// 自分の素材の枠（se-mine-1 など）は、ライブラリになくても警告しない。カタログには使えない
assert.deepEqual(
  unknownLibraryIdsIn(`g.sound.play("se-mine-2"); g.add.image({ name: "icon-mine-1" })`, cat),
  [],
);
assert.ok(ok([{ ...good, id: "se-mine-1" }]).some((e) => /オリジナル素材の ID/.test(e)));
assert.equal(nextOwnSlot("se", []), "se-mine-1");
assert.equal(
  nextOwnSlot("se", ["se-mine-1", "se-mine-3", "icon-mine-7", "se-coin", ""]),
  "se-mine-4",
);
// 自分で付けた ID（se-mine-jump）は番号に数えない
assert.equal(nextOwnSlot("se", ["se-mine-jump", "se-mine-2"]), "se-mine-3");
assert.ok(OWN_SLOT_RE.test("icon-mine-player-2") && !OWN_SLOT_RE.test("icon-mine--x"));
assert.deepEqual(
  ownSlotsIn(`g.sound.play("se-mine-jump"); const a = ["bg-mine-1", "se-coin", 'se-mine-jump'];`),
  ["bg-mine-1", "se-mine-jump"],
);
assert.deepEqual(unknownLibraryIdsIn(`g.sound.play("se-mine-jump")`, cat), []);

// builtin はなくなった
assert.ok(ok([{ ...good, builtin: true }]).some((e) => /builtin/.test(e)));

// AI に送る一覧: 番号だけ違う素材は1行にまとめる（番号が飛んだら分ける）
assert.deepEqual(
  compactAssetLines([
    { id: "se-ui-click-1", name: "クリック 1" },
    { id: "se-ui-click-2", name: "クリック 2" },
    { id: "se-ui-click-3", name: "クリック 3" },
    { id: "se-ui-click-5", name: "クリック 5" },
    { id: "se-ui-bong-1", name: "ボーン" },
    { id: "se-rpg-chop", name: "たたき切る" },
  ]),
  [
    "- se-ui-click-1〜3: クリック 1〜3",
    "- se-ui-click-5: クリック 5",
    "- se-ui-bong-1: ボーン",
    "- se-rpg-chop: たたき切る",
  ],
);

console.log(`library: OK（素材 ${catalog.assets.length} 件）`);

// ---- スプライトシート ----
// 32×32 のコマが 4×2、すき間 2px、余白 1px のシート（中身はコマの真ん中 20×20）
const sheet = { w: 32, h: 32, margin: 1, spacing: 2 };
const W = 1 * 2 + 4 * 32 + 3 * 2;
const H = 1 * 2 + 2 * 32 + 1 * 2;
assert.deepEqual(gridSize(W, H, sheet), { cols: 4, rows: 2 });
const filled = (x, y) => {
  for (let i = 0; i < 8; i++) {
    const r = cellRect(i, 4, sheet);
    if (x >= r.x + 6 && x < r.x + 26 && y >= r.y + 6 && y < r.y + 26) return 255;
  }
  return 0;
};
const guess = detectGrid(filled, W, H);
assert.deepEqual(gridSize(W, H, guess), { cols: 4, rows: 2 }, JSON.stringify(guess));
// すき間なしでぴったり割り切れるシート
const plain = (x, y) => (x % 16 >= 2 && x % 16 < 14 && y % 16 >= 2 && y % 16 < 14 ? 255 : 0);
assert.deepEqual(detectGrid(plain, 64, 32), { w: 16, h: 16, margin: 0, spacing: 0 });
// 1枚絵は全体で1コマ
assert.deepEqual(
  gridSize(
    40,
    30,
    detectGrid(() => 255, 40, 30),
  ),
  { cols: 1, rows: 1 },
);
assert.deepEqual(cellRect(5, 4, sheet), { x: 1 + 1 * 34, y: 1 + 1 * 34, w: 32, h: 32 });

console.log("library: スプライトシート OK");
