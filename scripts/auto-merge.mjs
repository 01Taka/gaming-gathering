// チェックに通った提出を、人を待たずにマージしてよいかを決める（scripts/submission.mjs の launch-report で使う）。
// 作品をほかのメンバーIDに移すときに、人が確かめなくてよいかも決める（moveReason）。
// 自分の作品のフォルダだけを変える提出に限る。文化祭のセットに入っている作品は、本番の直前に中身が変わらないよう人が確かめる
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { COVER_FILE, FAVORITE_FILE, gameIdOf } from "../packages/shared/src/index.ts";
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
    `^games/\\d{4}/${memberId}/([a-z0-9-]+)/(?:game\\.js|cover\\.jpg|${FAVORITE_FILE})$`,
  );
  const paths = files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
  if (!paths.length) return "変わったファイルが分からないので、先輩が確かめてから載ります。";
  const inFestival = refs.some((ref) => {
    const [, member, name = ""] = ref.split("/");
    return member === memberId && gameIdOf(name) === gameId;
  });
  if (inFestival) return "文化祭のセットに入っている作品なので、先輩が確かめてから載ります。";
  if (!paths.every((p) => gameIdOf(own.exec(p)?.[1] ?? "") === gameId))
    return "この作品のフォルダ以外も変わるので、先輩が確かめてから載ります。";
  return "";
}

/**
 * 作品の移動を、PR にして人が確かめる理由。確かめなくてよければ空の文字。
 * 本人かどうかは中継が作品の鍵で確かめてあり、中身も作者の名前しか変わらないので、ふつうの移動は確かめることがない
 * @param {string} root リポジトリの場所
 * @param {{ folder: string, pending: boolean, exists: boolean }} o
 *   folder は今の場所、pending はまだマージされていない提出や移動があるか、exists は移動先にもう同じ作品があるか
 */
export function moveReason(root, { folder, pending, exists }) {
  if (pending) return "まだ載っていない提出がある作品なので、先輩が確かめてから変わります。";
  if (exists) return "移動先に同じ作品があるので、先輩が確かめてから変わります。";
  const ref = folder.slice("games/".length);
  // 前の年度のセットも見る（移すと、セットに書いてある場所も書き換わるため）
  const festival = join(root, "festival");
  const inFestival =
    existsSync(festival) &&
    readdirSync(festival)
      .filter((f) => f.endsWith(".js"))
      .some((f) => readFileSync(join(festival, f), "utf8").includes(ref));
  if (inFestival) return "文化祭のセットに入っている作品なので、先輩が確かめてから変わります。";
  const known = ["game.js", COVER_FILE, FAVORITE_FILE];
  if (!readdirSync(join(root, folder)).every((f) => known.includes(f)))
    return "ふつうの作品にはないファイルがあるので、先輩が確かめてから変わります。";
  return "";
}
