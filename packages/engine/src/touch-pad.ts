// スマホの画面に出すスティックとボタン。
// 親ページではなくゲームと同じ文書に置く。文書が分かれていると、スティックを押している間、ゲームの画面へのタッチが届かないブラウザがある
import type { ControlItem } from "../../shared/src/controls.ts";
import {
  buttonLabel,
  buttonsAt,
  ENTER,
  FIRST_ENTER,
  knobAt,
  pickAngle,
  stickAngles,
} from "./stick";
import type { ButtonName } from "./types";

/** 画面のボタンの様子 */
export interface TouchState {
  down: Set<ButtonName>;
  /** 前のコマのあとに押されたもの。1コマより短く叩いても、押したことになるように残しておく */
  pressed: Set<ButtonName>;
}

/** ボタンの直径（スティックの直径を 120 としたとき） */
const SIZES = { space: 96, shift: 78 };

export const PAD_PLACES = ["auto", "over", "out"] as const;

/** 遊ぶ人が変えられる設定（親ページの touch.ts が覚えておく） */
export interface PadOptions {
  /** 横持ちでのボタンの置き場所。over はゲームに重ねる、out は左右の外、auto は画面の形で選ぶ */
  place: (typeof PAD_PLACES)[number];
  /** 左右と上下で役割が違う作品で、指を離すまで、先に入れた向き（左右か上下）だけにする */
  lock: boolean;
}

// --pad はスティックの直径、--reach はスティックのまわりの、さわれる幅。
// 横持ちはゲームに重ねるか左右に、縦持ちは下の、あいている所のまん中に置く
const CSS = `
body.gg-touch { --pad: clamp(104px, 34vh, 150px); --side: calc(var(--pad) + 16px); --reach: 60px; display: grid; grid-template: "left game right" 100vh / var(--side) minmax(0, 1fr) var(--side); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; background: #10142b; }
/* ボタンがなくても、親ページの「閉じる」がゲームに重ならない幅をあける */
body.gg-touch.gg-tap { --side: 56px; }
body.gg-touch #gg-root { grid-area: game; width: auto; height: auto; min-width: 0; min-height: 0; overflow: hidden; }
.gg-left, .gg-right { z-index: 1; box-sizing: border-box; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; pointer-events: none; }
.gg-left > *, .gg-right > * { pointer-events: auto; }
.gg-left { grid-area: left; }
.gg-right { grid-area: right; flex-direction: column; gap: calc(var(--pad) * .13); }
.gg-hint { grid-area: hint; display: none; margin: 12px; text-align: center; font-size: 13px; color: #b6bfcc; }
@media (orientation: landscape) {
  /* 両手で持ったときの親指に合わせて、下に寄せる */
  .gg-left, .gg-right { padding-bottom: 24px; }
  .gg-left { align-items: flex-end; }
  .gg-right { justify-content: flex-end; }
  /* さわれる幅を広げすぎると、ゲームの画面へのタッチを取ってしまう */
  body.gg-overlay { --reach: 16px; }
  body.gg-overlay #gg-root { grid-column: 1 / -1; }
  .gg-overlay .gg-left, .gg-overlay .gg-right { opacity: .6; }
}
@media (orientation: portrait) {
  body.gg-touch, body.gg-touch.gg-tap { --pad: clamp(120px, 36vw, 170px); grid-template: "game game" auto "hint hint" auto "left right" minmax(0, 1fr) / 1fr 1fr; height: 100vh; }
  body.gg-touch #gg-root { width: 100%; aspect-ratio: 16 / 9; }
  /* 片方だけなら、どちらの手でも押せるようにまん中に置く */
  .gg-one .gg-left, .gg-one .gg-right { grid-column: 1 / -1; }
  .gg-one .gg-left:empty, .gg-one .gg-right:empty { display: none; }
  .gg-hint { display: block; }
}
.gg-stick { position: relative; flex: none; width: var(--pad); height: var(--pad); touch-action: none; }
.gg-stick::before { content: ""; position: absolute; inset: calc(var(--reach) * -1); border-radius: 50%; }
.gg-stick .off { opacity: .3; }
.gg-stick svg { position: relative; display: block; width: 100%; height: 100%; }
.gg-stick .on { --ring: #ff7a3d; --groove: #a04f35; --arrow: #fff; }
.gg-knob { position: absolute; left: 34%; top: 34%; width: 32%; height: 32%; box-sizing: border-box; border: 3px solid #aab2dc; border-radius: 50%; background: #f3f5ff; }
.gg-knob.snap { border-color: #ff7a3d; transition: transform 70ms ease-out; }
.gg-knob.back { transition: transform 90ms ease-out; }
.gg-button { position: relative; flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; width: calc(var(--pad) * var(--size)); height: calc(var(--pad) * var(--size)); border: 2px solid; border-radius: 50%; color: #fff; font-weight: 700; line-height: 1.2; text-align: center; white-space: pre; touch-action: none; }
.gg-button::after { content: ""; position: absolute; inset: -8px; border-radius: 50%; }
.gg-button[data-on] { filter: brightness(1.3); transform: scale(.94); }
.gg-space { background: #d0612f; border-color: #ffd0b8; }
.gg-shift { background: #2f74d8; border-color: #bcd7ff; }
.gg-button small { font-size: calc(var(--pad) * .085); font-weight: 400; }
.gg-under { margin-top: calc(var(--pad) * -.09); max-width: 100%; font-size: 11px; line-height: 1.25; text-align: center; color: #fff; overflow-wrap: anywhere; }
`;

