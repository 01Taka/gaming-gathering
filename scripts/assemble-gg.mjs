// dist/engine/gg-engine.js をもとに、公開用・配布用のフォルダを組み立てる
//   dist/site      … GitHub Pages で公開するサイト（制作ページ・ギャラリー・文化祭プレイヤー）
//   dist/festival  … 文化祭プレイヤーだけ（全作品入り。文化祭PCにコピーすればネットなしで動く）
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { libraryIdsIn, validateCatalog } from "../apps/studio/library.js";
import { ASSET_NAME_RE, ASSET_TYPES, extOf, readMeta } from "../apps/studio/rules.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const engine = join(dist, "engine", "gg-engine.js");
const gamesDir = join(root, "games");
const guideSample = "games/samples/apple-catch";
const repo = process.env.GITHUB_REPOSITORY || "01Taka/gaming-gathering";
// 改善案を送るスプレッドシート（Apps Script のウェブアプリの URL）。リポジトリの変数 GG_FEEDBACK_URL で設定する
const feedbackUrl = (process.env.GG_FEEDBACK_URL || "").trim();
// ワンクリック提出の中継（tools/submit-relay。改善案とは別の Apps Script）。リポジトリの変数 GG_SUBMIT_URL で設定する
const submitUrl = (process.env.GG_SUBMIT_URL || "").trim();
for (const [name, url] of [
  ["GG_FEEDBACK_URL", feedbackUrl],
  ["GG_SUBMIT_URL", submitUrl],
]) {
  if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    console.error(
      `${name} が Apps Script のウェブアプリの URL ではありません: ${url}\n` +
        "https://script.google.com/macros/s/〜/exec の形にしてください。",
    );
    process.exit(1);
  }
}

if (!existsSync(engine)) {
  console.error(
    "dist/engine/gg-engine.js がありません。先に npm run gg:engine を実行してください。",
  );
  process.exit(1);
}

/** games/ の下の、game.js がある作品フォルダを全部探す */
function findGames(dir = gamesDir) {
  const found = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (!statSync(full).isDirectory() || name === "assets") continue;
    if (existsSync(join(full, "game.js"))) found.push(full);
    found.push(...findGames(full));
  }
  return found;
}

// 素材ライブラリ（library/）。決まりに合わなければビルドを止める
const libDir = join(root, "library");
const catalog = JSON.parse(readFileSync(join(libDir, "catalog.json"), "utf8"));
const catalogErrors = validateCatalog(catalog, (file) => existsSync(join(libDir, file)));
if (catalogErrors.length) {
  console.error(`library/catalog.json に問題があります:\n  ${catalogErrors.join("\n  ")}`);
  process.exit(1);
}
const libraryById = new Map(catalog.assets.map((a) => [a.id, a]));

const games = findGames().map((full) => {
  const path = relative(root, full).split("\\").join("/");
  const meta = readMeta(readFileSync(join(full, "game.js"), "utf8"));
  return { path, group: path.split("/")[1], title: meta.title || path, author: meta.author };
});

/** ファイルを data URL にする */
function dataUrl(file) {
  return `data:${ASSET_TYPES[extOf(file)].mime};base64,${readFileSync(file).toString("base64")}`;
}

/**
 * 作品の素材を1つの assets.js（data URL）にまとめる。
 * game.js が使っているライブラリの素材と、作品の assets/ にある画像・音（前からの作品向け）を入れる
 */
function assetsScript(gameFull) {
  const entries = {};
  const code = readFileSync(join(gameFull, "game.js"), "utf8");
  for (const id of libraryIdsIn(code, catalog)) {
    entries[id] = dataUrl(join(libDir, libraryById.get(id).file));
  }
  const dir = join(gameFull, "assets");
  if (existsSync(dir)) {
    for (const file of readdirSync(dir).sort()) {
      const ext = extOf(file);
      const type = ASSET_TYPES[ext];
      const name = file.slice(0, file.length - ext.length - 1);
      if (!type || !ASSET_NAME_RE.test(name)) {
        console.warn(`  素材をとばしました: ${relative(root, join(dir, file))}`);
        continue;
      }
      if (libraryById.has(name)) {
        console.warn(
          `  ライブラリと同じ名前なので作品の素材を使います: ${relative(root, join(dir, file))}`,
        );
      }
      entries[name] = dataUrl(join(dir, file));
    }
  }
  if (!Object.keys(entries).length) return null;
  return (
    "// ビルド時に、使っているライブラリの素材と assets/ から自動で作られるファイルです\n" +
    `GG.addAssets(${JSON.stringify(entries)});\n`
  );
}

/** games/ をコピーし、作品ごとに assets.js を作る */
function copyGames(dest) {
  cpSync(gamesDir, dest, { recursive: true });
  for (const game of games) {
    const script = assetsScript(join(root, game.path));
    if (script)
      writeFileSync(join(dest, relative(gamesDir, join(root, game.path)), "assets.js"), script);
  }
}

