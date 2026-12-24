// スマホで、ゲームを画面いっぱいに出す（スティックとボタンが付く）。画面は GameView.tsx の Player
import { isTouch } from "../site/touch.ts";
import { postToGame } from "./game-frame.ts";
import { getStudio, setStudio } from "./state.ts";

/** タッチの端末でだけ開く。閉じるまで止まっていたゲームは、続きから動く */
export function openPlayer() {
  if (!isTouch || !getStudio().play) return;
  setStudio({ view: "game", pane: "play", full: true });
  postToGame({ type: "pause", on: false });
}

/** 閉じているあいだは止めておく。そのまま「サムネイルを撮る」などができる */
export function closePlayer() {
  if (!getStudio().full) return;
  setStudio({ full: false });
  postToGame({ type: "pause", on: true });
}
