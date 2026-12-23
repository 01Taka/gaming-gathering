// オリジナル素材の追加・名前とフォルダの変更・削除。画面は OwnAdd.tsx と OwnList.tsx
import { create } from "zustand";

import {
  ASSET_TYPES,
  cellRect,
  detectGrid,
  extOf,
  formatSize,
  type Genre,
  GENRES,
  type Grid,
  gridSize,
  LIMITS,
  readMeta,
} from "../../packages/shared/src/index.ts";
import { askOk, notify } from "./ask.ts";
import { ownIdsOf } from "./asset-state.ts";
import { ownAssets, refreshOwnAssets, replaceOwnAsset } from "./asset-store.ts";
import { deleteOwnAsset, type OwnAsset, saveOwnAsset } from "./db.ts";
import { LABEL_MAX, newOwnId, uniqueLabel } from "./own-assets.ts";
import { setOpen } from "./picker-state.ts";
import { getStudio } from "./state.ts";
import { bytesToDataUrl, toast } from "./ui.ts";

/** 画像や音のファイルの中身 */
type FileData = Pick<OwnAsset, "dataUrl" | "ext" | "size">;

/** スプライトシートのコマ */
export type Cell = { grid: Required<Grid>; index: number };

/** 使うコマ。whole は「分けずに、画像全体を使う」、none は「追加しない」 */
type SheetAnswer = Cell | "whole" | "none";

type AddState = {
  /** 追加しているジャンル（null なら閉じている） */
  adding: Genre | null;
  /** コマを選んでもらっているスプライトシート */
  sheet: { name: string; img: HTMLImageElement; answer: (value: SheetAnswer) => void } | null;
};

export const useOwnAdd = create<AddState>()(() => ({ adding: null, sheet: null }));

/** ファイル名から最初の名前を決める（拡張子を外すだけ） */
function labelFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").trim();
}

/** ファイルを選び直してもらうわけ。使えるファイルなら "" */
function problemOf(file: File, genre: Genre): string {
  const { kind } = GENRES[genre];
  if (ASSET_TYPES[extOf(file.name)]?.kind !== kind)
    return `${kind === "image" ? "画像（png jpg gif webp）" : "音（mp3 ogg wav m4a）"}を選んでください`;
  const limit = kind === "image" ? LIMITS.image : LIMITS.sound;
  if (file.size > limit) return `大きすぎます（上限 ${formatSize(limit)}）`;
  if (ownAssets.length >= LIMITS.ownCount) return `オリジナル素材は ${LIMITS.ownCount} 個までです`;
  return "";
}

