// 内蔵の効果音。エンジンと制作ページ（素材エディタの試し聞き）の両方で使うので、ビルドしないで読める JS にしてある

// 内蔵効果音のレシピ（周波数の変化で雰囲気を作る）
const BUILTIN = {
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

/**
 * その名前の内蔵の効果音があるか
 * @param {string} name
 */
export const hasBuiltin = (name) => Object.hasOwn(BUILTIN, name);

/**
 * 内蔵の効果音を鳴らす。その名前の音がなければ何もしない
 * @param {AudioContext} ctx
 * @param {AudioNode} out つなぐ先
 * @param {string} name
 * @param {number} volume
 * @returns {number} 鳴り終わるまでの秒数
 */
export function playBuiltin(ctx, out, name, volume = 1) {
  if (!hasBuiltin(name)) return 0;
  const now = ctx.currentTime;
  let length = 0;
  for (const tone of BUILTIN[name]) {
    const start = now + (tone.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(tone.to, 1), start + tone.duration);
    gain.gain.setValueAtTime((tone.volume ?? 0.3) * volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration);
    osc.connect(gain).connect(out);
    osc.start(start);
    const end = start + tone.duration + 0.02;
    osc.stop(end);
    length = Math.max(length, end - now);
  }
  return length;
}
