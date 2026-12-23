// 作品のカード。トップページとギャラリーで使う
import { controlsText } from "../../packages/shared/src/index.ts";

/** 今日の番号（日本時間の日付が変わると1つ進む） */
const dayNumber = (now) => Math.floor((now + 9 * 3600 * 1000) / (24 * 3600 * 1000));

/** 「今日の1本」が先頭に来るように並べ直す。毎日1つずつ進み、全部の作品に順番が回る */
export function fromToday(works, now = Date.now()) {
  const i = works.length ? dayNumber(now) % works.length : 0;
  return [...works.slice(i), ...works.slice(0, i)];
}

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** サムネイル。なければタイトル画面と同じ紺色 */
export function coverOf(work) {
  const box = el("span", "cover");
  if (work.cover) {
    const img = el("img");
    img.src = `${work.path}/cover.jpg`;
    img.alt = "";
    img.width = 640;
    img.height = 360;
    img.loading = "lazy";
    box.append(img);
  }
  return box;
}

/** 使う操作。カードに収まるよう、かっこの中は省く（例「移動・スペース」） */
export const keysOf = (work) => `操作: ${controlsText(work.controls).replace(/（.*?）/g, "")}`;

/** @param {"a" | "button"} tag */
export function workCard(work, tag) {
  const card = el(tag, "card");
  const text = el("span", "card-text");
  text.append(
    el("strong", "", work.title),
    el("span", "", work.author ? `作: ${work.author}` : ""),
    el("span", "", keysOf(work)),
  );
  card.append(coverOf(work), text);
  return card;
}