/** ファイルを登録する。pickCell なら、画像はスプライトシートとみなしてコマを選んでもらう */
export async function addOwnFiles(genre: Genre, files: File[], folder: string, pickCell: boolean) {
  const problems: string[] = [];
  const added: OwnAsset[] = [];
  for (const file of files) {
    const problem = problemOf(file, genre);
    if (problem) {
      problems.push(`${file.name}: ${problem}`);
      continue;
    }
    const ext = extOf(file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let data: FileData | null = {
      dataUrl: await bytesToDataUrl(bytes, ASSET_TYPES[ext].mime),
      ext,
      size: file.size,
    };
    if (
      GENRES[genre].kind === "image" &&
      (pickCell || (genre === "icon" && (await looksLikeSheet(data.dataUrl))))
    )
      data = await chooseCell(file.name, data);
    if (!data) continue; // 「追加しない」
    const asset: OwnAsset = {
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
  if (added.length) showAdded(added);
  if (problems.length) notify(problems.join("\n"));
}

/** 追加した素材が見えるように、欄を開いておく */
function showAdded(added: OwnAsset[]) {
  const { genre, folder, label } = added[0];
  setOpen(`own:${genre}:all`, true);
  if (folder) setOpen(`own:${genre}:folder:${folder}`, true);
  toast(`${added.length === 1 ? `「${label}」` : `${added.length} 個の素材`}を追加しました`);
}

// ---------------- 名前・フォルダ・削除 ----------------

/** 名前やフォルダを変える（どの作品でも同じ素材なので、全作品で変わる） */
export async function editOwn(a: OwnAsset, fields: Partial<OwnAsset>) {
  const next = { ...a, ...fields };
  replaceOwnAsset(next);
  try {
    await saveOwnAsset(next);
  } catch (err) {
    console.error(err);
    toast("保存できませんでした", 5000, { warn: true });
  }
}

export async function removeFolder(genre: Genre, name: string) {
  const inside = ownAssets.filter((a) => a.genre === genre && a.folder === name);
  const ok = await askOk(
    `フォルダ「${name}」を削除しますか？\n中の ${inside.length} 個の素材は消えません（「すべてのオリジナル素材」に残ります）。`,
    "フォルダを削除する",
  );
  if (!ok) return;
  for (const a of inside) await editOwn(a, { folder: "" });
}

/** オリジナル素材を消す。使っている作品があれば、名前を出して確かめる */
export async function deleteOwn(a: OwnAsset) {
  const { draft, projects } = getStudio();
  const users = projects
    .filter((p) => ownIdsOf(p.key === draft.key ? draft : p).includes(a.id))
    .map((p) => `・${readMeta(p.code).title || "（タイトルなし）"}`);
  const message = users.length
    ? `「${a.label}」は次の作品に取り込んであります。\n${users.join("\n")}\n\n削除すると、これらの作品では代わりの素材になります。元に戻せません。削除しますか？`
    : `「${a.label}」を削除しますか？ 元に戻せません。`;
  if (!(await askOk(message, "削除する", { danger: true }))) return;
  try {
    await deleteOwnAsset(a.id);
    await refreshOwnAssets();
  } catch (err) {
    console.error(err);
    notify("削除できませんでした。ページを再読み込みして、もう一度試してください");
  }
}

// ---------------- スプライトシート ----------------

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("画像を読み込めませんでした"));
    img.src = src;
  });
}

/** 画像のすき間から、コマの分け方の見当を付ける */
export function guessGrid(img: HTMLImageElement): Required<Grid> {
  const canvas = document.createElement("canvas");
  const { naturalWidth: width, naturalHeight: height } = img;
  Object.assign(canvas, { width, height });
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  return detectGrid((x, y) => data[(y * width + x) * 4 + 3], width, height);
}

/** コマが2つ以上ありそうな画像か */
async function looksLikeSheet(dataUrl: string): Promise<boolean> {
  try {
    const img = await loadImage(dataUrl);
    if (Math.max(img.naturalWidth, img.naturalHeight) > 4096) return false;
    const { cols, rows } = gridSize(img.naturalWidth, img.naturalHeight, guessGrid(img));
    return cols * rows >= 2;
  } catch {
    return false; // 読めない画像でも、そのまま置いておく（ゲームで表示されないので気づける）
  }
}

/** スプライトシートを分ける画面を出し、使うコマの画像を返す（追加しないなら null） */
async function chooseCell(name: string, data: FileData): Promise<FileData | null> {
  let img: HTMLImageElement;
  try {
    img = await loadImage(data.dataUrl);
  } catch {
    await notify(`${name}: 画像を読み込めませんでした`);
    return null;
  }
  const answer = await new Promise<SheetAnswer>((resolve) => {
    useOwnAdd.setState({ sheet: { name, img, answer: resolve } });
  });
  useOwnAdd.setState({ sheet: null });
  if (answer === "none") return null;
  return answer === "whole" ? data : cutCell(img, answer);
}

/** 選んだコマだけの画像を作る */
async function cutCell(img: HTMLImageElement, { grid, index }: Cell): Promise<FileData> {
  const { cols } = gridSize(img.naturalWidth, img.naturalHeight, grid);
  const r = cellRect(index, cols, grid);
  const canvas = document.createElement("canvas");
  canvas.width = r.w;
  canvas.height = r.h;
  canvas.getContext("2d")!.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  const bytes = new Uint8Array(await blob!.arrayBuffer());
  return { dataUrl: await bytesToDataUrl(bytes, "image/png"), ext: "png", size: bytes.length };
}
