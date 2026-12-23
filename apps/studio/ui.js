// 制作ページの画面で共通に使う小さな部品（お知らせ・確認の画面・コピー・ファイルの変換）

export const $ = (id) => document.getElementById(id);

/** ビルド番号（?v=...）を付けた場所。覚えられた古いファイルが使われないようにする（assemble-gg.mjs の bust） */
export const fresh = (path) => path + new URL(import.meta.url).search;

/** ボタンを1つ作る */
export function makeButton(text, onClick, { className = "", label = "", title = "" } = {}) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = text;
  if (className) btn.className = className;
  if (label) btn.setAttribute("aria-label", label);
  if (title) btn.title = title;
  btn.addEventListener("click", onClick);
  return btn;
}

/** 文字だけの要素を1つ作る */
export function makeText(tag, text, className = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

/**
 * 画面の下に出す短いお知らせ。溜まらないように、ふつうのお知らせと注意（warn）を1つずつだけ出す
 * （新しいものが出たら、前のものは消す）。注意は、ふつうのお知らせでは消えない。押すとすぐ消える
 */
export function toast(text, ms = 2600, { warn = false } = {}) {
  let box = document.querySelector(".toasts");
  if (!box) {
    box = document.createElement("div");
    box.className = "toasts";
    document.body.append(box);
  }
  box.querySelector(warn ? ".toast.warn" : ".toast:not(.warn)")?.remove();
  const el = document.createElement("div");
  el.className = warn ? "toast warn" : "toast";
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

/** ボタンを並べた確認画面を出し、押されたボタンの値を返す */
export function ask(message, choices) {
  return new Promise((resolve) => {
    const dialog = $("choice-dialog");
    $("choice-message").textContent = message;
    const box = $("choice-buttons");
    box.textContent = "";
    for (const c of choices) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = c.label;
      if (c.primary) btn.className = "primary";
      btn.addEventListener("click", () => {
        dialog.close();
        resolve(c.value);
      });
      box.append(btn);
    }
    dialog.addEventListener("cancel", () => resolve("cancel"), { once: true });
    dialog.showModal();
  });
}

/** 制作ページでコピーした文章（「貼り付けて実行」で取り違えに気づくため） */
export const copiedByStudio = [];

export async function copyText(text, kind = "other") {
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

/** ファイル名に付ける日付（このPCの時刻。例 2026-12-23） */
export function today() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function download(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToDataUrl(bytes, mime) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes], { type: mime }));
  });
}
