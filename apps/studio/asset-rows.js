// 素材エディタの行と、試し聞きのボタン
import { playBuiltin } from "./builtin-sounds.js";
import { copyText, makeButton, makeText } from "./ui.js";

let audioCtx = null;

/** 内蔵の音・ファイルの音を1回鳴らす */
function playItem(item) {
  if (item.source !== "builtin") {
    new Audio(item.src).play().catch(() => {});
    return;
  }
  audioCtx ??= new AudioContext();
  audioCtx.resume();
  const gain = audioCtx.createGain();
  gain.gain.value = 0.5; // エンジンの音の大きさに合わせる
  gain.connect(audioCtx.destination);
  playBuiltin(audioCtx, gain, item.id);
}

/** 行の左の絵（音なら🔊）。押すと名前をコピーする */
function thumbButton(item) {
  const isImage = item.kind === "image" && item.src;
  const thumb = makeButton(
    isImage ? "" : item.kind === "image" ? "?" : "🔊",
    () => copyText(item.name, "asset"),
    {
      className: "thumb",
      label: `${item.name} の名前をコピー`,
      title: "名前をコピー",
    },
  );
  if (isImage) {
    const img = document.createElement("img");
    img.src = item.src;
    img.alt = "";
    img.loading = "lazy";
    thumb.append(img);
  }
  return thumb;
}

/**
 * 素材1つの行
 * @param {ReturnType<import("./asset-store.js").describeAsset>} item
 * @param {{ meta?: string, badge?: string, buttons?: HTMLElement[] }} options
 */
export function assetRow(item, { meta = item.id, badge = "", buttons = [] } = {}) {
  const li = document.createElement("li");
  li.className = "asset";
  li.dataset.id = item.id;
  const info = document.createElement("div");
  info.className = "asset-info";
  const name = item.source === "missing" ? `${item.id}（ファイルがありません）` : item.name;
  info.append(makeText("span", name, "asset-name"), makeText("span", meta, "meta"));
  li.append(thumbButton(item), info);
  if (badge) li.append(makeText("span", badge, "badge"));
  if (item.kind === "sound" && item.source !== "missing") {
    li.append(
      makeButton("▶", () => playItem(item), {
        className: "icon",
        label: `${item.name} を聞いてみる`,
        title: "聞いてみる",
      }),
    );
  }
  li.append(...buttons);
  return li;
}

/** 代わりの色の見本。色でなければ出さない */
export function standInChip({ color }) {
  const chip = makeText("span", "", "stand-in-chip");
  chip.style.background = color ?? "";
  chip.hidden = !color;
  return chip;
}
