// 今出しているゲームの枠（iframe）。枠は GameView.tsx が出す
let frame: HTMLIFrameElement | null = null;

export const attachFrame = (el: HTMLIFrameElement | null) => {
  frame = el;
};
export const gameFrame = () => frame;
export const focusGame = () => frame?.focus();

/** 中の play.html に頼む */
export function postToGame(msg: { type: string; [key: string]: unknown }) {
  frame?.contentWindow?.postMessage({ source: "gg-studio", ...msg }, "*");
}
