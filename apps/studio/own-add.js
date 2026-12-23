// オリジナル素材を追加する画面と、スプライトシートから1コマを選ぶ画面
import { ownAssets, refreshOwnAssets } from "./asset-store.js";
import {
  ASSET_TYPES,
  cellRect,
  detectGrid,
  extOf,
  formatSize,
  GENRES,
  gridSize,
  LIMITS,
} from "../../packages/shared/src/index.ts";
import { LABEL_MAX, newOwnId, uniqueLabel } from "./own-assets.js";
import { saveOwnAsset } from "./store.js";
import { $, bytesToDataUrl } from "./ui.js";

/** 追加し終わったら呼ぶ（追加した素材の配列を渡す） */
let onAdded = () => {};

/** ファイル名から最初の名前を決める（拡張子を外すだけ） */
function labelFromFile(fileName) {
  return fileName.replace(/\.[^.]+$/, "").trim();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("画像を読み込めませんでした"));
    img.src = src;
  });
}

/** 画像の不透明さを読む関数（スプライトシートの見当を付けるため） */
function alphaReader(img) {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return (x, y) => data[(y * canvas.width + x) * 4 + 3];
}

/** コマが2つ以上ありそうな画像か */
async function looksLikeSheet(dataUrl) {
  try {
    const img = await loadImage(dataUrl);
    if (Math.max(img.naturalWidth, img.naturalHeight) > 4096) return false;
    const grid = detectGrid(alphaReader(img), img.naturalWidth, img.naturalHeight);
    const { cols, rows } = gridSize(img.naturalWidth, img.naturalHeight, grid);
    return cols * rows >= 2;
  } catch {
    return false; // 読めない画像でも、そのまま置いておく（ゲームで表示されないので気づける）
  }
}

/** 追加しているジャンル */
let adding = "se";

/** 追加の画面を開く（ファイルとフォルダを選ぶ） */
export function openAddOwn(genreId) {
  adding = genreId;
  const genre = GENRES[genreId];
  $("own-dialog-title").textContent = `${genre.label}を追加する`;
  $("own-files").value = "";
  $("own-files").accept = Object.entries(ASSET_TYPES)
    .filter(([, t]) => t.kind === genre.kind)
    .map(([ext]) => "." + ext)
    .join(",");
  $("own-folder").value = "";
  $("own-sheet").checked = false;
  $("own-sheet-row").hidden = genre.kind !== "image";
  $("own-dialog-ok").disabled = true;
  $("own-dialog").showModal();
}

async function addOwnFiles(files, folder, pickCell) {
  const genre = adding;
  const kind = GENRES[genre].kind;
  const problems = [];
  const added = [];
  for (const file of files) {
    const ext = extOf(file.name);
    const type = ASSET_TYPES[ext];
    if (!type || type.kind !== kind) {
      problems.push(
        `${file.name}: ${kind === "image" ? "画像（png jpg gif webp）" : "音（mp3 ogg wav m4a）"}を選んでください`,
      );
      continue;
    }
    const limit = kind === "image" ? LIMITS.image : LIMITS.sound;
    if (file.size > limit) {
      problems.push(`${file.name}: 大きすぎます（上限 ${formatSize(limit)}）`);
      continue;
    }
    if (ownAssets.length >= LIMITS.ownCount) {
      problems.push(`${file.name}: オリジナル素材は ${LIMITS.ownCount} 個までです`);
      continue;
    }
    let data = {
      dataUrl: await bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), type.mime),
      ext,
      size: file.size,
    };
    if (
      kind === "image" &&
      (pickCell || (genre === "icon" && (await looksLikeSheet(data.dataUrl))))
    )
      data = await chooseCell(file.name, data);
    if (!data) continue; // 「追加しない」
    const asset = {
      id: newOwnId(genre),
      label: uniqueLabel(labelFromFile(file.name), ownAssets),
      ...data,
      genre,
      folder: folder.trim().slice(0, LABEL_MAX),
      addedAt: Date.now(),
    };
    try {
      await saveOwnAsset(asset);
    } catch (err) {
      console.error(err);
      problems.push(`${file.name}: 保存できませんでした（ブラウザの空きが足りないかもしれません）`);
      break;
    }
    await refreshOwnAssets();
    added.push(asset);
  }
  onAdded(added);
  if (problems.length) alert(problems.join("\n"));
}

// ---------------- スプライトシート ----------------

const sheetState = { img: null, grid: null, index: 0, done: null };

/**
 * スプライトシートを分ける画面を出し、使うコマを選んでもらう（素材を追加するときだけ）。
 * @param {{ dataUrl: string, ext: string, size: number }} data 元の画像
 * @returns {Promise<{ dataUrl: string, ext: string, size: number } | null>} 使う画像。null は「追加しない」
 */
