// 右側の「サムネイル」: 絵と、タイトル画面の名前・説明。ここで変えても、ゲームの動きは変わらない
import { keyLabels, readMeta } from "../../packages/shared/src/index.ts";
import { CoverArea } from "./CoverArea.tsx";
import { Box, Button, cx, Heading } from "./kit.tsx";
import { readPasted } from "./paste.ts";
import { formValues, setFormValues, THUMB_FORM } from "./prompt-form.ts";
import { buildThumbPrompt } from "./prompts.ts";
import { useStudio } from "./state.ts";
import { editThumb, pasteThumb, undoThumb } from "./thumb.ts";
import { Tip } from "./Tip.tsx";
import { copyText } from "./ui.ts";
import { useCommit } from "./use-commit.ts";

export function ThumbTab() {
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
    <div className="flex flex-col gap-5">
      <CoverArea />
      <section className="flex flex-col gap-2.5">
        <Heading title="タイトル画面" />
        <div className="flex flex-wrap gap-4">
          <Preview meta={meta} title={title.value} how={how.value} image={image} />
          <div className="flex min-w-55 flex-1 flex-col gap-1" id="thumb-form">
            <label className="font-bold" htmlFor="game-title">
              ゲーム名
            </label>
            <input id="game-title" autoComplete="off" {...title} />
            <label className="mt-1.5 font-bold" htmlFor="game-how">
              説明
            </label>
            <textarea
              id="game-how"
              rows={3}
              placeholder="例: ← → で動かして、落ちてくる魚を集めよう"
              {...how}
            />
          </div>
        </div>
        <AskAi code={code} />
      </section>
    </div>
  );
}

/** 見本の中の1行。場所と大きさは、エンジンの 1280×720 の画面と同じ割合 */
const LINE =
  "absolute left-[6.25%] w-[87.5%] -translate-y-1/2 leading-tight wrap-anywhere whitespace-pre-wrap [text-shadow:0_0_0.12em_#000]";

/** エンジンの titleBackground と同じ色と暗さ */
const COVER_SHADE = "linear-gradient(rgb(8 16 30 / 62%), rgb(8 16 30 / 62%))";
const NO_COVER = "linear-gradient(var(--cover-top), var(--cover-bottom))";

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
      className="@container relative aspect-video w-80 max-w-full flex-none overflow-hidden rounded-lg bg-cover bg-center text-center font-bold text-white"
      id="thumb-preview"
      role="img"
      aria-label="タイトル画面の見本"
      style={{ backgroundImage: image ? `${COVER_SHADE}, url("${image}")` : NO_COVER }}
    >
      <span className={cx(LINE, "top-[28.5%] font-heading text-[5.63cqw]")} id="thumb-show-title">
        {title}
      </span>
      <span
        className={cx(LINE, "top-[40.3%] text-[2.34cqw] text-[#b0bec5]")}
        id="thumb-show-author"
      >
        作: {meta.author}
      </span>
      <span className={cx(LINE, "top-[55.6%] text-[2.66cqw] text-[#e0f7fa]")} id="thumb-show-how">
        {how}
      </span>
      <span
        className={cx(LINE, "top-[72.2%] flex justify-center gap-[0.94cqw] text-[2.03cqw]")}
        id="thumb-show-keys"
      >
        {keyLabels(meta.controls).map((label) => (
          <kbd
            key={label}
            className="min-w-[3.9cqw] rounded-[0.78cqw] bg-white px-[1.25cqw] font-sans leading-[3.9cqw] text-[#0d1b2a] shadow-[0_0.47cqw_0_#90a4ae] [text-shadow:none]"
          >
            {label}
          </kbd>
        ))}
      </span>
      <span className={cx(LINE, "top-[82.2%] text-[2.19cqw] text-[#b0bec5]")} id="thumb-show-time">
        制限時間 {limit}秒
      </span>
      <span className={cx(LINE, "top-[90.3%] text-[2.34cqw] text-star")}>
        スペース / クリック でスタート
      </span>
    </div>
  );
}

function AskAi({ code }: { code: string }) {
  const wish = useStudio((s) => formValues(THUMB_FORM, s).wish ?? "");
  const canUndo = useStudio((s) => Boolean(s.thumbUndo));
  return (
    <Box className="flex flex-col gap-2.5" id="thumb-ai">
      <div className="row">
        <h3>AIに直してもらう</h3>
        <Tip>
          どのチャットに送ってもかまいません（今のコードも一緒に送ります）。ここで変わるのは、名前・説明だけです。ゲームのコードは変わりません。
        </Tip>
      </div>
      <div className="flex flex-col gap-1">
        <label className="font-bold" htmlFor="thumb-wish">
          どう直したい？（なくてもよい）
        </label>
        <textarea
          id="thumb-wish"
          rows={2}
          placeholder="例: 説明を、小学生にも分かるようにして"
          value={wish}
          onChange={(e) => setFormValues(THUMB_FORM, { wish: e.target.value })}
        />
      </div>
      <div className="row">
        <Button
          look="primary"
          id="thumb-copy"
          onClick={() => copyText(buildThumbPrompt(code, wish), "prompt")}
        >
          修正依頼をコピー
        </Button>
        <Button id="thumb-paste" onClick={() => readPasted(pasteThumb)}>
          📋 AIの答えを貼り付ける
        </Button>
      </div>
      {canUndo && (
        <div className="row" id="thumb-undo-row">
          <Button id="thumb-undo" onClick={undoThumb}>
            貼り付ける前に戻す
          </Button>
        </div>
      )}
    </Box>
  );
}
