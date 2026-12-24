// 作品のカード。トップページとギャラリー、制作ページの「公開されたときの見え方」で使う。見た目は card.css
import { CONTROL_KINDS, controlKinds } from "../../packages/shared/src/index.ts";

/** カードに出す作品の情報 */
export type CardWork = {
  title: string;
  author?: string;
  controls: unknown;
  /** サムネイルの画像の場所。なければ空 */
  image?: string;
  /** 自信作（作者が選んだおすすめ） */
  favorite?: boolean;
};
/** 公開されている作品（ビルドが作る config.js の games・samples） */
export type SiteWork = Omit<CardWork, "image"> & { path: string; cover?: boolean };

/** 公開されている作品を、カードに出す形にする */
const toCard = (work: SiteWork): CardWork => ({
  ...work,
  image: work.cover ? `${work.path}/cover.jpg` : "",
});

/** 今日の番号（日本時間の日付が変わると1つ進む） */
const dayNumber = (now: number) => Math.floor((now + 9 * 3600 * 1000) / (24 * 3600 * 1000));

/** 今日の作品が先頭に来るように並べ直す。毎日1つずつ進み、全部の作品に順番が回る */
export function fromToday<T>(works: T[], now = Date.now()): T[] {
  const i = works.length ? dayNumber(now) % works.length : 0;
  return [...works.slice(i), ...works.slice(0, i)];
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** サムネイル。なければタイトル画面と同じ紺色 */
export const coverOf = (work: SiteWork) => cover(toCard(work));

function cover({ image }: CardWork) {
  const box = el("span", "cover");
  if (image) {
    const img = el("img");
    img.src = image;
    img.alt = "";
    img.width = 640;
    img.height = 360;
    img.loading = "lazy";
    box.append(img);
  }
  return box;
}

/** 使う操作。カードに収まるよう、大まかな種類だけにして、かっこの中は省く（例「移動・スペース」） */
export const keysOf = (work: Pick<CardWork, "controls">) =>
  `操作: ${controlKinds(work.controls)
    .map((kind) => CONTROL_KINDS[kind].replace(/（.*/, ""))
    .join("・")}`;

export const workCard = <K extends "a" | "button">(work: SiteWork, tag: K) =>
  card(toCard(work), tag);

/** 自信作の印 */
export const FAVORITE = "★ 自信作";

/** カードそのもの。押せない見本は div にする */
export function card<K extends "a" | "button" | "div">(work: CardWork, tag: K) {
  const box = el(tag, "card");
  const text = el("span", "card-text");
  text.append(
    el("strong", "", work.title),
    el("span", "", work.author ? `作: ${work.author}` : ""),
    el("span", "", keysOf(work)),
  );
  box.append(cover(work), text);
  if (work.favorite) box.append(el("span", "favorite", FAVORITE));
  return box;
}
