// チェックに通った提出を、人を待たずにマージしてよいかを決める（scripts/submission.mjs の launch-report で使う）。
// 自分の作品のフォルダだけを変える提出に限る。文化祭のセットに入っている作品は、本番の直前に中身が変わらないよう人が確かめる
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { FAVORITE_FILE } from "../packages/shared/src/index.ts";
import { readFestival } from "./festival-config.mjs";

/** 今の文化祭のセット（festival/ のいちばん新しい年度。ビルドと同じ選び方）に入っている作品の場所 */
export function festivalRefs(root) {
  const dir = join(root, "festival");
  if (!existsSync(dir)) return [];
  const latest = readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .sort()
    .at(-1);
  if (!latest) return [];
  return (readFestival(join(dir, latest))?.sets ?? []).flatMap((s) => s.games ?? []);
}

/**
 * 自動でマージしない理由。してよければ空の文字
 * @param {{ files: { filename: string, previous_filename?: string }[], memberId: string, gameId: string, refs: string[] }} o
 *   files は PR で変わったファイル（GitHub の API の形）、refs は文化祭のセットの作品
 */
export function manualReason({ files, memberId, gameId, refs }) {
  const own = new RegExp(
    `^games/\\d{4}/${memberId}/${gameId}-[a-z-]+/(game\\.js|cover\\.jpg|${FAVORITE_FILE})$`,
  );
  const paths = files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
  if (!paths.length) return "変わったファイルが分からないので、先輩が確かめてから載ります。";
  const inFestival = refs.some((ref) => {
    const [, member, name = ""] = ref.split("/");
    return member === memberId && name.startsWith(`${gameId}-`);
  });
  if (inFestival) return "文化祭のセットに入っている作品なので、先輩が確かめてから載ります。";
  if (!paths.every((p) => own.test(p)))
    return "この作品のフォルダ以外も変わるので、先輩が確かめてから載ります。";
  return "";
}
