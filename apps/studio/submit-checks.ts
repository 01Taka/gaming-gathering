// 提出の前の確認（「保存・提出」に並べる項目）
import {
  controlsProblem,
  formatSize,
  GAME_ID_RE,
  LIMITS,
  readMeta,
  workFolderName,
} from "../../packages/shared/src/index.ts";
import { assetChecks } from "./asset-state.ts";
import type { Project } from "./db.ts";
import { hasMemberId } from "./identity.ts";
import { getStudio } from "./state.ts";

/** ok: 機械が確かめた / warn: 提出はできるが、人に見てほしい / ng: 直さないと提出できない */
export type Check = { state: "ok" | "warn" | "ng"; text: string };

/** 提出するフォルダ・ZIP の名前（ID-安全な名前） */
export const folderNameOf = ({ gameId, code }: Pick<Project, "gameId" | "code">) =>
  workFolderName(gameId, readMeta(code).slug);

export function submitChecks({ draft, lastRun } = getStudio()): Check[] {
  const { code, gameId, memberId, cover, coverAuto } = draft;
  const meta = readMeta(code);
  const items: Check[] = [];
  const add = (state: Check["state"], text: string) => items.push({ state, text });

  if (!code.trim()) add("ng", "コードがありません");
  else if (!/GG\s*\.\s*defineGame\s*\(/.test(code))
    add("ng", "コードに GG.defineGame( がありません");
  else add("ok", "コードの形");

  if (lastRun === "ok") add("ok", "エラーなしで動いた");
  else if (lastRun === "error") add("ng", "最後の実行でエラーが出ています");
  else add("warn", "変更してからまだ実行していません（提出前に一度遊んでみてください）");

  if (cover) add("ok", "サムネイル");
  else if (code.trim())
    add(
      "ng",
      coverAuto
        ? "サムネイルがありません（作品を一度遊ぶと、自動でできます）"
        : "サムネイルがありません（「サムネイル」のタブで「自動で撮る」をオンにして、一度遊んでください）",
    );

  if (!hasMemberId(memberId)) add("ng", "学籍番号を入れてください（右上のボタンから）");
  else if (meta.author && meta.author !== memberId)
    add(
      "warn",
      `コードの作者（${meta.author}）がメンバーID（${memberId}）と違います（提出するときに、このメンバーIDに直します）`,
    );
  else add("ok", "メンバーID");

  const problem = code.trim() ? controlsProblem(meta.controls) : "";
  if (problem) add("ng", problem);

  // 説明の中身は、使う操作と並べてカードに出す（Checks.tsx）
  if (code.trim() && !meta.description.trim())
    add("warn", "説明が空です（「サムネイル」のタブで書けます）");

  if (!GAME_ID_RE.test(gameId))
    add("ng", "作品ID がありません（コードを貼り付けて実行してください）");
  else add("ok", "作品ID");

  // オリジナル素材は提出に入らない。代わりが初期値のままのものは1つずつ知らせる
  items.push(...assetChecks());
  if (code.length > LIMITS.code) add("ng", `コードが大きすぎます（${formatSize(code.length)}）`);
  else add("ok", `コードの大きさ（${formatSize(code.length)}）`);
  return items;
}

/** 直さないと提出できないところ */
export const blockers = () =>
  submitChecks()
    .filter((i) => i.state === "ng")
    .map((i) => i.text);
