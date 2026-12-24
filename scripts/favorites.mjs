// 自信作の印（作品のフォルダの favorite ファイル）を付け外しする（scripts/submission.mjs の mode: favorite で使う）
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  FAVORITE_FILE,
  favoriteLimit,
  GAME_ID_RE,
  gameIdOf,
  readMeta,
} from "../packages/shared/src/index.ts";
import { listGameRefs } from "./festival-config.mjs";

/** 中継から届く形（例 "k7q2xm4p:on,m3q2xm4p:off"）を読む。形が違えば null */
export function parseMarks(text) {
  const marks = String(text ?? "")
    .split(",")
    .map((part) => part.split(":"));
  const ok = marks.every(
    ([id, mark, ...rest]) =>
      GAME_ID_RE.test(id) && (mark === "on" || mark === "off") && !rest.length,
  );
  return ok ? marks.map(([gameId, mark]) => ({ gameId, on: mark === "on" })) : null;
}

/** メンバーの作品と、自信作の印のファイル。年をまたいで数える */
const worksOf = (root, memberId) =>
  listGameRefs(join(root, "games"))
    .filter((ref) => ref.split("/")[1] === memberId && !ref.startsWith("samples/"))
    .map((ref) => {
      const path = `games/${ref}/${FAVORITE_FILE}`;
      return { ref, path, marked: existsSync(join(root, path)) };
    });

/**
 * 移してきた作品（folder）を入れると自信作が決まりの数を超えるなら、その作品の印を外す。外したら true
 * （別のメンバーIDで付けた自信作を集めて、数を超えられないように）
 */
export function trimFavorite(root, memberId, folder) {
  const path = join(root, folder, FAVORITE_FILE);
  if (!existsSync(path)) return false;
  const works = worksOf(root, memberId);
  if (works.filter((w) => w.marked).length <= favoriteLimit(works.length)) return false;
  rmSync(path);
  return true;
}

/**
 * 印を付け外しする。数が決まりを超えるときや、公開されていない作品に付けるときは、何も変えずに理由を返す
 * @param {string} root リポジトリの場所
 * @param {{ gameId: string, on: boolean }[]} marks
 * @returns {{ errors: string[], paths: string[] }} paths は変わったファイル
 */
export function applyFavorites(root, memberId, marks) {
  const works = worksOf(root, memberId).map(({ ref, path, marked }) => ({
    ref,
    path,
    before: marked,
    after: marked,
  }));
  const errors = [];
  for (const { gameId, on } of marks) {
    const work = works.find((w) => gameIdOf(w.ref.split("/")[2]) === gameId);
    if (work) work.after = on;
    else if (on)
      errors.push(
        `作品「${gameId}」は、まだギャラリーに載っていません。載ってから、もう一度選んでください。`,
      );
  }
  const limit = favoriteLimit(works.length);
  const count = works.filter((w) => w.after).length;
  // 作品が減って数を超えたときも、外すことはできるように、増やすときだけ止める
  if (count > limit && works.some((w) => w.after && !w.before)) {
    const names = works.filter((w) => w.before).map((w) => `「${titleOf(root, w.ref)}」`);
    errors.push(
      `自信作にできるのは、投稿した作品 ${works.length} 本のうち ${limit} 本までです（今の自信作: ${names.join("、") || "なし"}）。`,
    );
  }
  if (errors.length) return { errors, paths: [] };
  const changed = works.filter((w) => w.after !== w.before);
  for (const { path, after } of changed) {
    if (after) writeFileSync(join(root, path), "");
    else rmSync(join(root, path));
  }
  return { errors, paths: changed.map((w) => w.path) };
}

const titleOf = (root, ref) =>
  readMeta(readFileSync(join(root, "games", ref, "game.js"), "utf8")).title || ref;
