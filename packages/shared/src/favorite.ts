// 自信作（作者が選んだ、おすすめの作品）の決まり

/** 自信作の印。作品のフォルダに、この名前のファイルがあれば自信作（中身は読まない） */
export const FAVORITE_FILE = "favorite";
const MAX_FAVORITES = 5;

/** 自信作にできる数: 投稿した作品の3分の1（切り上げ。1本目から付けられる）、最大5本 */
export const favoriteLimit = (works: number) => Math.min(MAX_FAVORITES, Math.ceil(works / 3));
