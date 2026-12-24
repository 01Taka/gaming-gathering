import { isTouch } from "../site/touch.ts";
import { chooseCover, PINS_MAX, readCoverInput, shootAgain, togglePin } from "./cover.ts";
import { backToGame } from "./game.ts";
import { Button, cx, Heading, InlineLabel } from "./kit.tsx";
import { openPlayer } from "./player.ts";
import { editDraft, useStudio } from "./state.ts";
import { toast } from "./ui.ts";

/** 自動で撮るあいだは、自分では撮れない */
export const COVER_LOCKED = "「サムネイル」のタブの「自動で撮る」をオフにすると使えます";

/** 遊びながら、好きな場面で撮る */
function playToShoot() {
  backToGame();
  if (isTouch) {
    openPlayer();
    toast("撮りたい場面で右上の ✕ を押し、「サムネイルを撮る」を押してください", 5000);
  } else toast("遊びながら、好きな場面で X キーを押してください", 5000);
}

/** 今のサムネイルと、遊んだ場面から選ぶ候補 */
export function CoverArea() {
  const { key, cover, coverAuto, coverInput, coverPast, coverPins } = useStudio((s) => s.draft);
  const busy = useStudio((s) => s.shootingKey !== "" && s.shootingKey === key);
  const title = coverAuto ? COVER_LOCKED : "";
  return (
    <section className="flex flex-col gap-2.5" id="covers">
      <Heading
        title="サムネイル"
        tip={`ギャラリーとタイトル画面に出る絵です。ゲームが終わる0.5秒前${isTouch ? "と、途中で閉じたときの場面" : "の場面"}を、自動で撮ります。最初の1枚はそのままサムネイルになり、2枚目からは候補に入ります。候補は5枚まで残り、古いものから消えます。青い枠が今のサムネイルで、候補の中にあるあいだは、先頭に残って消えません。残したい絵は、3枚までピン留めできます。「自動で撮る」のチェックを外すと、自分で撮れるようになります。「撮り直す」は裏で適当に遊んで1枚撮り、「遊びながら撮る」は${isTouch ? "、撮りたい場面で ✕ を押してから「サムネイルを撮る」で" : "好きな場面で X キーを押して"}撮ります。オリジナル素材は公開されないので、「代わり」の絵で写ります。`}
      />
      <div className="flex flex-wrap gap-4">
        <div className="relative aspect-video w-80 max-w-full flex-none overflow-hidden rounded-lg bg-linear-to-b from-(--cover-top) to-(--cover-bottom)">
          <img
            id="cover-image"
            className="size-full"
            alt="今のサムネイル"
            hidden={!cover}
            src={cover?.image}
          />
          {!cover && !busy && (
            <p
              className="absolute inset-0 flex items-center justify-center p-4 text-center text-white"
              id="cover-empty"
            >
              {coverAuto ? "作品を一度遊ぶと、ここに出ます" : "まだサムネイルがありません"}
            </p>
          )}
          <p
            id="cover-note"
            role="status"
            className="absolute right-2 bottom-2 rounded-md bg-black/70 px-2 py-0.5 text-[13px] text-white empty:hidden"
          >
            {busy && "撮影中…"}
          </p>
        </div>
        <div className="flex flex-col items-start justify-center gap-2.5">
          <InlineLabel>
            <input
              type="checkbox"
              id="cover-auto"
              checked={coverAuto}
              onChange={(e) => editDraft({ coverAuto: e.target.checked })}
            />
            遊んだ場面を自動で撮る
          </InlineLabel>
          <div className="row">
            <Button
              id="cover-again"
              disabled={coverAuto || busy}
              title={title}
              onClick={shootAgain}
            >
              🔄 撮り直す
            </Button>
            <Button id="cover-play" disabled={coverAuto} title={title} onClick={playToShoot}>
              📷 遊びながら撮る
            </Button>
          </div>
          <InlineLabel>
            撮り直すときの動き
            <select
              id="cover-input"
              disabled={coverAuto}
              title={title}
              value={coverInput}
              onChange={(e) => editDraft({ coverInput: readCoverInput(e.target.value) })}
            >
              <option value="random">ランダムに入力する</option>
              <option value="none">何も入力しない</option>
            </select>
          </InlineLabel>
        </div>
      </div>
      <Shots
        id="cover-pins"
        title={`ピン留め（${coverPins.length}/${PINS_MAX}）`}
        images={coverPins}
        pinned
      />
      <Shots id="cover-past" title="候補（押すとサムネイルになります）" images={coverPast} />
    </section>
  );
}

/** 選べる絵の列。絵を押すとサムネイルになり、下のボタンでピン留めする・外す */
function Shots(props: { id: string; title: string; images: string[]; pinned?: boolean }) {
  const { id, title, images, pinned = false } = props;
  const now = useStudio((s) => s.draft.cover?.image);
  const full = useStudio((s) => !pinned && s.draft.coverPins.length >= PINS_MAX);
  if (!images.length) return null;
  return (
    <div id={id}>
      <span className="note">{title}</span>
      <ul className="mt-1 grid grid-cols-[repeat(5,minmax(0,120px))] gap-2 max-lg:grid-cols-3">
        {images.map((image, i) => (
          <li key={image} className="flex flex-col gap-1">
            <button
              type="button"
              className={cx(
                "cursor-pointer overflow-hidden rounded-lg border hover:border-accent",
                image === now ? "border-accent ring-2 ring-accent" : "border-line",
              )}
              data-ui="cover-choose"
              aria-pressed={image === now}
              title="この絵をサムネイルにする"
              onClick={() => chooseCover(image)}
            >
              <img
                className="aspect-video w-full"
                src={image}
                alt={`${pinned ? "ピン留め" : "候補"} ${i + 1}`}
              />
            </button>
            <Button
              size="small"
              data-ui="cover-pin"
              disabled={full}
              title={full ? `ピン留めは${PINS_MAX}枚までです。どれかを外すと留められます` : ""}
              onClick={() => togglePin(image)}
            >
              {pinned ? "外す" : "📌 留める"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
