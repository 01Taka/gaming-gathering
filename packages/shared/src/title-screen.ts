// タイトル画面の配置。エンジンと制作ページの見本で、同じものを使う（1280×720 の画面での値）
import { controlsImage, textWidth } from "./control-icons.ts";
import type { ControlItem } from "./controls.ts";

/** ゲーム画面（サムネイル）を出す場所。640×360 なので、大きくしすぎると粗さが目立つ */
export const TITLE_SHOT = { x: 56, y: 186, width: 640, height: 360 };
const NAME_WIDTH = 1140;
/** 説明と操作の列。サムネイルがないときは、まん中に出す */
const COLUMN_WIDTH = 490;
const COLUMN_X = 744;
const COLUMN_X_ALONE = (1280 - COLUMN_WIDTH) / 2;
const GAP = 20;
/** 説明の行の高さ（文字の大きさの何倍か） */
export const LINE_HEIGHT = 1.4;

/** 折り返してよいところで分ける。助詞や記号は前の言葉に付けて、行の頭に来ないようにする */
export function phrases(text: string): string[] {
  const words = [...new Intl.Segmenter("ja", { granularity: "word" }).segment(text)];
  const units: string[] = [];
  for (const { segment, isWordLike } of words) {
    const joins = !isWordLike ? !/^[「『（(]/.test(segment) : /^[ぁ-んー]{1,2}$/.test(segment);
    if (units.length && (joins || /[「『（(]$/.test(units[units.length - 1])))
      units[units.length - 1] += segment;
    else units.push(segment);
  }
  return units;
}

/** width に収まるように、言葉の切れ目で行に分ける。1つの言葉が長すぎるときは、途中で切る */
export function wrapText(text: string, size: number, width: number): string[] {
  const fits = (line: string) => textWidth(line.trimEnd(), size) <= width;
  return text.split("\n").flatMap((paragraph) => {
    const lines = [""];
    for (const unit of phrases(paragraph)) {
      for (const part of fits(unit) ? [unit] : unit) {
        const last = lines.length - 1;
        if (!lines[last] || fits(lines[last] + part)) lines[last] += part;
        else lines.push(part);
      }
    }
    return lines.map((line) => line.trim());
  });
}

/** 名前: 1行に入るように縮める。小さくなりすぎるときは、56 のまま折り返す */
function nameLayout(title: string) {
  const fit = Math.floor(NAME_WIDTH / textWidth(title || " ", 1.05));
  const size = Math.max(56, Math.min(88, fit));
  return { size, text: wrapText(title, size, NAME_WIDTH).join("\n") };
}

/** 名前の大きさと、説明・操作の大きさと場所。説明と操作は、ゲーム画面の高さに収める */
export function titleLayout(work: {
  title: string;
  description: string;
  controls: ControlItem[];
  hasShot: boolean;
  /** スマホ。キーの代わりに、画面のスティックとボタンの絵を出す */
  touch?: boolean;
}) {
  const { title, description, controls: items, hasShot, touch } = work;
  const controls = controlsImage(items, COLUMN_WIDTH, Math.min(84 * items.length, 216), touch);
  const room = TITLE_SHOT.height - controls.height - GAP;
  const heightOf = (lines: string[], size: number) => lines.length * size * LINE_HEIGHT;
  let size = 34;
  let lines = description ? wrapText(description, size, COLUMN_WIDTH) : [];
  while (size > 16 && heightOf(lines, size) > room) {
    size -= 2;
    lines = wrapText(description, size, COLUMN_WIDTH);
  }
  const height = heightOf(lines, size);
  const total = height + (height ? GAP : 0) + controls.height;
  const top = TITLE_SHOT.y + (TITLE_SHOT.height - total) / 2;
  return {
    name: nameLayout(title),
    /** 説明と操作の左はし */
    x: hasShot ? COLUMN_X : COLUMN_X_ALONE,
    /** 作者の左はし */
    authorX: hasShot ? TITLE_SHOT.x : COLUMN_X_ALONE,
    /** y は説明のまん中 */
    description: { size, text: lines.join("\n"), y: top + height / 2 },
    /** y は絵の上はし */
    controls: { ...controls, y: top + total - controls.height },
  };
}
