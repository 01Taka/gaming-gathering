// 文化祭のセット（festival/<年度>.js）を読み、書き間違いがないかを確かめる（ビルドと npm test で使う）
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

/** games/ の下の、game.js がある作品の場所を全部集める（例 "samples/apple-catch"。festival/ に書く形） */
export function listGameRefs(gamesDir, prefix = "") {
  const found = [];
  // 大文字・小文字の違いにも気づけるように、フォルダの一覧にある名前そのもので比べる
  for (const name of readdirSync(join(gamesDir, prefix)).sort()) {
    const ref = prefix ? `${prefix}/${name}` : name;
    if (!statSync(join(gamesDir, ref)).isDirectory()) continue;
    if (readdirSync(join(gamesDir, ref)).includes("game.js")) found.push(ref);
    found.push(...listGameRefs(gamesDir, ref));
  }
  return found;
}

/** festival/<年度>.js が GG_FESTIVAL(...) に渡す設定を取り出す */
export function readFestival(file) {
  let config = null;
  runInNewContext(
    readFileSync(file, "utf8"),
    { GG_FESTIVAL: (c) => (config = c) },
    { filename: file, timeout: 1000 },
  );
  return config;
}

/**
 * 設定の間違いを、直す場所が分かる文章で返す（なければ空の配列）
 * @param {unknown} config
 * @param {string[]} refs 作品の場所の一覧（listGameRefs）
 */
export function festivalProblems(config, refs) {
  const known = new Set(refs);
  if (!config || !Array.isArray(config.sets)) {
    return ["GG_FESTIVAL({ title, sets: [ … ] }) の形になっていません"];
  }
  if (!config.sets.length) return ["sets にセットが1つもありません"];
  const problems = [];
  config.sets.forEach((set, i) => {
    const label = set?.name ? `セット「${set.name}」` : `${i + 1} 番目のセット`;
    if (!set?.name) problems.push(`${label}に name（セットの名前）がありません`);
    if (!Array.isArray(set?.games) || !set.games.length) {
      problems.push(`${label}に games（作品）がありません`);
      return;
    }
    set.games.forEach((ref, n) => {
      if (known.has(ref)) return;
      problems.push(`${label}の ${n + 1} 本目「${ref}」が games/ に見つかりません`);
    });
  });
  return problems;
}
