// "red" や "#ff8800" などCSSで使える色の書き方を、Phaserの数値カラーに変換する
const cache = new Map<string, number>();
let ctx: CanvasRenderingContext2D | null = null;

export function toColorNumber(color: string | number | undefined, fallback = 0xffffff): number {
  if (typeof color === "number") return color;
  if (!color) return fallback;
  const cached = cache.get(color);
  if (cached !== undefined) return cached;

  if (!ctx) ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return fallback;
  ctx.fillStyle = "#000000";
  ctx.fillStyle = color;
  const normalized = ctx.fillStyle; // "#rrggbb" または "rgba(...)"
  let value = fallback;
  if (normalized.startsWith("#")) {
    value = parseInt(normalized.slice(1), 16);
  } else {
    const m = normalized.match(/\d+(\.\d+)?/g);
    if (m && m.length >= 3) {
      value = (Number(m[0]) << 16) | (Number(m[1]) << 8) | Number(m[2]);
    }
  }
  cache.set(color, value);
  return value;
}

export function toCssColor(color: string | number | undefined, fallback = "#ffffff"): string {
  if (color === undefined) return fallback;
  if (typeof color === "number") return "#" + color.toString(16).padStart(6, "0");
  return color;
}

/** 色がない作品のタイトル画面（上・下）。制作ページの rules.js と同じ */
export const TITLE_COLORS: [string, string] = ["#24476b", "#0d1626"];

/** タイトル画面の2色（上・下）。どちらかでも #rrggbb でなければ、決まった2色 */
export function titleColors(top: unknown, bottom: unknown): [string, string] {
  const ok = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
  return ok(top) && ok(bottom) ? [top, bottom] : [...TITLE_COLORS];
}
