// 効果音とBGM。内蔵効果音はWeb Audioで合成するので音声ファイルは不要。
// 自作の音（assets.js）はデコードして同じ仕組みで鳴らす。

import { playBuiltin } from "./builtin-sounds.js";
import { runtime } from "./runtime";

let audioCtx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<string, AudioBuffer>();
let musicSource: AudioBufferSourceNode | null = null;
let musicGain: GainNode | null = null;

export function getAudioContext(): AudioContext | null {
  if (runtime.capture) return null; // 見えないところで撮っているあいだは、音を出さない
  if (audioCtx) return audioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audioCtx = new Ctor();
  master = audioCtx.createGain();
  master.gain.value = 0.5;
  master.connect(audioCtx.destination);
  return audioCtx;
}

// ブラウザは「ユーザー操作のあと」でないと音を出させないので、最初の操作で再開する
export function unlockAudioOnFirstInput() {
  window.addEventListener("keydown", resumeAudio);
  window.addEventListener("pointerdown", resumeAudio);
  // iPhone は、指を離したときに初めて音を出せる
  window.addEventListener("touchend", resumeAudio);
}

export function resumeAudio() {
  const ctx = getAudioContext();
  if (ctx?.state === "suspended") void ctx.resume();
}

/** ゲームを止めているあいだ、音も止める */
export function pauseAudio(on: boolean) {
  if (!on) resumeAudio();
  else if (audioCtx?.state === "running") void audioCtx.suspend();
}

export async function decodeAudioAsset(name: string, dataUrl: string): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx) return;
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const buffer = await ctx.decodeAudioData(bytes.buffer);
  buffers.set(name, buffer);
}

/** ファイルから読み込んだ音があるか（内蔵の効果音は含まない） */
export function hasSound(name: string): boolean {
  return buffers.has(name);
}

export function playSound(name: string, volume = 1): void {
  const ctx = getAudioContext();
  if (!ctx || !master) return;
  const buffer = buffers.get(name);
  if (buffer) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(master);
    src.start();
    return;
  }
  playBuiltin(ctx, master, name, volume);
}

export function playMusic(name: string, volume = 0.6, loop = true): void {
  const ctx = getAudioContext();
  const buffer = buffers.get(name);
  if (!ctx || !master || !buffer) return; // 曲がなければ何もしない（今の曲も止めない）
  stopMusic();
  musicSource = ctx.createBufferSource();
  musicSource.buffer = buffer;
  musicSource.loop = loop;
  musicGain = ctx.createGain();
  musicGain.gain.value = volume;
  musicSource.connect(musicGain).connect(master);
  musicSource.start();
}

export function stopMusic(): void {
  if (musicSource) {
    try {
      musicSource.stop();
    } catch {
      // すでに止まっている
    }
    musicSource.disconnect();
    musicSource = null;
  }
  if (musicGain) {
    musicGain.disconnect();
    musicGain = null;
  }
}
