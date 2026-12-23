// 素材エディタの行（素材の絵・試し聞き・名前・ボタン）。トップ画面と、素材を選ぶモーダルで共通に使う
import { playBuiltin } from "../../packages/engine/src/builtin-sounds.js";
import { copyText, makeButton, makeText } from "./ui.js";

let audioCtx = null;

/** 内蔵の音・ファイルの音を1回鳴らす（「無音」は何も鳴らさない） */
export function playItem(item) {
  if (item.source === "silent") return;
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

/** 線の絵（24×24）の中身 */
export const ICONS = {
  play: '<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h18M17 12l4 4-4 4M21 16H3"/>',
  remove: '<path d="M6 6l12 12M18 6 6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  undo: '<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>',
};

function icon(name) {
  const box = makeText("span", "", "line-icon");
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return box;
}

/**
 * 絵だけのボタン
 * @param {keyof typeof ICONS} name
 * @param {string} title マウスを乗せたときに出す言葉
 * @param {string} label 読み上げ用の名前
 */
export function iconButton(name, title, label, onClick) {
  const btn = makeButton("", onClick, { className: "icon", label, title });
  btn.append(icon(name));
  return btn;
}

/**
 * 素材の絵（音なら🔊、画像ならその画像、色なら四角、絵文字ならその絵文字）。
 * pick があれば、押して別の素材を選べるボタンにする
 */
function picture(item, pick) {
  const el = pick
    ? makeButton("", pick.onClick, {
        className: "pic",
        label: `${item.name}: ${pick.title}`,
        title: pick.title,
      })
    : makeText("span", "", "pic");
  if (item.source === "color") el.style.background = item.name;
  else if (item.source === "emoji") el.append(makeText("span", item.id, "pic-emoji"));
  else if (item.kind === "sound") el.append("🔊");
  else if (!item.src) el.append("?");
  else {
    const img = document.createElement("img");
    img.src = item.src;
    img.alt = "";
    img.loading = "lazy";
    el.append(img);
  }
  if (pick) el.append(icon("swap"));
  return el;
}

/**
 * 素材1つを見せる行の中身（絵・▶・名前・ボタン）
 * @param {ReturnType<import("./asset-store.js").describeAsset>} item
 * @param {{ meta?: string, pick?: { title: string, onClick: () => void }, buttons?: HTMLElement[] }} options
 */
export function assetLine(item, { meta = item.meta, pick, buttons = [] } = {}) {
  const line = document.createElement("div");
  line.className = "asset-line";
  line.append(picture(item, pick));
  if (item.kind === "sound" && item.source !== "missing")
    line.append(
      iconButton("play", "聞いてみる", `${item.name} を聞いてみる`, () => playItem(item)),
    );
  const info = document.createElement("div");
  info.className = "asset-info";
  const name = item.source === "missing" ? `${item.id}（ファイルがありません）` : item.name;
  info.append(makeText("span", name, "asset-name"));
  if (meta) info.append(makeText("span", meta, "meta"));
  line.append(info, ...buttons);
  return line;
}

/** 素材の名前をコピーするボタン */
export const copyButton = (item) =>
  iconButton("copy", "名前をコピー", `${item.name}: 名前をコピー`, () =>
    copyText(item.name, "asset"),
  );

/** ボタンや入力欄のほかの場所を押すと、素材の名前をコピーする */
export function copyOnClick(el, item) {
  el.classList.add("copyable");
  el.title = "クリックで名前をコピー";
  el.addEventListener("click", (e) => {
    if (e.target.closest("button, input, label")) return;
    if (!getSelection().isCollapsed) return; // ID などをなぞって選んだとき
    copyText(item.name, "asset");
  });
  return el;
}

/** 素材1つのカード */
export function assetRow(item, options) {
  const li = document.createElement("li");
  li.className = "asset";
  li.dataset.id = item.id;
  li.append(assetLine(item, options));
  return copyOnClick(li, item);
}
