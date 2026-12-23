// 素材の試し聞き
import { playBuiltin } from "../../packages/engine/src/builtin-sounds.js";
import type { AssetItem } from "./asset-store.ts";

let audioCtx: AudioContext | null = null;

/** 内蔵の音・ファイルの音を1回鳴らす（「無音」は何も鳴らさない） */
export function playItem(item: AssetItem) {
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
