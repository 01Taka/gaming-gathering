// 右側の「ゲーム」
import { type RefObject, useRef } from "react";

import { controlsText, readMeta } from "../../packages/shared/src/index.ts";
import { COVER_LOCKED } from "./CoverArea.tsx";
import { attachFrame, focusGame, setDebug, takeShot } from "./game.ts";
import { ONE_INPUT_TEXT } from "./game-texts.ts";
import { InputHint } from "./InputHint.tsx";
import { Box, Button, InlineLabel } from "./kit.tsx";
import { type DebugMode, setStudio, useStudio } from "./state.ts";
import { copyText, fresh } from "./ui.ts";

export function GameView() {
  const stage = useRef<HTMLDivElement>(null);
  const code = useStudio((s) => s.play?.code ?? "");
  const debug = useStudio((s) => s.debug);
  const tellBoth = useStudio((s) => s.tellBoth);
  return (
    <>
      <Tools stage={stage} />
      <Stage stage={stage} />
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3">
        <p className="note" id="keys">
          操作: {controlsText(readMeta(code).controls)}
        </p>
        <InputHint />
      </div>
      {tellBoth && <BothBox />}
      {debug !== "off" && (
        <ul className="note list-disc pl-5" id="debug-legend">
          <li>緑の枠: 当たり判定</li>
          <li>赤の枠: ぶつかった瞬間の当たり判定</li>
          <li>太い枠: 壁（solid）</li>
          <li>青い矢印: 壁で止まる物（blocked）の進む向き</li>
          <li>黄色い矢印: 触れている壁からの向き（normal）</li>
          <li>L1・L2 など: 重なり順（大きいほど上にある）</li>
        </ul>
      )}
    </>
  );
}

type StageRef = { stage: RefObject<HTMLDivElement | null> };

function Tools({ stage }: StageRef) {
  const debug = useStudio((s) => s.debug);
  const coverAuto = useStudio((s) => s.draft.coverAuto);
  return (
    <div className="row">
      <Button id="fullscreen" onClick={() => stage.current?.requestFullscreen?.().then(focusGame)}>
        大きく表示
      </Button>
      <Button
        id="cover-shot"
        disabled={coverAuto}
        title={coverAuto ? COVER_LOCKED : ""}
        onClick={takeShot}
      >
        📷 サムネイルを撮る（X）
      </Button>
      <InlineLabel className="ml-auto">
        当たり判定{" "}
        <select
          id="debug-toggle"
          value={debug}
          onChange={(e) => setDebug(e.target.value as DebugMode)}
        >
          <option value="off">表示しない</option>
          <option value="on">見た目に重ねる</option>
          <option value="only">判定だけ表示</option>
        </select>
      </InlineLabel>
    </div>
  );
}

function Stage({ stage }: StageRef) {
  const run = useStudio((s) => s.play?.id);
  return (
    <div
      className="relative aspect-video w-full flex-none overflow-hidden rounded-lg bg-black"
      id="stage"
      ref={stage}
    >
      {run ? (
        // 動かすたびに、新しい枠にする。
        // allow-same-origin を付けないので、ゲームのコードは制作ページの下書きなどに触れない
        <iframe
          key={run}
          className="absolute inset-0 size-full"
          ref={attachFrame}
          sandbox="allow-scripts allow-pointer-lock"
          allow="autoplay; gamepad; clipboard-write"
          title="ゲーム画面"
          src={fresh("play.html")}
        />
      ) : (
        <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-white/65">
          AIのコードをコピーして「📋 貼り付けて実行」を押すと、ここでゲームが動きます
        </p>
      )}
    </div>
  );
}

/** マウスとキーの両方を使う作品に、最初の1回だけ出す */
function BothBox() {
  const close = () => setStudio({ tellBoth: false });
  return (
    <Box tone="warn" id="both-box" role="status">
      <p className="mb-2.5">
        この作品は、マウスとキーボードの両方を使います。文化祭では、どちらか片方だけで遊べる作品のほうが選ばれやすくなります。
      </p>
      <div className="row">
        <Button
          id="both-copy"
          onClick={() => {
            copyText(ONE_INPUT_TEXT, "error");
            close();
          }}
        >
          修正依頼をコピー
        </Button>
        <Button id="both-ok" onClick={close}>
          このままでいい
        </Button>
      </div>
    </Box>
  );
}
