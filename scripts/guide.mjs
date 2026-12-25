// AIへの説明書（apps/studio/guide.md）を、公開する形に組み立てる
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { hideMeta } from "../packages/shared/src/index.ts";

const SAMPLE = "games/samples/apple-catch/game.js";

/** 目印を中身に替える。目印がなければ、書き忘れなので止める */
function fill(text, marker, content) {
  if (!marker.test(text)) throw new Error(`apps/studio/guide.md に ${marker} の目印がありません。`);
  return text.replace(marker, () => content);
}

/** Prettier が表の列をそろえるために入れた空白を消す（見た目だけのもので、AI に送る文章が長くなる） */
function squeezeTables(text) {
  return text
    .split("\n")
    .map((line) => {
      if (!/^\|.*\|$/.test(line)) return line;
      return /^[|\s:-]+$/.test(line)
        ? line.replace(/\s/g, "").replace(/-+/g, "-")
        : line.replace(/ {2,}/g, " ");
    })
    .join("\n");
}

export function buildGuide(root) {
  const read = (path) => readFileSync(join(root, path), "utf8");
  const engineVersion = /const ENGINE_VERSION = "([^"]+)"/.exec(
    read("packages/engine/src/index.ts"),
  )?.[1];
  if (!engineVersion)
    throw new Error("packages/engine/src/index.ts に ENGINE_VERSION が見つかりません。");
  // 名前など、AI に書かせない項目は外す。作品ID は、制作ページが作品のものに入れ替える（prompt-form.ts の personalGuide）
  const sample = fill(
    hideMeta(read(SAMPLE)).trimEnd(),
    /gameId: "[^"]+",/,
    'gameId: "k7q2xm4p", // 作品ID。渡された値をそのまま写す（自分で考えない）',
  );
  let guide = squeezeTables(read("apps/studio/guide.md"));
  guide = fill(guide, /<!-- SAMPLE_GAME:.*?-->/, "```js\n" + sample + "\n```");
  guide = fill(guide, /<!-- ENGINE_VERSION -->/, engineVersion);
  return { guide, engineVersion };
}
