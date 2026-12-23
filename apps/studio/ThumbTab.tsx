// 右側の「サムネイル」: 絵と、タイトル画面の名前・説明。ここで変えても、ゲームの動きは変わらない
import {
  controlItems,
  controlsText,
  LINE_HEIGHT,
  readMeta,
  TITLE_SHOT,
  titleLayout,
} from "../../packages/shared/src/index.ts";
import { CoverArea } from "./CoverArea.tsx";
import { Box, Button, Heading } from "./kit.tsx";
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

/** 1280×720 の画面での大きさを、見本の大きさに直す */
const px = (size: number) => `${size / 12.8}cqw`;

/** エンジンの titleBackground と同じ明るさ */
const NO_COVER = "linear-gradient(var(--cover-top), var(--cover-bottom))";

/** タイトル画面の見本（入力中の名前と説明も、すぐに映る）。エンジンの showTitle と同じ配置 */
function Preview(props: {
  meta: ReturnType<typeof readMeta>;
  title: string;
  how: string;
  image?: string;
}) {
  const { meta, title, how, image } = props;
  const { name, x, authorX, description, controls } = titleLayout({
    title,
    description: how,
    controls: controlItems(meta.controls),
    hasShot: Boolean(image),
  });
  const shot = TITLE_SHOT;
  return (
    <div
      className="@container relative aspect-video w-80 max-w-full flex-none overflow-hidden rounded-lg font-bold whitespace-pre text-white"
      id="thumb-preview"
      role="img"
      aria-label="タイトル画面の見本"
      style={{ backgroundImage: NO_COVER }}
    >
      {image && (
        <>
          <img
            className="absolute inset-0 size-full scale-110"
            style={{ filter: `blur(${px(16)})` }}
            src={image}
            alt=""
          />
          <div className="absolute inset-0 bg-[rgb(8_16_30/72%)]" />
          <img
            className="absolute max-w-none"
            style={{
              left: px(shot.x),
              top: px(shot.y),
              width: px(shot.width),
              height: px(shot.height),
              borderRadius: px(14),
              boxShadow: `0 0 0 ${px(4)} #fff`,
            }}
            src={image}
            alt=""
          />
        </>
      )}
      <span
        className="absolute left-1/2 -translate-1/2 text-center font-heading leading-tight [paint-order:stroke]"
        id="thumb-show-title"
        style={{
          top: px(100),
          fontSize: px(name.size),
          WebkitTextStroke: `${px(14)} #0d1b2a`,
        }}
      >
        {name.text}
      </span>
      <span
        className="absolute -translate-y-1/2"
        id="thumb-show-description"
        style={{
          left: px(x),
          top: px(description.y),
          fontSize: px(description.size),
          lineHeight: LINE_HEIGHT,
        }}
      >
        {description.text}
      </span>
      <img
        className="absolute max-w-none"
        id="thumb-show-controls"
        style={{ left: px(x), top: px(controls.y), width: px(controls.width) }}
        src={controls.url}
        alt={controlsText(meta.controls)}
      />
      <span
        className="absolute -translate-y-1/2 text-[#cfd8dc]"
        id="thumb-show-author"
        style={{ left: px(authorX), top: px(576), fontSize: px(22) }}
      >
        作: {meta.author}
      </span>
      <span
        className="absolute left-1/2 -translate-1/2 rounded-full bg-star px-[2.66cqw] py-[0.94cqw] leading-tight text-[#0d1b2a]"
        style={{ top: px(647), fontSize: px(32) }}
      >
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
