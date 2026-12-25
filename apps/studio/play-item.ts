// 素材の試し聞き。鳴らすのはいつも1つだけで、新しく鳴らすと前の音は止まる
import { create } from "zustand";

import { playBuiltin } from "../../packages/engine/src/builtin-sounds.js";
import type { AssetItem } from "./asset-store.ts";
import { gameFrame } from "./game-frame.ts";
import { useStudio } from "./state.ts";
import { isNarrow } from "./ui.ts";

type Sound = {
  /** 鳴らしている素材（なければ ""） */
  id: string;
  /** 順番に再生している欄（1つだけ鳴らしているなら ""） */
  group: string;
};

export const useSound = create<Sound>()(() => ({ id: "", group: "" }));

/** 鳴らしはじめるか止めるたびに変わる。待っているあいだに変わったら、続きを鳴らさない */
let turn = 0;
/** 今の音を消す */
let silence = () => {};
let audioCtx: AudioContext | null = null;

export function stopSound() {
  turn++;
  silence();
  silence = () => {};
  if (useSound.getState().id) useSound.setState({ id: "", group: "" });
}

export const playItem = (item: AssetItem) => play([item], "");

/** 欄の効果音を1つずつ、間を少しあけて順番に鳴らす */
export const playInOrder = (group: string, items: AssetItem[]) => play(items, group);

async function play(items: AssetItem[], group: string) {
  stopSound();
  const mine = turn;
  for (const [i, item] of items.entries()) {
    if (i > 0) await wait(400);
    if (turn !== mine) return;
    useSound.setState({ id: item.id, group });
    const ended = sound(item);
    await (group ? Promise.race([ended, wait(5000)]) : ended); // 順番のときは、長い音でも5秒で次へ
    if (turn !== mine) return;
    silence();
  }
  stopSound();
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 内蔵の音・ファイルの音を1回鳴らし、終わるまで待つ（「無音」は何も鳴らさない） */
async function sound(item: AssetItem) {
  if (item.source === "silent") return;
  if (item.source !== "builtin") {
    const audio = new Audio(item.src);
    silence = () => audio.pause();
    await new Promise<void>((resolve) => {
      audio.onended = audio.onerror = () => resolve();
      audio.play().catch(() => resolve());
    });
    return;
  }
  const ctx = (audioCtx ??= new AudioContext());
  const gain = ctx.createGain();
  gain.gain.value = 0.5; // エンジンの音の大きさに合わせる
  gain.connect(ctx.destination);
  silence = () => gain.disconnect();
  await ctx.resume();
  await wait(playBuiltin(ctx, gain, item.id) * 1000);
}

// 止めるボタンが見えなくなるときと、ゲームを始めるときは止める（行が消えるときは、AssetLine.tsx が止める）
useStudio.subscribe((now, before) => {
  if (
    now.tab !== before.tab ||
    now.play !== before.play ||
    now.full !== before.full ||
    (now.pane !== before.pane && isNarrow())
  )
    stopSound();
});

// ゲームを押して戻ったとき。フォーカスがどこに移ったかは、少しあとで分かる
window.addEventListener("blur", () =>
  setTimeout(() => {
    if (gameFrame() && document.activeElement === gameFrame()) stopSound();
  }),
);