const div = (className: string, text = "") => {
  const node = document.createElement("div");
  node.className = className;
  node.textContent = text;
  return node;
};

/** スティックの土台（200×200）。方向ごとに、溝・ふち・矢印 */
function baseSvg(angles: number[]): string {
  const at = (r: number, angle: number) => {
    const rad = (angle * Math.PI) / 180;
    return `${(100 + r * Math.cos(rad)).toFixed(1)} ${(100 + r * Math.sin(rad)).toFixed(1)}`;
  };
  const half = Math.min(50, 180 / angles.length) - 2.5;
  const parts = angles.map(
    (a) =>
      `<g data-angle="${a}"><path d="M100 100L${at(56, a)}" stroke="var(--groove,#151a36)" stroke-width="22" stroke-linecap="round"/>` +
      `<path d="M${at(92, a - half)}A92 92 0 0 1 ${at(92, a + half)}L${at(76, a + half)}A76 76 0 0 0 ${at(76, a - half)}Z" fill="var(--ring,#3b4370)"/>` +
      `<path d="M-4-5 5 0-4 5Z" fill="var(--arrow,#a9b1da)" transform="translate(${at(84, a)}) rotate(${a})"/></g>`,
  );
  return `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="96" fill="#262c4d" stroke="#6c749f" stroke-width="2"/>${parts.join("")}</svg>`;
}

