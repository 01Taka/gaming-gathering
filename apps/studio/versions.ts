// 作品の版（これまでに貼ったコード）を記録して、読むところ
import {
  CONTROL_NAMES,
  hideMeta,
  parseNotes,
  parseRequest,
  readMeta,
  setControlTexts,
  setMetaFields,
} from "../../packages/shared/src/index.ts";
import { addHistory, askPersist, type HistoryItem, listHistory, putHistory } from "./db.ts";
import { sendFeedback } from "./feedback.ts";
import { parses } from "./parses.ts";
import { editDraft, getStudio, setStudio } from "./state.ts";

/** 開いている作品の版を読み直す */
export async function reloadVersions() {
  const { key } = getStudio().draft;
  const versions = await listHistory(key).catch(() => []);
  const { draft, playSeq } = getStudio();
  if (draft.key !== key) return; // 待っているあいだに、ほかの作品を開いた
  const playing = versions.find((h) => h.seq === playSeq && h.code !== draft.code);
  setStudio({ versions, playSeq: playing?.seq ?? null });
}

/** 今のコードを版として残す。名前・説明などだけを直したときは、同じ版の記録を書き換える（版は増やさない） */
export async function rememberVersion() {
  const { draft, versions } = getStudio();
  const { code } = draft;
  const { ver, title } = readMeta(code);
  if (!code.trim() || parseRequest(code)) return;
  // どの版をもとにしたかは制作ページが覚えている（AI には書かせない）
  const notes = parseNotes(code, draft.basedOn?.ver === ver ? draft.basedOn.prev : null);
  try {
    const same = versions.find(
      (h) => h.ver !== null && h.ver === ver && sameExceptNames(h.code, code),
    );
    let changed = same?.code !== code;
    if (same && changed) await putHistory({ ...same, title, code });
    else if (!same) {
      const engine = window.GG_SITE?.engineVersion ?? "";
      changed = await addHistory({ gameId: draft.key, ver, title, code, notes, engine });
    }
    if (changed) {
      await reloadVersions();
      askPersist();
      // 新しい版のメッセージが来たら、タブに印を付ける（画面は切り替えない）。名前などを直しただけなら付けない
      if (!same && notes?.messages.length && getStudio().view !== "message")
        setStudio({ unread: true });
    }
    sendFeedback((notes?.ideas ?? []).map((text) => ({ kind: "idea", text, ver })));
  } catch (err) {
    console.error(err);
  }
}

/** 作品ID・名前・説明・操作の説明など、画面で変えられる項目だけが違う（中身は同じ版） */
export function sameExceptNames(a: string, b: string): boolean {
  const noText = Object.fromEntries(Object.keys(CONTROL_NAMES).map((icon) => [icon, ""]));
  const blank = (code: string) =>
    hideMeta(setControlTexts(setMetaFields(code, { gameId: "" }), noText));
  return blank(a) === blank(b);
}

/** 画面で直した名前・説明などを、コードに書き戻す（版は増やさない） */
export function editNames(fields: Parameters<typeof setMetaFields>[1]) {
  const { code } = getStudio().draft;
  if (code.trim()) editSameVersion(setMetaFields(code, fields));
}

/** 名前や操作の説明だけを直したコードを入れる（版は増やさない） */
export function editSameVersion(next: string) {
  if (next === getStudio().draft.code) return;
  editDraft({ code: next });
  rememberVersion();
}

/** 日時の短い書き方（例 12/23 14:05） */
export const shortTime = (at: number) =>
  new Date(at).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** 試しに遊んでいる古い版（最新を遊んでいるなら undefined） */
export function playingVersion({ versions, playSeq } = getStudio()): HistoryItem | undefined {
  return playSeq === null ? undefined : versions.find((h) => h.seq === playSeq);
}

/** 文法エラーがあって動かない版の印 */
export const ERROR_MARK = "❌ エラー";

/** 後の版のメモに「この ver のバグを直した」と書かれていれば、その修正の内容を返す */
export function brokenVersion(h: HistoryItem, versions = getStudio().versions): string {
  if (h.ver === null) return "";
  const { ver } = h;
  const fix = versions.find(
    (o) => o !== h && o.notes?.bugfixOf === ver && (o.ver === null || o.ver > ver),
  );
  if (!fix) return "";
  const what = fix.notes?.bugfix;
  return `ver ${fix.ver ?? "?"} で直したバグ${what ? `: ${what}` : ""}`;
}

/** 版の一覧に出す、変えたことの長さ */
const CHANGE_MAX = 20;

/** その版で変えたことの1つ目を、短くしたもの。メモがなければ "" */
function firstChange({ notes }: HistoryItem): string {
  const text = notes?.changes[0] ?? notes?.bugfixes[0] ?? "";
  const chars = [
    ...text
      .split("\n")[0]
      .replace(/（意図[:：].*$/, "")
      .trim(),
  ];
  return chars.length > CHANGE_MAX ? `${chars.slice(0, CHANGE_MAX).join("")}…` : chars.join("");
}

/** 版の一覧に出す名前（❌ 文法エラー・⚠ バグあり・🔧 バグを直した版の印つき） */
export function versionLabel(h: HistoryItem, versions = getStudio().versions): string {
  const fixed = (h.notes?.bugfixOf ?? null) !== null;
  const mark = !parses(h.code)
    ? `${ERROR_MARK}　`
    : brokenVersion(h, versions)
      ? "⚠ バグあり　"
      : fixed
        ? "🔧 "
        : "";
  const ver = h.ver !== null ? `ver ${h.ver}` : "ver なし";
  return `${mark}${ver}　${firstChange(h) || h.title || ""}（${shortTime(h.savedAt)}）`;
}

/** いちばん大きい ver + 1（前の版に戻って作るときも、ver が重ならないように） */
export function nextVer(): number {
  const { versions, draft } = getStudio();
  const vers = [readMeta(draft.code).ver, ...versions.map((h) => h.ver)];
  return Math.max(0, ...vers.filter((v) => v !== null)) + 1;
}
