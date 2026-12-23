// 右側の「サムネイル」: 絵と、タイトル画面の名前・説明。ここで変えても、ゲームの動きは変わらない
import type { CSSProperties } from "react";

import { keyLabels, readMeta } from "../../packages/shared/src/index.ts";
import { CoverArea } from "./CoverArea.tsx";
import { readPasted } from "./paste.ts";
import { formValues, setFormValues, THUMB_FORM } from "./prompt-form.ts";
import { buildThumbPrompt } from "./prompts.ts";
import { useStudio } from "./state.ts";
import { editThumb, pasteThumb, undoThumb } from "./thumb.ts";
import { Tip } from "./Tip.tsx";
import { copyText } from "./ui.js";
import { useCommit } from "./use-commit.ts";

export function ThumbTab({ play }: { play: () => void }) {
  const code = useStudio((s) => s.draft.code);
  const image = useStudio((s) => s.draft.cover?.image);
  const meta = readMeta(code);
  const title = useCommit(meta.title, (text) => editThumb({ title: text }));
  const how = useCommit(meta.howToPlay, (text) => editThumb({ howToPlay: text }));
  if (!code.trim())
    return (
      <p className="note" id="thumb-empty">
        コードを貼ると、ここでサムネイル・名前・説明を変えられます。
      </p>
    );
  return (
    <>
      <Preview meta={meta} title={title.value} how={how.value} image={image} />
      <CoverArea play={play} />
      <div className="form-grid" id="thumb-form">
        <label htmlFor="game-title">ゲーム名</label>
        <input id="game-title" autoComplete="off" {...title} />
        <label htmlFor="game-how">説明</label>
        <textarea
          id="game-how"
          rows={2}
          placeholder="例: ← → で動かして、落ちてくる魚を集めよう"
          {...how}
        />
      </div>
      <AskAi code={code} />
    </>
  );
}

/** タイトル画面の見本（入力中の名前と説明も、すぐに映る） */
function Preview(props: {
  meta: ReturnType<typeof readMeta>;
  title: string;
  how: string;
  image?: string;
}) {
  const { meta, title, how, image } = props;
  // エンジンの clampTimeLimit と同じ
  const limit = Math.max(5, Math.min(90, Math.round(meta.timeLimit ?? 30)));
  return (
    <div
      className={image ? "thumb-preview has-cover" : "thumb-preview"}
      id="thumb-preview"
      role="img"
      aria-label="タイトル画面の見本"
      style={{ "--cover": image ? `url("${image}")` : "none" } as CSSProperties}
    >
      <span className="thumb-title" id="thumb-show-title">
        {title}
      </span>
      <span className="thumb-author" id="thumb-show-author">
        作: {meta.author}
      </span>
      <span className="thumb-how" id="thumb-show-how">
        {how}
      </span>
      <span className="thumb-keys" id="thumb-show-keys">
        {keyLabels(meta.controls).map((label) => (
          <kbd key={label}>{label}</kbd>
        ))}
      </span>
      <span className="thumb-time" id="thumb-show-time">
        制限時間 {limit}秒
      </span>
      <span className="thumb-start">スペース / クリック でスタート</span>
    </div>
  );
}

function AskAi({ code }: { code: string }) {
  const wish = useStudio((s) => formValues(THUMB_FORM, s).wish ?? "");
  const canUndo = useStudio((s) => Boolean(s.thumbUndo));
  return (
    <section className="thumb-ai" id="thumb-ai">
      <div className="head">
        <h3>AIに直してもらう</h3>
        <Tip>
          どのチャットに送ってもかまいません（今のコードも一緒に送ります）。ここで変わるのは、名前・説明だけです。ゲームのコードは変わりません。
        </Tip>
      </div>
      <div className="field">
        <label htmlFor="thumb-wish">どう直したい？（なくてもよい）</label>
        <textarea
          id="thumb-wish"
          rows={2}
          placeholder="例: 説明を、小学生にも分かるようにして"
          value={wish}
          onChange={(e) => setFormValues(THUMB_FORM, { wish: e.target.value })}
        />
      </div>
      <div className="row">
        <button
          type="button"
          className="primary"
          id="thumb-copy"
          onClick={() => copyText(buildThumbPrompt(code, wish), "prompt")}
        >
          修正依頼をコピー
        </button>
        <button type="button" id="thumb-paste" onClick={() => readPasted(pasteThumb)}>
          📋 AIの答えを貼り付ける
        </button>
      </div>
      {canUndo && (
        <div className="row" id="thumb-undo-row">
          <button type="button" id="thumb-undo" onClick={undoThumb}>
            貼り付ける前に戻す
          </button>
        </div>
      )}
    </section>
  );
}
