// タイトル画面の文字の大きさ。エンジンと制作ページの見本で同じ大きさにする（1280×720 の画面での値）
import { textWidth } from "./control-icons.ts";

/** 名前と説明の、1行の幅 */
export const TITLE_WIDTH = 1140;

/** 名前: 1行に入るように縮める。小さくなりすぎるときは、56 のまま折り返す */
export const titleSize = (title: string) =>
  Math.max(56, Math.min(100, Math.floor(TITLE_WIDTH / textWidth(title || " ", 1.05))));

/** 説明: 下の帯に収まる、いちばん大きな文字と行数 */
export function descriptionLayout(text: string): { size: number; lines: number } {
  const linesAt = (size: number) =>
    text
      .split("\n")
      .reduce((sum, line) => sum + Math.max(1, Math.ceil(textWidth(line, size) / TITLE_WIDTH)), 0);
  const size = [34, 28, 22].find((s) => linesAt(s) * s <= 68) ?? 18;
  return { size, lines: linesAt(size) };
}
