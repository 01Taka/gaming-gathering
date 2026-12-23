// 右側の「サムネイル」: 絵と、タイトル画面の名前・説明。ここで変えても、ゲームの動きは変わらない
import {
  controlItems,
  controlsImage,
  controlsText,
  descriptionLayout,
  readMeta,
  titleSize,
} from "../../packages/shared/src/index.ts";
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
  const how = useCommit(meta.description, (text) => editThumb({ description: text }));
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
            <label className="mt-1.5 font-bold" htmlFor="game-description">
              説明
            </label>
            <textarea
              id="game-description"
              rows={3}
              placeholder="例: 落ちてくる魚をたくさん集めよう。長ぐつを取ると減点！"
              {...how}
            />
          </div>
        </div>
        <AskAi code={code} />
      </section>
    </div>
  );
}

/** 見本の中の1行。場所と大きさは、エンジンの showTitle（1280×720 の画面）と同じ割合 */
const LINE =
  "absolute left-1/2 w-[89%] -translate-1/2 leading-tight text-balance wrap-anywhere whitespace-pre-wrap";
/** 1280×720 の画面での大きさを、見本の大きさに直す */
const px = (size: number) => `${size / 12.8}cqw`;

/** エンジンの titleBackground と同じ色と明るさ */
const COVER_SHADE = "linear-gradient(rgb(8 16 30 / 25%), rgb(8 16 30 / 25%))";
const NO_COVER = "linear-gradient(var(--cover-top), var(--cover-bottom))";

/** タイトル画面の見本（入力中の名前と説明も、すぐに映る） */
function Preview(props: {
  meta: ReturnType<typeof readMeta>;
  title: string;
  how: string;
  image?: string;
}) {
  const { meta, title, how, image } = props;
  const controls = controlsImage(controlItems(meta.controls));
  return (
    <div
      className="@container relative aspect-video w-80 max-w-full flex-none overflow-hidden rounded-lg bg-cover bg-center text-center font-bold text-white"
      id="thumb-preview"
      role="img"
      aria-label="タイトル画面の見本"
      style={{ backgroundImage: image ? `${COVER_SHADE}, url("${image}")` : NO_COVER }}
    >
      <span
        className={cx(LINE, "top-[29.9%] font-heading [paint-order:stroke]")}
        id="thumb-show-title"
        style={{ fontSize: px(titleSize(title)), WebkitTextStroke: `${px(14)} #0d1b2a` }}
      >
        {title}
      </span>
      <span
        className="absolute top-[50.7%] left-1/2 -translate-1/2 rounded-full bg-star px-[2.66cqw] py-[0.94cqw] leading-tight whitespace-nowrap text-[#0d1b2a]"
        style={{ fontSize: px(32) }}
      >
        スペース / クリック でスタート
      </span>
      <span
        className="absolute top-[63.1%] right-[2.2%] -translate-y-1/2 rounded-full bg-[#0d1b2a] px-[1.25cqw] py-[0.47cqw] leading-tight whitespace-nowrap text-[#cfd8dc]"
        id="thumb-show-author"
        style={{ fontSize: px(22) }}
      >
        作: {meta.author}
      </span>
      <div className="absolute inset-x-0 top-[68.06%] bottom-0 bg-[#0d1b2a]" />
      <span
        className={cx(LINE, "top-[75.7%]")}
        id="thumb-show-description"
        style={{ fontSize: px(descriptionLayout(how).size) }}
      >
        {how}
      </span>
      <img
        className="absolute left-1/2 max-w-none -translate-1/2"
        id="thumb-show-controls"
        style={{ top: how ? "90.6%" : "84%", width: `${controls.width / 12.8}%` }}
        src={controls.url}
        alt={controlsText(meta.controls)}
      />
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
