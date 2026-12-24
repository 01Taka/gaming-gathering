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
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { build } from "vite";

import {
  COVER_FILE,
  coverProblem,
  FAVORITE_FILE,
  hideMeta,
  controlItems,
  readMeta,
  validateCatalog,
  workKeyOf,
} from "../packages/shared/src/index.ts";
import { festivalProblems, listGameRefs, readFestival } from "./festival-config.mjs";
import { dataUrl, libraryAssets } from "./library-assets.mjs";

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
// 遊ばれた統計の受け口（tools/play-stats。これも別の Apps Script）。リポジトリの変数 GG_STATS_URL で設定する
const statsUrl = (process.env.GG_STATS_URL || "").trim();
for (const [name, url] of [
  ["GG_FEEDBACK_URL", feedbackUrl],
  ["GG_SUBMIT_URL", submitUrl],
  ["GG_STATS_URL", statsUrl],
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

// 素材ライブラリ（library/）。決まりに合わなければビルドを止める
const libDir = join(root, "library");
const catalog = JSON.parse(readFileSync(join(libDir, "catalog.json"), "utf8"));
const catalogErrors = validateCatalog(catalog, (file) => existsSync(join(libDir, file)));
if (catalogErrors.length) {
  console.error(`library/catalog.json に問題があります:\n  ${catalogErrors.join("\n  ")}`);
  process.exit(1);
}

/** 使えるサムネイルがあるか。決まりに合わないファイルは、ないのと同じにする */
function hasCover(file) {
  if (!existsSync(file)) return false;
  const problem = coverProblem(readFileSync(file));
  if (problem) console.warn(`サムネイルを使いません: ${file}: ${problem}`);
  return !problem;
}

const games = listGameRefs(gamesDir).map((ref) => {
  const meta = readMeta(readFileSync(join(gamesDir, ref, "game.js"), "utf8"));
  const path = `games/${ref}`;
  return {
    ref,
    path,
    key: workKeyOf(path),
    ver: meta.ver,
    group: ref.split("/")[0],
    title: meta.title || path,
    author: meta.author,
    description: meta.description,
    controls: meta.controls,
    timeLimit: meta.timeLimit,
    cover: hasCover(join(gamesDir, ref, COVER_FILE)),
    favorite: existsSync(join(gamesDir, ref, FAVORITE_FILE)),
  };
});

/** 作品ごとに枠の中へ渡すもの: 使っている素材と、サムネイル（タイトル画面の背景。枠の中からファイルは読めないので data URL） */
function extrasOf(game) {
  const dir = join(gamesDir, game.ref);
  return {
    assets: libraryAssets(readFileSync(join(dir, "game.js"), "utf8")),
    ...(game.cover ? { cover: dataUrl(join(dir, COVER_FILE)) } : {}),
  };
}

/** games/ をコピーし、作品ごとに、使っている素材とサムネイルをまとめた assets.js を作る（ギャラリー用） */
function copyGames(dest) {
  cpSync(gamesDir, dest, { recursive: true });
  for (const game of games) {
    const { assets, cover } = extrasOf(game);
    if (!Object.keys(assets).length && !cover) continue;
    writeFileSync(
      join(dest, game.ref, "assets.js"),
      "// ビルド時に、使っているライブラリの素材とサムネイルから自動で作られるファイルです\n" +
        `GG.addAssets(${JSON.stringify(assets)});\n` +
        (cover ? `GG.config(${JSON.stringify({ cover })});\n` : ""),
    );
  }
}

/**
 * 文化祭プレイヤー用: 作品ごとに、コードと素材を文字のまま入れた games/<場所>.js を作る。
 * プレイヤーが読み込んで sandbox の中へ渡す（file:// では、sandbox の中から作品のファイルを読めないため）
 */
function bundleGames(dest) {
  for (const game of games) {
    const { ref } = game;
    const code = readFileSync(join(gamesDir, ref, "game.js"), "utf8");
    const bundle = { assets: extrasOf(game).assets, code };
    const file = join(dest, `${ref}.js`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `GG_GAME(${JSON.stringify(ref)}, ${JSON.stringify(bundle)});\n`);
  }
}

function fresh(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

// ---------- 文化祭プレイヤー ----------
const festival = join(dist, "festival");
fresh(festival);
cpSync(join(root, "apps", "festival"), festival, {
  recursive: true,
  filter: (src) => !src.endsWith(".ts"),
});
// ES Modules は file:// で読めないので、エンジンと同じく、ふつうのスクリプト1つにまとめる
await build({
  configFile: false,
  publicDir: false,
  logLevel: "warn",
  build: {
    outDir: festival,
    emptyOutDir: false,
    lib: {
      entry: join(root, "apps", "festival", "festival.ts"),
      name: "GGFestival",
      formats: ["iife"],
      fileName: () => "festival.js",
    },
  },
});
writeFileSync(
  join(festival, "engine.js"),
  `window.__ggEngine = ${JSON.stringify(readFileSync(engine, "utf8"))};\n`,
);
bundleGames(join(festival, "games"));
// 待機画面と準備画面に出す、作品の情報とサムネイル
const festivalWorks = {};
for (const { ref, controls, title, author, description, timeLimit, cover } of games) {
  const items = controlItems(controls);
  festivalWorks[ref] = { title, author, description, controls: items, timeLimit, cover };
  if (cover) cpSync(join(gamesDir, ref, COVER_FILE), join(festival, "games", `${ref}.jpg`));
}
writeFileSync(
  join(festival, "works.js"),
  `window.__ggWorks = ${JSON.stringify(festivalWorks, null, 2)};\n`,
);
// 見出しの書体。作品は sandbox の中で動き、書体のファイルを読めないことがあるので、文字にして渡す
const fontFile = join(root, "apps", "festival", "fonts", "dela-gothic-one.woff2");
const fontScript = `window.__ggFont = "data:font/woff2;base64,${readFileSync(fontFile).toString("base64")}";\n`;
writeFileSync(join(festival, "font.js"), fontScript);
const year = process.argv[2];
const playlists = readdirSync(join(root, "festival"))
  .filter((f) => f.endsWith(".js"))
  .sort();
const playlist = year ? `${year}.js` : playlists.at(-1);
if (!playlist || !playlists.includes(playlist)) {
  console.error(`festival/${playlist ?? "<年度>.js"} が見つかりません。`);
  process.exit(1);
}
const playlistProblems = festivalProblems(
  readFestival(join(root, "festival", playlist)),
  games.map((g) => g.ref),
);
if (playlistProblems.length) {
  console.error(`festival/${playlist} に間違いがあります:\n  ${playlistProblems.join("\n  ")}`);
  process.exit(1);
}
cpSync(join(root, "festival", playlist), join(festival, "playlist.js"));

// ---------- 公開サイト ----------
const site = join(dist, "site");
fresh(site);
cpSync(engine, join(site, "gg-engine.js"));
writeFileSync(join(site, "gg-font.js"), fontScript);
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
// 読み込むファイルの名前の後ろにビルドごとの番号（?v=...）を付ける。
// Vite の標準（毎回変わるファイル名）にしないのは、覚えられた古い HTML が、もうないファイルを探して真っ白になるため
const buildId = (process.env.GITHUB_SHA || Date.now().toString(36)).slice(0, 10);
const bust = (html) =>
  html.replace(/((?:src|href)=")([^":?]+\.(?:js|css))"/g, `$1$2?v=${buildId}"`);

/** ページ1つ分の HTML・JavaScript・CSS を、<名前>.js と <名前>.css にまとめる */
async function bundlePage(dir, html, name, outDir, plugins = []) {
  await build({
    root: join(root, "apps", dir),
    base: "./",
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    plugins,
    build: {
      outDir,
      emptyOutDir: false,
      license: { fileName: `${name}.licenses.md` },
      rolldownOptions: {
        input: { [name]: join(root, "apps", dir, html) },
        output: { entryFileNames: "[name].js", assetFileNames: "[name][extname]" },
      },
    },
  });
  const file = join(outDir, html);
  writeFileSync(file, bust(readFileSync(file, "utf8")));
}
// 新しい画面と、ブラウザが覚えている古いエンジンが混ざらないように
const player = join(site, "festival", "index.html");
writeFileSync(player, bust(readFileSync(player, "utf8")));
await bundlePage("site", "index.html", "top", site);
await bundlePage("site", "gallery.html", "gallery", site);
await bundlePage("site", "playtest.html", "playtest", site);
await bundlePage("site", "share.html", "share", site);
// ホーム画面に追加したときの名前とアイコン
for (const name of ["gallery.webmanifest", "home-icon-180.png", "home-icon-512.png"])
  cpSync(join(root, "apps", "site", name), join(site, name));
await bundlePage("studio", "index.html", "studio", studio, [tailwindcss()]);
// 作品を動かす枠は、部員のコードを閉じ込める場所なので、まとめずにそのまま置く
writeFileSync(
  join(studio, "play.html"),
  bust(readFileSync(join(root, "apps", "studio", "play.html"), "utf8")),
);

// AIへの説明書: 目印のところにお手本の game.js を入れる（名前など、AI に書かせない項目は外す）
const sampleCode = hideMeta(readFileSync(join(root, guideSample, "game.js"), "utf8"));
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

const listed = games.map(({ path, key, ver, group, title, author, controls, cover, favorite }) => ({
  path,
  key,
  ver,
  group,
  title,
  author,
  controls,
  cover,
  favorite,
}));
const config = {
  repo,
  feedbackUrl,
  submitUrl,
  statsUrl,
  engineVersion,
  builtAt: Date.now(),
  samples: listed.filter((g) => g.group === "samples"),
  games: listed.filter((g) => g.group !== "samples"),
};
writeFileSync(
  join(site, "config.js"),
  "// ビルド時に自動で作られるファイルです\n" +
    `window.GG_SITE = ${JSON.stringify(config, null, 2)};\n`,
);
// 遊ばれた統計の Apps Script が、作品の名前・作者・今の ver を知るために読む
writeFileSync(
  join(site, "works.json"),
  JSON.stringify({
    works: games.map(({ key, title, author, ver }) => ({ key, title, author, ver })),
  }),
);

console.log("組み立て完了:");
console.log(
  `  dist/site/      … 公開サイト（作品 ${config.games.length} 本、サンプル ${config.samples.length} 本）`,
);
console.log(`  dist/festival/  … 文化祭プレイヤー（festival/${playlist}）`);
