// 操作の説明（game.js の controls の言葉）を直したときの覚え書き。
// 直した言葉は game.js にそのまま書く。次に AI が書いてきた言葉と比べて、自分の言葉を残すか、AI の言葉に替えるかを決める
import {
  CONTROL_NAMES,
  type ControlIcon,
  controlItems,
  controlsProblem,
  readMeta,
  setControlTexts,
} from "../../packages/shared/src/index.ts";

type Saved = {
  /** AI が最後に書いた言葉 */
  ai: string;
  /** AI の答えでは変えない */
  locked: boolean;
  /** 今のコードにその操作がないあいだの、自分の言葉 */
  gone?: string;
};

/** 直したかロックした操作だけが入る。ない操作は、AI の言葉のまま */
export type ControlTexts = Partial<Record<ControlIcon, Saved>>;
/** 操作ごとの説明 */
export type Texts = Partial<Record<ControlIcon, string>>;

const ICONS = Object.keys(CONTROL_NAMES) as ControlIcon[];

/** コードに書いてある、操作ごとの説明 */
export const textsIn = (code: string): Texts =>
  Object.fromEntries(controlItems(readMeta(code).controls).map(({ icon, text }) => [icon, text]));

/** 書き出した ZIP から読む。使えない値は捨てる */
export function readControlTexts(value: unknown): ControlTexts {
  const out: ControlTexts = {};
  for (const icon of ICONS) {
    const saved = Object(Object(value)[icon]);
    if (typeof saved.ai !== "string") continue;
    out[icon] = { ai: saved.ai, locked: saved.locked === true };
    if (typeof saved.gone === "string") out[icon].gone = saved.gone;
  }
  return out;
}

/** AI の言葉のままでロックもしていないなら、覚えなくてよい */
function remember(saved: ControlTexts, icon: ControlIcon, text: string, next: Saved): ControlTexts {
  const { [icon]: _, ...others } = saved;
  return next.locked || next.ai !== text ? { ...others, [icon]: next } : others;
}

/** 自分で直したあとの覚え書き。texts は直した操作だけ */
export function noteEdits(saved: ControlTexts, code: string, texts: Texts): ControlTexts {
  const now = textsIn(code);
  for (const icon of ICONS) {
    const text = texts[icon];
    const before = now[icon];
    if (text === undefined || before === undefined) continue;
    const { ai, locked } = saved[icon] ?? { ai: before, locked: false };
    saved = remember(saved, icon, text, { ai, locked });
  }
  return saved;
}

/** ロックする・外す */
export function setLock(
  saved: ControlTexts,
  code: string,
  icon: ControlIcon,
  locked: boolean,
): ControlTexts {
  const text = textsIn(code)[icon];
  if (text === undefined) return saved;
  return remember(saved, icon, text, { ai: saved[icon]?.ai ?? text, locked });
}

/**
 * 貼り付けたコードの操作の説明を、今のコード（before）で直した言葉と合わせる。
 * AI が前と同じ言葉を書いてきたら自分の言葉を残し、違う言葉なら、ロックしていない操作は AI の言葉に替える
 */
export function mergeControlTexts(
  code: string,
  before: string,
  saved: ControlTexts,
): { code: string; controlTexts: ControlTexts; notices: string[] } {
  const mine = textsIn(before);
  const pasted = textsIn(code);
  // 書き方がまちがっているコードでは、操作がなくなったのかが分からない。直ったコードが来るまで、全部覚えておく
  const broken = controlsProblem(readMeta(code).controls) !== "";
  const texts: Texts = {};
  const notices: string[] = [];
  let next: ControlTexts = {};
  for (const icon of ICONS) {
    const old = saved[icon];
    const text = mine[icon] ?? old?.gone;
    const ai = pasted[icon];
    if (text === undefined || !old) continue; // 直していない操作は、AI の言葉のまま
    if (ai === undefined) {
      if (old.locked || broken) next = { ...next, [icon]: { ...old, gone: text } };
      continue;
    }
    const isNew = ai !== old.ai && ai !== text;
    const name = CONTROL_NAMES[icon];
    if (isNew && !old.locked) {
      notices.push(`${name}の説明を、AI が書いた「${ai}」に変えました（前は「${text}」）`);
      continue;
    }
    if (isNew)
      notices.push(
        `${name}の説明は、ロックしているので「${text}」のままにしました（AI は「${ai}」と書いています）`,
      );
    texts[icon] = text;
    next = remember(next, icon, text, { ai, locked: old.locked });
  }
  return { code: setControlTexts(code, texts), controlTexts: next, notices };
}
