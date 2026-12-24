// スマホ・タブレットで遊ぶときの決まり。ギャラリーとテストプレイで使う

/** 指でさわるのが主な端末か。タッチもできるパソコンは入らない */
export const isTouch = matchMedia("(pointer: coarse)").matches;

/** 作品を動かすページの場所。スマホでは、画面にスティックとボタンを出す */
export function playUrl(params: { game?: string }): string {
  const query = new URLSearchParams(params);
  if (isTouch) query.set("touch", "1");
  return `studio/play.html${query.size ? `?${query}` : ""}`;
}
