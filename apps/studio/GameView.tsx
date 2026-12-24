// 右側の「ゲーム」
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

import { controlsText, readMeta } from "../../packages/shared/src/index.ts";
import {
  addFullscreenButton,
  addTouchSettings,
  enterFullscreen,
  isTouch,
  leaveFullscreen,
  touchParams,
} from "../site/touch.ts";
import { COVER_LOCKED } from "./CoverArea.tsx";
import { ErrorBox } from "./ErrorBox.tsx";
import { setDebug, takeShot } from "./game.ts";
import { attachFrame, focusGame, gameFrame } from "./game-frame.ts";
import { ONE_INPUT_TEXT } from "./game-texts.ts";
import { InputHint } from "./InputHint.tsx";
import { Box, Button, cx, InlineLabel } from "./kit.tsx";
import { OpenAi } from "./OpenAi.tsx";
import { closePlayer, openPlayer } from "./player.ts";
import { type DebugMode, setStudio, useStudio } from "./state.ts";
import { copyText, fresh, useNarrow } from "./ui.ts";
import { showTab } from "./views.ts";

export function GameView() {
  const stage = useRef<HTMLDivElement>(null);
  const code = useStudio((s) => s.play?.code ?? "");
  const debug = useStudio((s) => s.debug);
  const tellBoth = useStudio((s) => s.tellBoth);
  return (
    <>
      <Tools stage={stage} />
      <Player stage={stage} />
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3">
        <p className="note" id="keys">
          {!isTouch && controlsText(readMeta(code).controls)}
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
      {!isTouch && (
        <Button
          id="fullscreen"
          onClick={() => stage.current?.requestFullscreen?.().then(focusGame)}
        >
          大きく表示
        </Button>
      )}
      <Button
        id="cover-shot"
        disabled={coverAuto}
        title={coverAuto ? COVER_LOCKED : ""}
        onClick={takeShot}
      >
        {isTouch ? "📷 サムネイルを撮る" : "📷 サムネイルを撮る（X）"}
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

/** ゲームの画面。タッチの端末では、画面いっぱいに出して遊び、閉じているあいだは止めておく */
function Player({ stage }: StageRef) {
  const player = useRef<HTMLDivElement>(null);
  const full = useStudio((s) => s.full);
  const error = useStudio((s) => s.error);
  const narrow = useNarrow();
  const showError = error && (full || narrow);
  // 開くボタンを押した処理のうちに頼まないと、ブラウザに断られる
  useLayoutEffect(() => {
    if (!isTouch) return;
    if (full) enterFullscreen(player.current!);
    else leaveFullscreen();
  }, [full]);
  return (
    <div className={cx("player flex-none", full && "full")} id="player" ref={player}>
      {isTouch && <PlayerBar player={player} />}
      {showError && (
        <div className={cx(full && "min-h-0 flex-1 overflow-auto bg-bg p-4 text-ink short:pt-14")}>
          <ErrorBox error={error} phone />
          <OpenAi id="error-ai" className="mt-3 ml-auto w-fit" up right />
        </div>
      )}
      <Stage stage={stage} hidden={Boolean(showError)} />
    </div>
  );
}

function PlayerBar({ player }: { player: RefObject<HTMLDivElement | null> }) {
  const close = useRef<HTMLButtonElement>(null);
  const title = useStudio((s) => readMeta(s.play?.code ?? "").title);
  const full = useStudio((s) => s.full);
  // 「全画面」と「設定」は、ギャラリーと同じものを足す
  useEffect(() => {
    addTouchSettings(close.current!, gameFrame);
    // iPhone で出る「ホーム画面に追加」の案内は、ここでは出さない。保存場所が別になり、作品が消えたように見えるため
    if (document.fullscreenEnabled)
      addFullscreenButton(close.current!.previousElementSibling as HTMLElement, player.current!);
  }, [player]);
  return (
    <div className={cx(!full && "hidden")}>
      <div className="player-bar">
        <strong>{title}</strong>
        <button
          type="button"
          className="player-make"
          id="player-make"
          aria-label="作るに移る"
          onClick={() => showTab("prompt")}
        >
          🛠<span> 作る</span>
        </button>
        <button
          type="button"
          id="player-close"
          aria-label="閉じる"
          ref={close}
          onClick={closePlayer}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

function Stage({ stage, hidden }: StageRef & { hidden: boolean }) {
  const run = useStudio((s) => s.play?.id);
  const full = useStudio((s) => s.full);
  const cover = useStudio((s) => s.draft.cover?.image);
  return (
    <div
      className={cx(
        "stage relative aspect-video w-full flex-none overflow-hidden rounded-lg bg-black",
        hidden && "hidden",
      )}
      id="stage"
      ref={stage}
    >
      {run ? (
        // 動かすたびに、新しい枠にする。
        // allow-same-origin を付けないので、ゲームのコードは制作ページの下書きなどに触れない
        <GameFrame key={run} hidden={isTouch && !full} />
      ) : (
        <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-white/65">
          AIのコードをコピーして「📋 貼り付けて実行」を押すと、ここでゲームが動きます
        </p>
      )}
      {run && isTouch && !full && (
        <button
          type="button"
          className="absolute inset-0 flex cursor-pointer items-center justify-center bg-linear-to-b from-(--cover-top) to-(--cover-bottom)"
          id="play-open"
          onClick={openPlayer}
        >
          {cover && <img className="absolute inset-0 size-full object-cover" src={cover} alt="" />}
          <span className="relative rounded-full bg-star px-8 py-3 text-xl font-bold text-ink shadow-lg">
            ▶ 遊ぶ
          </span>
        </button>
      )}
    </div>
  );
}

function GameFrame({ hidden }: { hidden: boolean }) {
  // 動かしている途中で操作の設定を変えても読み込み直さないように、はじめに1回だけ決める
  const [src] = useState(playPage);
  return (
    <iframe
      className={cx("absolute inset-0 size-full", hidden && "invisible")}
      ref={attachFrame}
      sandbox="allow-scripts allow-pointer-lock"
      allow="autoplay; gamepad; clipboard-write"
      title="ゲーム画面"
      src={src}
    />
  );
}

/** ゲームを動かすページ。スマホでは、スティックとボタンを出す */
function playPage() {
  const url = new URL(fresh("play.html"), location.href);
  for (const [name, value] of Object.entries(touchParams())) url.searchParams.set(name, value);
  return url.href;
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
