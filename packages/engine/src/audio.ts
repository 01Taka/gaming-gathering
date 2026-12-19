// 効果音とBGM。内蔵効果音はWeb Audioで合成するので音声ファイルは不要。
// 自作の音（assets.js）はデコードして同じ仕組みで鳴らす。

let audioCtx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<string, AudioBuffer>();
let musicSource: AudioBufferSourceNode | null = null;
let musicGain: GainNode | null = null;

export function getAudioContext(): AudioContext | null {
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
  const resume = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") void ctx.resume();
  };
  window.addEventListener("keydown", resume);
  window.addEventListener("pointerdown", resume);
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

export function hasAudioAsset(name: string): boolean {
  return buffers.has(name);
}

type Tone = {
  type: OscillatorType;
  from: number;
  to: number;
  duration: number;
  volume?: number;
  delay?: number;
};

// 内蔵効果音のレシピ（周波数の変化で雰囲気を作る）
const BUILTIN: Record<string, Tone[]> = {
  jump: [{ type: "square", from: 300, to: 700, duration: 0.15, volume: 0.25 }],
  coin: [
    { type: "square", from: 990, to: 990, duration: 0.06, volume: 0.2 },
    { type: "square", from: 1320, to: 1320, duration: 0.12, volume: 0.2, delay: 0.06 },
  ],
  shoot: [{ type: "sawtooth", from: 900, to: 200, duration: 0.12, volume: 0.15 }],
  hit: [{ type: "square", from: 220, to: 80, duration: 0.18, volume: 0.3 }],
  explosion: [
    { type: "sawtooth", from: 160, to: 30, duration: 0.45, volume: 0.35 },
    { type: "square", from: 90, to: 20, duration: 0.45, volume: 0.2 },
  ],
  powerup: [{ type: "triangle", from: 300, to: 1200, duration: 0.35, volume: 0.3 }],
  click: [{ type: "square", from: 600, to: 600, duration: 0.04, volume: 0.15 }],
  clear: [
    { type: "triangle", from: 523, to: 523, duration: 0.12, volume: 0.3 },
    { type: "triangle", from: 659, to: 659, duration: 0.12, volume: 0.3, delay: 0.12 },
    { type: "triangle", from: 784, to: 784, duration: 0.12, volume: 0.3, delay: 0.24 },
    { type: "triangle", from: 1046, to: 1046, duration: 0.3, volume: 0.3, delay: 0.36 },
  ],
  fail: [
    { type: "triangle", from: 392, to: 392, duration: 0.2, volume: 0.3 },
    { type: "triangle", from: 330, to: 330, duration: 0.2, volume: 0.3, delay: 0.2 },
    { type: "triangle", from: 262, to: 200, duration: 0.45, volume: 0.3, delay: 0.4 },
  ],
  countdown: [{ type: "sine", from: 660, to: 660, duration: 0.12, volume: 0.25 }],
  start: [{ type: "sine", from: 1320, to: 1320, duration: 0.3, volume: 0.25 }],
};

export const BUILTIN_SOUND_NAMES = Object.keys(BUILTIN);

export function isKnownSound(name: string): boolean {
  return name in BUILTIN || buffers.has(name);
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
  const recipe = BUILTIN[name];
  if (!recipe) return;
  const now = ctx.currentTime;
  for (const tone of recipe) {
    const start = now + (tone.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(tone.to, 1), start + tone.duration);
    gain.gain.setValueAtTime((tone.volume ?? 0.3) * volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(start + tone.duration + 0.02);
  }
}

export function playMusic(name: string, volume = 0.6, loop = true): void {
  stopMusic();
  const ctx = getAudioContext();
  const buffer = buffers.get(name);
  if (!ctx || !master || !buffer) return;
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
