// スマホ・タブレットで遊ぶときの決まり。ギャラリーとテストプレイで使う
import { el } from "./works.ts";

/** 指でさわるのが主な端末か。タッチもできるパソコンは入らない */
export const isTouch = matchMedia("(pointer: coarse)").matches;

/** 遊ぶ人が変えられる設定。働きはエンジンの touch-pad.ts にある */
const SETTINGS = {
  overlay: {
    name: "横画面で、ゲームを大きくする",
    about: "ボタンは半透明になり、ゲームに重なります。オフにすると、ゲームの左右の外に置きます。",
  },
  lock: {
    name: "上下と左右を、同時に使わない",
    about:
      "スティックを倒すと、指を離すまで、上下か左右の片方だけになります。左右と上下で役割が違う作品だけで働きます。",
  },
};
type Settings = Record<keyof typeof SETTINGS, boolean>;
const NAMES = Object.keys(SETTINGS) as (keyof Settings)[];
const STORE = "gg-touch-settings";

/** 覚えている設定。オフにしたもの以外はオン */
function load(): Settings {
  let saved: Partial<Settings> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Settings> | null;
  } catch {
    // 保存できないブラウザや、壊れた値なら、はじめの設定にする
  }
  return { overlay: saved?.overlay !== false, lock: saved?.lock !== false };
}
const settings = load();

/** 作品を動かすページの場所。スマホでは、画面にスティックとボタンを出す */
export function playUrl(params: { game?: string }): string {
  const query = new URLSearchParams(params);
  if (isTouch) {
    query.set("touch", "1");
    for (const name of NAMES) if (!settings[name]) query.set(name, "0");
  }
  return `studio/play.html${query.size ? `?${query}` : ""}`;
}

/** 記号の文字は、iPhone では絵文字になったり出なかったりするので、絵で描く */
const ICONS = {
  settings:
    "M3 6h9M16 6h1M3 14h1M8 14h9M14 4a2 2 0 1 0 0 4a2 2 0 1 0 0-4M6 12a2 2 0 1 0 0 4a2 2 0 1 0 0-4",
  fullscreen: "M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4",
};
function iconButton(className: string, path: string) {
  const button = el("button", className);
  button.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  return button;
}

/** 遊ぶ画面の「閉じる」の前に、スマホの操作の設定を開くボタンを足す。変えると、遊んでいる途中でもすぐに効く */
export function addTouchSettings(closeButton: HTMLElement, frame: () => HTMLIFrameElement | null) {
  if (!isTouch) return;
  const dialog = el("dialog", "touch-settings");
  dialog.setAttribute("aria-label", "操作の設定");
  dialog.append(el("h2", "", "操作の設定"));
  for (const name of NAMES) {
    const label = el("label");
    const box = el("input");
    box.type = "checkbox";
    box.name = name;
    box.checked = settings[name];
    box.addEventListener("change", () => {
      settings[name] = box.checked;
      try {
        localStorage.setItem(STORE, JSON.stringify(settings));
      } catch {
        // 覚えられなくても、今の画面では効く
      }
      frame()?.contentWindow?.postMessage(
        { source: "gg-studio", type: "pad", pad: { ...settings } },
        "*",
      );
    });
    const text = el("span");
    text.append(el("strong", "", SETTINGS[name].name), el("small", "", SETTINGS[name].about));
    label.append(box, text);
    dialog.append(label);
  }
  const done = el("button", "", "とじる");
  done.type = "button";
  done.addEventListener("click", () => dialog.close());
  dialog.append(done);
  // キーボードをつないだタブレットで、続きを遊べるように
  dialog.addEventListener("close", () => frame()?.focus());
  // 外側をさわっても閉じる
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  document.body.append(dialog);

  const open = iconButton("player-settings", ICONS.settings);
  open.type = "button";
  open.setAttribute("aria-label", "操作の設定");
  open.addEventListener("click", () => dialog.showModal());
  closeButton.before(open);
}

/** ブラウザの枠がない状態か（本当の全画面か、ホーム画面のアイコンから開いたとき） */
const isBare = () =>
  Boolean(document.fullscreenElement) ||
  matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches;

/**
 * 遊ぶ画面を、ブラウザの枠も消した全画面にする。押したときの処理の中でだけ働く。
 * iPhone の Safari は動画のほかを全画面にできないので、false を返す
 */
export function enterFullscreen(player: HTMLElement): boolean {
  if (!isTouch || !document.fullscreenEnabled) return false;
  // リンクから直接開いたときなどは断られるが、そのままでも遊べる
  if (!isBare() && navigator.userActivation?.isActive !== false)
    player.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  return true;
}

export function leaveFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

/** 遊ぶ画面に「全画面」のボタンを足す。全画面にできない iPhone では、ホーム画面から開く方法を出す */
export function addFullscreenButton(before: HTMLElement, player: HTMLElement) {
  if (!isTouch) return;
  const open = iconButton("player-fullscreen", ICONS.fullscreen);
  open.type = "button";
  open.setAttribute("aria-label", "全画面にする");
  const update = () => (open.hidden = isBare());
  update();
  document.addEventListener("fullscreenchange", update);

  const dialog = el("dialog", "touch-settings");
  dialog.setAttribute("aria-label", "全画面で遊ぶには");
  const steps = el("ol");
  for (const step of [
    "ブラウザの共有ボタン（□に↑）を押す",
    "「ホーム画面に追加」を選ぶ",
    "ホーム画面にできたアイコンから開く",
  ])
    steps.append(el("li", "", step));
  const done = el("button", "", "とじる");
  done.type = "button";
  done.addEventListener("click", () => dialog.close());
  dialog.append(
    el("h2", "", "全画面で遊ぶには"),
    el(
      "p",
      "",
      "iPhone のブラウザは、ゲームを全画面にできません。ホーム画面から開くと、全画面で遊べます。",
    ),
    steps,
    done,
  );
  document.body.append(dialog);

  open.addEventListener("click", () => {
    if (!enterFullscreen(player)) dialog.showModal();
  });
  before.before(open);
}