function fresh(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

// ---------- 文化祭プレイヤー ----------
const festival = join(dist, "festival");
fresh(festival);
for (const name of ["index.html", "festival.js", "runner.html"]) {
  cpSync(join(root, "apps", "festival", name), join(festival, name));
}
cpSync(engine, join(festival, "gg-engine.js"));
copyGames(join(festival, "games"));

const year = process.argv[2];
const playlists = readdirSync(join(root, "festival"))
  .filter((f) => f.endsWith(".js"))
  .sort();
const playlist = year ? `${year}.js` : playlists.at(-1);
if (!playlist || !playlists.includes(playlist)) {
  console.error(`festival/${playlist ?? "<年度>.js"} が見つかりません。`);
  process.exit(1);
}
cpSync(join(root, "festival", playlist), join(festival, "playlist.js"));

// ---------- 公開サイト ----------
const site = join(dist, "site");
fresh(site);
for (const name of readdirSync(join(root, "apps", "site"))) {
  cpSync(join(root, "apps", "site", name), join(site, name));
}
cpSync(engine, join(site, "gg-engine.js"));
copyGames(join(site, "games"));
cpSync(festival, join(site, "festival"), { recursive: true });
// 制作ページの素材エディタが読む（一覧・試聴・取り込み）
cpSync(libDir, join(site, "library"), {
  recursive: true,
  filter: (src) => !src.endsWith(".gitkeep") && !src.endsWith("README.md"),
});

const studio = join(site, "studio");
mkdirSync(studio);
// GitHub Pages はファイルを約10分ブラウザに覚えさせるので、更新がすぐ届くよう
// 読み込むファイルの名前の後ろにビルドごとの番号（?v=...）を付ける
const buildId = (process.env.GITHUB_SHA || Date.now().toString(36)).slice(0, 10);
const bust = (text) =>
  text.replace(
    /((?:src|href)="|from "|fetch\(")(\.{1,2}\/[^"?]+|[a-z-]+\.(?:js|css|md))"/g,
    (_, head, path) => `${head}${path}?v=${buildId}"`,
  );
for (const name of readdirSync(join(root, "apps", "studio"))) {
  if (name === "guide.md") continue;
  const from = join(root, "apps", "studio", name);
  if (/\.(html|js)$/.test(name))
    writeFileSync(join(studio, name), bust(readFileSync(from, "utf8")));
  else cpSync(from, join(studio, name));
}
for (const name of ["index.html", "gallery.html"]) {
  writeFileSync(join(site, name), bust(readFileSync(join(site, name), "utf8")));
}

// AIへの説明書: 目印のところにお手本の game.js を入れる
const sampleCode = readFileSync(join(root, guideSample, "game.js"), "utf8");
const guide = readFileSync(join(root, "apps", "studio", "guide.md"), "utf8");
// エンジンのバージョン（packages/engine/src/index.ts の ENGINE_VERSION）。
// 説明書と制作ページに入れて、古いエンジンのときの「できない」を見分けられるようにする
const engineSrc = readFileSync(join(root, "packages", "engine", "src", "index.ts"), "utf8");
const engineVersion = /const ENGINE_VERSION = "([^"]+)"/.exec(engineSrc)?.[1];
if (!engineVersion) {
  console.error("packages/engine/src/index.ts に ENGINE_VERSION が見つかりません。");
  process.exit(1);
}
const versionMarker = /<!-- ENGINE_VERSION -->/;
if (!versionMarker.test(guide)) {
  console.error("apps/studio/guide.md に <!-- ENGINE_VERSION --> の目印がありません。");
  process.exit(1);
}
const marker = /<!-- SAMPLE_GAME:.*?-->/;
if (!marker.test(guide)) {
  console.error("apps/studio/guide.md に <!-- SAMPLE_GAME: ... --> の目印がありません。");
  process.exit(1);
}
writeFileSync(
  join(studio, "guide.md"),
  guide
    .replace(marker, () => "```js\n" + sampleCode.trimEnd() + "\n```")
    .replace(versionMarker, engineVersion),
);

const config = {
  repo,
  feedbackUrl,
  submitUrl,
  engineVersion,
  samples: games.filter((g) => g.group === "samples"),
  games: games.filter((g) => g.group !== "samples"),
};
writeFileSync(
  join(site, "config.js"),
  "// ビルド時に自動で作られるファイルです\n" +
    `window.GG_SITE = ${JSON.stringify(config, null, 2)};\n`,
);

console.log("組み立て完了:");
console.log(
  `  dist/site/      … 公開サイト（作品 ${config.games.length} 本、サンプル ${config.samples.length} 本）`,
);
console.log(`  dist/festival/  … 文化祭プレイヤー（festival/${playlist}）`);
