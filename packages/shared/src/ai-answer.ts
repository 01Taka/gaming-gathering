// AI の答えに入っている目印（#GG-SETUP・#GG-REQUEST・#GG-NOTES）を読み取る
import { CONTROL_NAMES, type ControlIcon } from "./controls.ts";
import { NOTES_RE } from "./game-code.ts";

type SetupKey = "title" | "slug" | "description" | ControlIcon;
const isSetupKey = (key: string): key is SetupKey =>
  ["title", "slug", "description"].includes(key) || Object.hasOwn(CONTROL_NAMES, key);

/** AI が書いた #GG-SETUP（名前・説明・操作の説明）を読み取る。目印がなければ null。書いていない項目は入れない */
export function parseSetup(text: unknown): Partial<Record<SetupKey, string>> | null {
  const m = /#GG-SETUP[^\n]*\n([\s\S]*?)(?:\*\/|```|$)/.exec(String(text ?? ""));
  if (!m) return null;
  const out: Partial<Record<SetupKey, string>> = {};
  for (const raw of m[1].split("\n")) {
    const kv = /^[\s*・-]*([A-Za-z]+)\s*[:：]\s*(.*)$/.exec(raw);
    if (!kv || !isSetupKey(kv[1])) continue;
    const value = kv[2]
      .trim()
      .replace(/^(["'「])(.*)(["'」]),?$/, "$2")
      .trim();
    if (!value) continue;
    out[kv[1]] = value;
  }
  return out;
}

/** コードから #GG-SETUP のコメントを外す（中身は作品の情報に入れるので、もう要らない） */
export function dropSetup(code: unknown): string {
  return String(code ?? "").replace(/\/\*\s*#GG-SETUP[\s\S]*?\*\/[ \t]*\n?/g, "");
}

/** AI が「できない」と答えたとき（#GG-REQUEST で始まるブロック）を読み取る */
export function parseRequest(
  text: string,
): { student: string; developer: string; summary: string; raw: string } | null {
  const start = text.indexOf("#GG-REQUEST");
  if (start < 0) return null;
  let raw = text.slice(start);
  const fence = raw.indexOf("```");
  if (fence >= 0) raw = raw.slice(0, fence);
  raw = raw.trim();
  const body = raw.replace(/^#GG-REQUEST\s*/, "");
  const devAt = body.indexOf("【開発者向け】");
  const studentPart = devAt >= 0 ? body.slice(0, devAt) : body;
  const student = studentPart.replace(/^【生徒向け】\s*/, "").trim();
  const developer = devAt >= 0 ? body.slice(devAt + "【開発者向け】".length).trim() : "";
  const m = /できないこと[:：]\s*(.+)/.exec(student);
  const summary = (m ? m[1] : student.split("\n")[0] || "").trim().slice(0, 60);
  return { student, developer, summary, raw };
}

const NONE_RE = /^(なし|特になし|ない|無し|-|ー|none)[。.]?$/i;

export type Notes = {
  /** 元にした版の ver */
  prev: number | null;
  changes: string[];
  bugfixes: string[];
  bugfix: string;
  /** バグを直した元の版（＝ prev。バグ修正がなければ null） */
  bugfixOf: number | null;
  ideas: string[];
  /** AI から作っている人へ（自分で決めたこと・確かめてほしいことなど）。メッセージ欄にログとして出す */
  messages: string[];
};

/**
 * game.js の先頭にある AI のメモを読み取る。
 *
 * /* #GG-NOTES
 * メッセージ:
 * - 敵の速さは決まっていなかったので、だんだん速くなるようにしました
 * 変更点:
 * - 敵の弾を小さくした
 * バグ修正:
 * - 敵に当たっても体力が減らなかったのを直した
 * 改善案:
 * - 妥協した点: … / ほしい機能: …
 * *\/
 *
 * どの版をもとにしたかは AI に書かせず、制作ページが覚えている元の版を prev で渡す。
 */
export function parseNotes(code: unknown, prev: number | null = null): Notes | null {
  const m = NOTES_RE.exec(String(code ?? ""));
  if (!m) return null;
  const sections: Record<string, string[]> = {
    メッセージ: [],
    変更点: [],
    バグ修正: [],
    改善案: [],
  };
  let current: string[] | null = null;
  for (const rawLine of m[1].split("\n")) {
    const line = rawLine.replace(/^\s*\*?\s?/, "").trimEnd();
    const head = /^(メッセージ|変更点|バグ修正|改善案)\s*[:：]\s*(.*)$/.exec(line.trim());
    if (head) {
      current = sections[head[1]];
      if (head[2].trim()) current.push(head[2].trim());
      continue;
    }
    if (!current || !line.trim()) continue;
    const item = /^\s*[-・*]\s*(.*)$/.exec(line);
    if (item) current.push(item[1].trim());
    else if (current.length) current[current.length - 1] += "\n" + line.trim();
    else current.push(line.trim());
  }
  const clean = (list: string[]) => list.filter((t) => t && !NONE_RE.test(t.trim()));
  const bugfixes = clean(sections.バグ修正);
  return {
    prev,
    changes: clean(sections.変更点),
    bugfixes,
    bugfix: bugfixes.join("、"),
    bugfixOf: bugfixes.length ? prev : null,
    ideas: clean(sections.改善案),
    messages: clean(sections.メッセージ),
  };
}