/** 指1本だけを追いかける。move は押したときと動かしたとき、end は離したときに呼ぶ */
function follow(area: HTMLElement, move: (e: PointerEvent) => void, end: () => void) {
  let finger: number | null = null;
  area.addEventListener("pointerdown", (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    area.setPointerCapture(finger);
    move(e);
  });
  area.addEventListener("pointermove", (e) => {
    if (e.pointerId === finger) move(e);
  });
  const stop = (e?: PointerEvent) => {
    if (finger === null || (e && e.pointerId !== finger)) return;
    finger = null;
    end();
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    area.addEventListener(type, stop);
  // 通知などで画面が切りかわったとき、押したままにならないように
  window.addEventListener("blur", () => stop());
  // iPhone の長押しの虫めがねやメニューを出さない
  area.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  area.addEventListener("contextmenu", (e) => e.preventDefault());
}

function addStick(area: HTMLElement, all: number[], state: TouchState, options: PadOptions) {
  const stick = div("gg-stick");
  stick.innerHTML = baseSvg(all);
  const knob = div("gg-knob");
  stick.append(knob);
  area.append(stick);

  /** 今入れる方向。片方の向きに固定している間は2つだけ */
  let angles = all;
  let current: number | null = null;
  const limit = (next: number[]) => {
    angles = next;
    for (const part of stick.querySelectorAll<SVGElement>("[data-angle]"))
      part.classList.toggle("off", !next.includes(Number(part.dataset.angle)));
  };
  const set = (angle: number | null) => {
    if (angle === current) return;
    const before = buttonsAt(current);
    const after = buttonsAt(angle);
    for (const name of before) if (!after.includes(name)) state.down.delete(name);
    for (const name of after) {
      if (before.includes(name)) continue;
      state.down.add(name);
      state.pressed.add(name);
    }
    stick.querySelector(".on")?.classList.remove("on");
    stick.querySelector(`[data-angle="${angle}"]`)?.classList.add("on");
    current = angle;
  };
  /** x と y は中心から。1 がふち */
  const put = (x: number, y: number, how: string) => {
    knob.className = `gg-knob ${how}`;
    const half = stick.offsetWidth / 2;
    knob.style.transform = `translate(${x * half}px, ${y * half}px)`;
  };
  follow(
    stick,
    (e) => {
      const box = stick.getBoundingClientRect();
      const half = box.width / 2;
      const x = (e.clientX - box.left) / half - 1;
      const y = (e.clientY - box.top) / half - 1;
      const enter = options.lock && angles.length === 4 ? FIRST_ENTER : ENTER;
      set(pickAngle(angles, x, y, current, enter));
      if (current !== null) {
        const axis = current % 180;
        if (options.lock && angles.length === 4) limit(all.filter((a) => a % 180 === axis));
        const knobPlace = knobAt(angles, current, x, y);
        put(knobPlace.x, knobPlace.y, "snap");
        return;
      }
      // 遊びの中では指についていく。遊びが広くても同じ所までにして、入ったときにカチッと動く幅を残す
      const scale = ENTER / Math.max(enter, Math.hypot(x, y));
      put(x * scale, y * scale, "");
    },
    () => {
      set(null);
      limit(all);
      put(0, 0, "back");
    },
  );
}

function addButton(area: HTMLElement, name: "space" | "shift", text: string, state: TouchState) {
  const button = div(`gg-button gg-${name}`);
  const size = SIZES[name];
  const label = buttonLabel(text, size);
  button.dataset.button = name;
  button.style.setProperty("--size", String(size / 120));
  if (label.hold) {
    const hold = document.createElement("small");
    hold.textContent = "長押し";
    button.append(hold);
  }
  area.append(button);
  const words = div(label.outside ? "gg-under" : "", label.lines.join("\n"));
  if (label.outside) area.append(words);
  else {
    words.style.fontSize = `calc(var(--pad) * ${label.size / 120})`;
    button.append(words);
  }
  follow(
    button,
    () => {
      if (state.down.has(name)) return;
      state.down.add(name);
      state.pressed.add(name);
      button.dataset.on = "";
    },
    () => {
      state.down.delete(name);
      delete button.dataset.on;
    },
  );
}

/** ボタンを左右の外に置いても、ゲームが小さくならないか。ブラウザの枠が残って、画面が横に細長いときにそうなる */
function hasRoomBeside(): boolean {
  const side = parseFloat(getComputedStyle(document.querySelector(".gg-left")!).width);
  return innerWidth - side * 2 >= (innerHeight * 16) / 9;
}

function placePad({ place }: PadOptions) {
  const over = place === "over" || (place === "auto" && !hasRoomBeside());
  document.body.classList.toggle("gg-overlay", over);
}

/** 設定のうち、見た目に関わるものを画面に当てる */
export function applyPadOptions(options: PadOptions) {
  placePad(options);
  // ゲームの画面の大きさを合わせ直させる
  window.dispatchEvent(new Event("resize"));
}

/** root（ゲームの画面）のまわりに、作品が使う操作だけを置く。options は、あとから中身を変えてもよい */
export function createTouchPad(
  root: HTMLElement,
  items: ControlItem[],
  state: TouchState,
  options: PadOptions,
) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  const left = div("gg-left");
  const right = div("gg-right");
  const angles = stickAngles(items);
  if (angles.length) addStick(left, angles, state, options);
  // シフトが上、スペースが下。どの作品でも同じ場所に出す
  for (const name of ["shift", "space"] as const) {
    const item = items.find(({ icon }) => icon === name);
    if (item) addButton(right, name, item.text, state);
  }
  document.body.classList.add("gg-touch");
  document.body.classList.toggle("gg-tap", !left.hasChildNodes() && !right.hasChildNodes());
  document.body.classList.toggle("gg-one", left.hasChildNodes() !== right.hasChildNodes());
  root.after(div("gg-hint", "スマホを横にすると、大きく遊べます"), left, right);
  // 向きを変えたときや、ブラウザの枠が出たり消えたりしたとき
  window.addEventListener("resize", () => placePad(options));
  applyPadOptions(options);
}
