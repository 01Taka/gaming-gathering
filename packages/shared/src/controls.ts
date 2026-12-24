// 作品が使う操作（game.js の controls）の決まり。エンジン・制作ページ・サイトで共通

/** game.js の controls。使う操作だけを書き、値はその操作で何をするかの短い説明 */
export type Controls = {
  space?: string;
  shift?: string;
  /** 文字なら上下左右をまとめて1つの説明、{ } なら左右と上下を別々に説明する */
  move?: string | { horizontal?: string; vertical?: string };
  /** 押している間ずっと続くこと（長押し・押したまま動かす） */
  drag?: string;
  /** 押した瞬間に1回だけ起きること */
  click?: string;
};

/** 効く・効かないを決める単位 */
export type ControlInput = "horizontal" | "vertical" | "space" | "shift" | "drag" | "click";

/** 画面に出す1つの操作。アイコン1つと説明1つ。move は上下左右をまとめたもの */
export type ControlIcon = "move" | ControlInput;
export type ControlItem = { icon: ControlIcon; text: string };

export const CONTROL_NAMES: Record<ControlIcon, string> = {
  move: "矢印・WASD",
  horizontal: "左右",
  vertical: "上下",
  space: "スペース",
  shift: "シフト",
  drag: "ドラッグ（長押し）",
  click: "クリック",
};

/** 作品を選ぶときの、操作の大まかな種類。mouse はタッチもふくむ */
export type ControlKind = "move" | "space" | "shift" | "mouse";
export const CONTROL_KINDS: Record<ControlKind, string> = {
  move: "移動（矢印・WASD）",
  space: "スペース",
  shift: "シフト",
  mouse: "マウス・タッチ",
};

const KEYS = ["move", "space", "shift", "drag", "click"] as const;
const MOVE_KEYS = ["horizontal", "vertical"] as const;
const FORM =
  '使う操作だけを controls: { move: "移動", space: "ジャンプ" } の形で書いてください。書けるのは move / space / shift / drag / click で、move は { horizontal: "左右の説明", vertical: "上下の説明" } とも書けます（使うほうだけでよい）';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

/** controls の書き方のまちがい。正しければ "" */
export function controlsProblem(controls: unknown): string {
  const bad = (what: string) => `controls（使う操作）${what}。${FORM}`;
  if (controls === undefined || controls === null) return bad("がないか、読み取れません");
  if (!isObject(controls)) return bad(`の ${JSON.stringify(controls)} は使えません`);
  if (!Object.keys(controls).length) return bad("が空です");
  for (const [key, value] of Object.entries(controls)) {
    if (!KEYS.some((k) => k === key)) return bad(`の ${key} は使えません`);
    if (key !== "move" || !isObject(value)) {
      if (!isText(value)) return bad(`の ${key} に説明がありません`);
      continue;
    }
    if (!Object.keys(value).length) return bad("の move が空です");
    for (const [side, text] of Object.entries(value)) {
      if (!MOVE_KEYS.some((k) => k === side)) return bad(`の move の ${side} は使えません`);
      if (!isText(text)) return bad(`の move の ${side} に説明がありません`);
    }
  }
  return "";
}

/** 画面に出す操作と説明（出す順）。書き方がまちがっているときは空 */
export function controlItems(controls: unknown): ControlItem[] {
  if (controlsProblem(controls)) return [];
  const all = controls as Controls;
  return KEYS.flatMap((key): ControlItem[] => {
    const value = all[key];
    if (value === undefined) return [];
    if (typeof value === "string") return [{ icon: key, text: value.trim() }];
    return MOVE_KEYS.flatMap((side) => {
      const text = value[side];
      return text === undefined ? [] : [{ icon: side, text: text.trim() }];
    });
  });
}

/** 作品で効く操作 */
export function controlInputs(controls: unknown): ReadonlySet<ControlInput> {
  return new Set(
    controlItems(controls).flatMap(({ icon }) => (icon === "move" ? [...MOVE_KEYS] : [icon])),
  );
}

const KIND_OF: Record<ControlIcon, ControlKind> = {
  move: "move",
  horizontal: "move",
  vertical: "move",
  space: "space",
  shift: "shift",
  drag: "mouse",
  click: "mouse",
};

/** 作品が使う操作の、大まかな種類 */
export function controlKinds(controls: unknown): ControlKind[] {
  return [...new Set(controlItems(controls).map(({ icon }) => KIND_OF[icon]))];
}

/** 操作と説明を文にする（例「左右: 移動、スペース: ジャンプ」） */
export const itemsText = (items: readonly ControlItem[]) =>
  items.map(({ icon, text }) => `${CONTROL_NAMES[icon]}: ${text}`).join("、");

export const controlsText = (controls: unknown) => itemsText(controlItems(controls));
