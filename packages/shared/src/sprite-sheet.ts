// スプライトシートを同じ大きさのコマに分ける計算

/** 分け方: コマの大きさ・端の余白・コマのすき間 */
export type Grid = { w: number; h: number; margin?: number; spacing?: number };

/** スプライトシートの分け方から、コマの数を出す */
export function gridSize(width: number, height: number, { w, h, margin = 0, spacing = 0 }: Grid) {
  if (!(w > 0 && h > 0)) return { cols: 0, rows: 0 };
  const cols = Math.max(0, Math.floor((width - 2 * margin + spacing) / (w + spacing)));
  const rows = Math.max(0, Math.floor((height - 2 * margin + spacing) / (h + spacing)));
  return { cols, rows };
}

/** index 番目（左上から右へ数える）のコマの位置 */
export function cellRect(index: number, cols: number, { w, h, margin = 0, spacing = 0 }: Grid) {
  const col = index % cols;
  const row = Math.floor(index / cols);
  return { x: margin + col * (w + spacing), y: margin + row * (h + spacing), w, h };
}

/** 1方向（横か縦）について、コマの大きさ・余白・すき間の見当を付ける */
function guessAxis(empty: boolean[], size: number) {
  // 中身がある列（行）のかたまりの始まり
  const starts: number[] = [];
  for (let i = 0; i < size; i++) if (!empty[i] && (i === 0 || empty[i - 1])) starts.push(i);
  if (starts.length < 2) return { w: size, margin: 0, spacing: 0 };
  const diffs = starts
    .slice(1)
    .map((s, i) => s - starts[i])
    .sort((a, b) => a - b);
  const pitch = diffs[Math.floor(diffs.length / 2)]; // 真ん中の値（ずれに強い）
  if (size % pitch === 0) return { w: pitch, margin: 0, spacing: 0 };
  for (let spacing = 0; spacing <= 4; spacing++) {
    for (let margin = 0; margin <= 4; margin++) {
      const w = pitch - spacing;
      const n = Math.round((size - 2 * margin + spacing) / pitch);
      if (w > 0 && 2 * margin + n * w + (n - 1) * spacing === size) return { w, margin, spacing };
    }
  }
  return { w: pitch, margin: 0, spacing: 0 };
}

/**
 * 透明なすき間から、スプライトシートの分け方の見当を付ける。
 * alphaAt(x, y) は 0〜255 の不透明さを返す関数。見当が付かなければ全体を1コマにする
 */
export function detectGrid(
  alphaAt: (x: number, y: number) => number,
  width: number,
  height: number,
) {
  const colEmpty: boolean[] = [];
  for (let x = 0; x < width; x++) {
    let empty = true;
    for (let y = 0; y < height && empty; y++) if (alphaAt(x, y) > 0) empty = false;
    colEmpty.push(empty);
  }
  const rowEmpty: boolean[] = [];
  for (let y = 0; y < height; y++) {
    let empty = true;
    for (let x = 0; x < width && empty; x++) if (alphaAt(x, y) > 0) empty = false;
    rowEmpty.push(empty);
  }
  const x = guessAxis(colEmpty, width);
  const y = guessAxis(rowEmpty, height);
  // 余白とすき間は縦横で同じことが多いので、小さいほうにそろえない（それぞれの見当を使う）
  return {
    w: x.w,
    h: y.w,
    margin: Math.min(x.margin, y.margin),
    spacing: Math.max(x.spacing, y.spacing),
  };
}
