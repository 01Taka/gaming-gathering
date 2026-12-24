// 「📋 貼り付けて実行」
import { dropSetup, parseRequest, parseSetup, readMeta } from "../../packages/shared/src/index.ts";
import { stopShooting } from "./cover.ts";
import { runGame, showRequest } from "./game.ts";
import { madeByStudio, warnPasteMistake } from "./paste.ts";
import { placePastedCode } from "./place-code.ts";
import { openPlayer } from "./player.ts";
import { clearSentForm, currentPurpose, selectPurpose } from "./prompt-form.ts";
import { getStudio, setStudio } from "./state.ts";
import { toast } from "./ui.ts";
import { showTab, showView } from "./views.ts";

export async function pasteAndRun(text: string) {
  setStudio({ playSeq: null }); // 貼り付けたら最新の版を遊ぶ
  if (!(await takePasted(text))) return;
  stopShooting();
  showView("game");
  runGame();
  openPlayer();
}

/** ChatGPT の答えを丸ごと貼ったときは、```js … ``` の中だけを取り出す */
function extractCode(text: string): string {
  const blocks = [...text.matchAll(/```[a-zA-Z]*\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  // コードブロックがいくつかあれば、ゲームのコードが入っているもの
  return (
    (blocks.find((b) => /GG\s*\.\s*defineGame/.test(b)) ?? blocks[0] ?? text).replace(/\s+$/, "") +
    "\n"
  );
}

/**
 * 「貼り付けて実行」で、明らかに AI の答えではないものを貼ろうとしていないか調べる。
 * 取り違えていそうなら、部員に見せる文章を返す
 */
function pasteMistake(text: string, { needCode = true } = {}): string | null {
  const kind = madeByStudio(text);
  const howTo =
    "ChatGPT の答えのコードの右上にある「コピー」ボタンを押してから、もう一度「📋 貼り付けて実行」を押してください。";
  if (kind === "prompt" || kind === "error")
    return [
      "今コピーされているのは、制作ページで作った「AI に送る文章」です。",
      "先に ChatGPT に貼り付けて送り、返ってきた答えのコードをコピーするのを忘れていませんか？",
      "",
      howTo,
    ].join("\n");
  if (kind === "request")
    return [
      "今コピーされているのは、部員に送る「できないこと」の相談文です。",
      "AI の答えのコードをコピーするのを忘れていませんか？",
      "",
      howTo,
    ].join("\n");
  if (needCode && !/GG\s*\.\s*defineGame/.test(extractCode(text)))
    return [
      kind === "asset"
        ? "今コピーされているのは、素材を使うためのコードの一部です。"
        : "今コピーされているものは、ゲームのコード（GG.defineGame）ではないようです。",
      "AI の答えのコードをコピーするのを忘れていませんか？",
      "",
      howTo,
      "（自分でコードを書き換えたいときは「コード」画面で直接書いてください）",
    ].join("\n");
  return null;
}

/** 貼り付けた文章を見分けて、コードなら作品に入れる。入れたら true（そのあと実行する） */
async function takePasted(text: string): Promise<boolean> {
  const { draft, pendingId } = getStudio();
  // 自分で作った文章（説明書には #GG-REQUEST の書き方も入っている）を先に見分ける
  const own = pasteMistake(text, { needCode: false });
  if (own) {
    await warnPasteMistake(own);
    return false;
  }
  const req = parseRequest(text);
  if (req) {
    showRequest(req);
    return false;
  }
  if (parseSetup(text) && !/GG\s*\.\s*defineGame/.test(text)) {
    await warnPasteMistake(
      "これは、サムネイル（名前・説明）の答えです。\n右側の「サムネイル」のタブにある「📋 AIの答えを貼り付ける」を押してください。",
    );
    if (draft.code.trim()) showView("thumb");
    return false;
  }
  const mistake = pasteMistake(text);
  if (mistake) {
    await warnPasteMistake(mistake);
    return false;
  }
  setStudio({ request: null });
  const code = extractCode(text);
  // ほかの作品を開いたまま、「新しく作る」の答えを貼ることもある
  const forNew = !draft.code.trim() || readMeta(code).id === pendingId;
  // 「新しく作る」で作ったコードをはじめて貼ったら、次は効果音などを入れることが多いので「素材に関する依頼」を開く
  const first = currentPurpose().id === "new";
  const placed = await placePastedCode(dropSetup(code), parseSetup(text) ?? {});
  if (!placed) return false;
  clearSentForm({ key: draft.key, created: forNew && getStudio().draft.key !== draft.key });
  if (first) {
    selectPurpose("assets");
    showTab("prompt");
    toast("動いたら、次は「素材に関する依頼」で効果音を入れてみましょう");
  }
  return true;
}
