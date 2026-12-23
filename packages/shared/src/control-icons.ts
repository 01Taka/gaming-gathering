// 操作のアイコン。タイトル画面・制作ページの見本・文化祭の準備画面で同じ絵を使うため、SVG の画像として作る
import type { ControlIcon, ControlItem } from "./controls.ts";

const INK = "#0d1b2a";
const SHADE = "#90a4ae";
const ACCENT = "#4fc3f7";
const FONT = "system-ui, 'Hiragino Sans', 'Yu Gothic UI', Meiryo, sans-serif";

/** アイコンの高さ。幅はアイコンごとに違う */
const HEIGHT = 96;
const CAP = 42;
const STEP = 47;

const cap = (x: number, y: number, w: number, inside: string) =>
  `<rect x="${x}" y="${y + 5}" width="${w}" height="${CAP}" rx="9" fill="${SHADE}"/>` +
  `<rect x="${x}" y="${y}" width="${w}" height="${CAP}" rx="9" fill="#fff"/>${inside}`;

/** 矢印の絵が付いたキー。angle は上向きから時計回り */
const arrowCap = (x: number, y: number, angle: number) =>
  cap(
    x,
    y,
    CAP,
    `<path d="M0-10 11 8H-11Z" fill="${INK}" transform="translate(${x + CAP / 2} ${y + CAP / 2}) rotate(${angle})"/>`,
  );

const wordCap = (w: number, word: string) =>
  cap(
    0,
    (HEIGHT - CAP) / 2 - 2,
    w,
    `<text x="${w / 2}" y="${HEIGHT / 2 + 6}" font-family="${FONT}" font-size="23" font-weight="700" text-anchor="middle" fill="${INK}">${word}</text>`,
  );

/** 左ボタンに色を付けたマウス。x は左はし */
const mouse = (x: number) =>
  `<g transform="translate(${x} 18)"><rect width="46" height="66" rx="23" fill="#fff"/>` +
  `<path d="M22 0A23 23 0 0 0 0 23V28H22Z" fill="${ACCENT}"/>` +
  `<path d="M23 0V28M0 28H46" stroke="${INK}" stroke-width="3" fill="none"/>` +
  `<rect width="46" height="66" rx="23" fill="none" stroke="${SHADE}" stroke-width="3"/></g>`;

const middle = (HEIGHT - CAP) / 2 - 2;
const ICONS: Record<ControlIcon, { width: number; body: string }> = {
  move: {
    width: STEP * 2 + CAP,
    body:
      arrowCap(STEP, 0, 0) +
      arrowCap(0, STEP, 270) +
      arrowCap(STEP, STEP, 180) +
      arrowCap(STEP * 2, STEP, 90),
  },
  horizontal: { width: STEP + CAP, body: arrowCap(0, middle, 270) + arrowCap(STEP, middle, 90) },
  vertical: { width: CAP, body: arrowCap(0, 0, 0) + arrowCap(0, STEP, 180) },
  space: { width: 128, body: wordCap(128, "スペース") },
  shift: { width: 96, body: wordCap(96, "シフト") },
  // 押したまま左右へ動かす
  drag: {
    width: 110,
    body:
      mouse(32) +
      `<path d="M22 51H4M12 42 3 51 12 60M88 51H106M98 42 107 51 98 60" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  },
  // 左ボタンのところから出る3本の線
  click: {
    width: 66,
    body:
      mouse(20) +
      `<path d="M14 30 4 26M20 17 12 8M32 11 30 1" stroke="${ACCENT}" stroke-width="5" stroke-linecap="round"/>`,
  },
};

/** ぼやけないよう、2倍の大きさの画像にする */
const toUrl = (width: number, height: number, body: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width * 2)}" height="${height * 2}" viewBox="0 0 ${width} ${height}">${body}</svg>`,
  )}`;

/** アイコン1つの画像（data URL） */
export const controlIconUrl = (icon: ControlIcon) =>
  toUrl(ICONS[icon].width, HEIGHT, ICONS[icon].body);

const TEXT = 40;
const TEXT_GAP = 24;
/** 文字のふちと、書体による幅の違いで切れないように、右にあける幅 */
const PAD = 12;
/** 文字のおおよその幅。size は文字の大きさ。日本語は1文字分、半角は 0.62 文字分、絵文字は少し広い。つなぎの文字は数えない */
export const textWidth = (text: string, size: number) =>
  [...text].reduce((sum, c) => {
    if (c === "\u200d" || c === "\ufe0e" || c === "\ufe0f") return sum;
    if (/\p{Extended_Pictographic}/u.test(c)) return sum + 1.35;
    return sum + (/[\u0020-\u007e\uff61-\uff9f]/.test(c) ? 0.62 : 1);
  }, 0) * size;
const escapeXml = (text: string) =>
  text
    // XML に書けない文字が1つでもあると、画像が丸ごと出なくなる
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\ufffe\uffff\p{Surrogate}]/gu, " ")
    .replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * 操作を1つずつ縦に並べた画像（左にアイコン、右に説明）。
 * width と height は 1280×720 の画面に出す大きさで、maxWidth と maxHeight に収まるように縮める
 */
export function controlsImage(items: ControlItem[], maxWidth: number, maxHeight: number) {
  const iconWidth = Math.max(0, ...items.map(({ icon }) => ICONS[icon].width));
  const textX = iconWidth + TEXT_GAP;
  const rows = items.map(({ icon, text }, i) => {
    const iconX = (iconWidth - ICONS[icon].width) / 2;
    return (
      `<g transform="translate(0 ${i * HEIGHT})"><g transform="translate(${iconX})">${ICONS[icon].body}</g>` +
      `<text x="${textX}" y="${HEIGHT / 2 + 14}" font-family="${FONT}" font-size="${TEXT}" font-weight="700" fill="#fff" stroke="#000" stroke-width="4" paint-order="stroke" stroke-linejoin="round">${escapeXml(text)}</text></g>`
    );
  });
  const width = textX + Math.max(0, ...items.map(({ text }) => textWidth(text, TEXT))) + PAD;
  const height = HEIGHT * Math.max(1, items.length);
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    url: toUrl(width, height, rows.join("")),
    width: width * scale,
    height: height * scale,
  };
}
