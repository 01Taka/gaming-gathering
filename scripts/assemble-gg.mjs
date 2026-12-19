// dist/engine/gg-engine.js をもとに、配布用の2つのフォルダを組み立てる
//   dist/kit       … 生徒に配る制作キット（index.html をダブルクリックで動く）
//   dist/festival  … 文化祭プレイヤー（全作品入り。ネットなしで動く）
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

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const engine = join(dist, "engine", "gg-engine.js");
const sampleDir = join(root, "games", "samples");
const kitStarter = "apple-catch";

if (!existsSync(engine)) {
  console.error(
    "dist/engine/gg-engine.js がありません。先に npm run gg:engine を実行してください。",
  );
  process.exit(1);
}

// ---------- 制作キット ----------
const kit = join(dist, "kit");
rmSync(kit, { recursive: true, force: true });
mkdirSync(kit, { recursive: true });
for (const name of ["index.html", "はじめに.txt", "素材をまとめる.html"]) {
  cpSync(join(root, "apps", "kit", name), join(kit, name));
}
cpSync(engine, join(kit, "gg-engine.js"));

const starter = readFileSync(join(sampleDir, kitStarter, "game.js"), "utf8");
writeFileSync(join(kit, "game.js"), starter);

const guide = readFileSync(join(root, "apps", "kit", "AIへの説明書.md"), "utf8");
const marker = /<!-- SAMPLE_GAME:.*?-->/;
if (!marker.test(guide)) {
  console.error("AIへの説明書.md に <!-- SAMPLE_GAME: ... --> の目印がありません。");
  process.exit(1);
}
writeFileSync(
  join(kit, "AIへの説明書.md"),
  guide.replace(marker, () => "```js\n" + starter.trimEnd() + "\n```"),
);

for (const name of readdirSync(sampleDir)) {
  cpSync(join(sampleDir, name), join(kit, "samples", name), { recursive: true });
}

// ---------- 文化祭プレイヤー ----------
const festival = join(dist, "festival");
rmSync(festival, { recursive: true, force: true });
mkdirSync(festival, { recursive: true });
for (const name of ["index.html", "festival.js", "runner.html"]) {
  cpSync(join(root, "apps", "festival", name), join(festival, name));
}
cpSync(engine, join(festival, "gg-engine.js"));
cpSync(join(root, "games"), join(festival, "games"), { recursive: true });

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

console.log("組み立て完了:");
console.log("  dist/kit/index.html       … 制作キット");
console.log(`  dist/festival/index.html  … 文化祭プレイヤー（festival/${playlist}）`);