async function chooseCell(fileName, data) {
  let img;
  try {
    img = await loadImage(data.dataUrl);
  } catch {
    alert(`${fileName}: 画像を読み込めませんでした`);
    return null;
  }
  sheetState.img = img;
  sheetState.grid = detectGrid(alphaReader(img), img.naturalWidth, img.naturalHeight);
  sheetState.index = 0;
  $("sheet-name").textContent = fileName;
  writeSheetFields();
  drawSheet();
  const dialog = $("sheet-dialog");
  dialog.showModal();
  const answer = await new Promise((resolve) => {
    const onClose = () => resolve("none");
    dialog.addEventListener("close", onClose, { once: true });
    sheetState.done = (value) => {
      dialog.removeEventListener("close", onClose);
      dialog.close();
      resolve(value);
    };
  });
  if (answer === "none") return null;
  return answer === "whole" ? data : cutCell();
}

function writeSheetFields() {
  const g = sheetState.grid;
  $("sheet-w").value = g.w;
  $("sheet-h").value = g.h;
  $("sheet-margin").value = g.margin;
  $("sheet-spacing").value = g.spacing;
}

function readSheetFields() {
  const num = (id, min) => Math.max(min, Math.floor(Number($(id).value) || 0));
  sheetState.grid = {
    w: num("sheet-w", 1),
    h: num("sheet-h", 1),
    margin: num("sheet-margin", 0),
    spacing: num("sheet-spacing", 0),
  };
}

function sheetGrid() {
  const { img, grid } = sheetState;
  return gridSize(img.naturalWidth, img.naturalHeight, grid);
}

function drawSheet() {
  const { img, grid } = sheetState;
  const canvas = $("sheet-canvas");
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  // 小さいシートは拡大して見やすくする（ドットがぼやけないように）
  const scale = Math.max(1, Math.min(8, Math.floor(640 / Math.max(W, H))));
  canvas.width = W * scale;
  canvas.height = H * scale;
  canvas.dataset.scale = String(scale);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { cols, rows } = sheetGrid();
  if (sheetState.index >= cols * rows) sheetState.index = 0;
  ctx.lineWidth = 1;
  for (let i = 0; i < cols * rows; i++) {
    const r = cellRect(i, cols, grid);
    ctx.strokeStyle = i === sheetState.index ? "#e11d48" : "rgba(37,99,235,0.8)";
    ctx.lineWidth = i === sheetState.index ? 3 : 1;
    ctx.strokeRect(r.x * scale + 0.5, r.y * scale + 0.5, r.w * scale - 1, r.h * scale - 1);
  }
  $("sheet-info").textContent =
    cols * rows
      ? `${cols} × ${rows} コマ。選んでいるのは ${sheetState.index + 1} 番目（左上から右へ数えて）`
      : "コマが1つもありません。幅と高さを見直してください。";
  $("sheet-ok").disabled = !(cols * rows);
}

function pickSheetCell(e) {
  const canvas = $("sheet-canvas");
  const rect = canvas.getBoundingClientRect();
  const scale = Number(canvas.dataset.scale) || 1;
  const x = ((e.clientX - rect.left) * (canvas.width / rect.width)) / scale;
  const y = ((e.clientY - rect.top) * (canvas.height / rect.height)) / scale;
  const { cols, rows } = sheetGrid();
  for (let i = 0; i < cols * rows; i++) {
    const r = cellRect(i, cols, sheetState.grid);
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
      sheetState.index = i;
      drawSheet();
      return;
    }
  }
}

/** 選んだコマだけの画像を作る */
async function cutCell() {
  const { img, grid, index } = sheetState;
  const r = cellRect(index, sheetGrid().cols, grid);
  const canvas = document.createElement("canvas");
  canvas.width = r.w;
  canvas.height = r.h;
  canvas.getContext("2d").drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { dataUrl: await bytesToDataUrl(bytes, "image/png"), ext: "png", size: bytes.length };
}

/** @param {(added: object[]) => void} done 追加し終わったら呼ぶ */
export function initOwnAdd(done) {
  onAdded = done;
  for (const id of ["sheet-w", "sheet-h", "sheet-margin", "sheet-spacing"]) {
    $(id).addEventListener("input", () => {
      readSheetFields();
      drawSheet();
    });
  }
  $("sheet-auto").addEventListener("click", () => {
    const { img } = sheetState;
    sheetState.grid = detectGrid(alphaReader(img), img.naturalWidth, img.naturalHeight);
    writeSheetFields();
    drawSheet();
  });
  $("sheet-canvas").addEventListener("click", pickSheetCell);
  $("sheet-ok").addEventListener("click", () => sheetState.done("cell"));
  $("sheet-whole").addEventListener("click", () => sheetState.done("whole"));
  $("sheet-cancel").addEventListener("click", () => sheetState.done("none"));
  $("own-files").addEventListener("change", () => {
    $("own-dialog-ok").disabled = !$("own-files").files.length;
  });
  $("own-dialog-cancel").addEventListener("click", () => $("own-dialog").close());
  $("own-form").addEventListener("submit", () => {
    addOwnFiles([...$("own-files").files], $("own-folder").value, $("own-sheet").checked);
  });
}
