// 制作ページの画面で共通に使う小さな部品（お知らせ・コピー・ファイルの変換）
import { useSyncExternalStore } from "react";

/** ビルド番号（?v=...）を付けた場所。覚えられた古いファイルが使われないようにする（assemble-gg.mjs の bust） */
export const fresh = (path: string) => path + new URL(import.meta.url).search;

/**
 * 画面の下に出す短いお知らせ。溜まらないように、ふつうのお知らせと注意（warn）を1つずつだけ出す
 * （新しいものが出たら、前のものは消す）。注意は、ふつうのお知らせでは消えない。押すとすぐ消える
 */
export function toast(text: string, ms = 2600, { warn = false } = {}) {
  const name = warn ? "toast-warn" : "toast";
  let box = document.querySelector<HTMLElement>("[data-ui=toasts]");
  if (!box) {
    box = document.createElement("div");
    box.dataset.ui = "toasts";
    box.className =
      "pointer-events-none fixed inset-auto bottom-(--toast) left-1/2 flex max-lg:w-[92vw] -translate-x-1/2 flex-col items-center gap-2 overflow-visible bg-transparent";
    document.body.append(box);
  }
  box.querySelector(`[data-ui=${name}]`)?.remove();
  const el = document.createElement("div");
  el.dataset.ui = name;
  el.className = `pointer-events-auto max-w-[min(560px,92vw)] cursor-pointer rounded-lg px-4.5 py-2.5 text-white shadow-lg ${warn ? "bg-[#92400e]" : "bg-night"}`;
  el.textContent = text;
  el.title = "押すと消えます";
  el.addEventListener("click", () => el.remove());
  box.append(el);
  // 開いているモーダルより手前に出す（あとから出したものが手前になるので、毎回出し直す）
  box.popover = "manual";
  if (box.matches(":popover-open")) box.hidePopover();
  box.showPopover();
  setTimeout(() => el.remove(), ms);
}

/** 制作ページでコピーした文章（「貼り付けて実行」で取り違えに気づくため） */
export const copiedByStudio: { text: string; kind: string }[] = [];

export async function copyText(text: string, kind = "other") {
  copiedByStudio.unshift({ text: text.trim(), kind });
  copiedByStudio.length = Math.min(copiedByStudio.length, 20);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast("コピーしました");
}

const narrow = matchMedia("(max-width: 1023px)");
/** 画面を1つずつ出す、スマホの幅か（見た目の lg: と同じ境目） */
export const isNarrow = () => narrow.matches;
/** 幅が変わったら描き直す */
export const useNarrow = () =>
  useSyncExternalStore((redraw) => {
    narrow.addEventListener("change", redraw);
    return () => narrow.removeEventListener("change", redraw);
  }, isNarrow);

/** ファイル名に付ける日付（このPCの時刻。例 2026-12-23） */
export function today() {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function download(name: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function dataUrlToBytes(dataUrl: string) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToDataUrl(bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes], { type: mime }));
  });
}
