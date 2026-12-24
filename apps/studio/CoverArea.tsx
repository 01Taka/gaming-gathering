import { isTouch } from "../site/touch.ts";
import { chooseCover, PAST_MAX, PINS_MAX, togglePin } from "./cover.ts";
import { cx, Heading, InlineLabel } from "./kit.tsx";
import { editDraft, useStudio } from "./state.ts";
import { toast } from "./ui.ts";

/** 今のサムネイルと、遊んだ場面から選ぶ候補 */
export function CoverArea() {
  const { cover, coverAuto, coverPast, coverPins } = useStudio((s) => s.draft);
  return (
    <section className="flex flex-col gap-2.5" id="covers">
      <Heading
        title="サムネイル"
        tip={`ギャラリーとタイトル画面に出る絵です。ゲームが終わる0.5秒前${isTouch ? "と、途中で閉じたときの場面" : "の場面"}を、自動で撮ります。最初の1枚はそのままサムネイルになり、2枚目からは候補に入ります。候補は6枚まで残り、古いものから消えます。青い枠が今のサムネイルで、候補の中にあるあいだは、先頭に残って消えません。残したい絵は、右上のピンを押すと、3枚までピン留めできます。もう一度押すと外れます。${isTouch ? "" : "遊んでいるあいだに X キーを押すと、好きな場面を何枚でも候補に足せます。"}「自動で撮る」のチェックを外すと、遊び終わっても撮らず、赤い点も付きません。オリジナル素材は公開されないので、「代わり」の絵で写ります。`}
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
          {!cover && (
            <p
              className="absolute inset-0 flex items-center justify-center p-4 text-center text-white"
              id="cover-empty"
            >
              {coverAuto
                ? "作品を一度遊ぶと、ここに出ます"
                : "「自動で撮る」をオンにして遊ぶと、ここに出ます"}
            </p>
          )}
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
        </div>
      </div>
      <Shots
        id="cover-pins"
        title={`ピン留め（${coverPins.length}/${PINS_MAX}）`}
        images={coverPins}
        pinned
      />
      <Shots
        id="cover-past"
        title={`候補（${coverPast.length}/${PAST_MAX}）`}
        images={coverPast}
        note={`押すとサムネイルになります。${PAST_MAX}枚を超えた分は、古いものから自動で削除されます。`}
      />
    </section>
  );
}

const FULL = `ピン留めは${PINS_MAX}枚までです。どれかを外すと留められます`;

/** 画びょう。留めてあるときは塗りつぶす */
const PinIcon = ({ filled }: { filled: boolean }) => (
  <svg
    className="size-4"
    viewBox="0 0 24 24"
    fill={filled ? "currentColor" : "none"}
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 17v5M9 3h6l-1 7 4 4v3H6v-3l4-4z" />
  </svg>
);

/** 選べる絵の列。絵を押すとサムネイルになり、右上のピンで留める・外す */
function Shots(props: {
  id: string;
  title: string;
  images: string[];
  pinned?: boolean;
  note?: string;
}) {
  const { id, title, images, pinned = false, note } = props;
  const now = useStudio((s) => s.draft.cover?.image);
  const full = useStudio((s) => !pinned && s.draft.coverPins.length >= PINS_MAX);
  const pinLabel = pinned ? "ピン留めを外す" : "ピン留めする";
  if (!images.length) return null;
  return (
    <div id={id}>
      <span className="note">{title}</span>
      <ul className="mt-1 grid grid-cols-[repeat(6,minmax(0,120px))] gap-2 max-lg:grid-cols-3">
        {images.map((image, i) => (
          <li key={image} className="relative">
            <button
              type="button"
              className={cx(
                "block w-full cursor-pointer overflow-hidden rounded-lg border hover:border-accent",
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
            {/* 押せる範囲は、見える丸より広くする */}
            <button
              type="button"
              className="group absolute top-0 right-0 cursor-pointer p-1.5 aria-disabled:cursor-default"
              data-ui="cover-pin"
              aria-label={pinLabel}
              aria-disabled={full}
              title={full ? FULL : pinLabel}
              onClick={() => (full ? toast(FULL) : togglePin(image))}
            >
              <span
                className={cx(
                  "flex size-7 items-center justify-center rounded-full shadow group-aria-disabled:opacity-40",
                  pinned ? "bg-white text-ink" : "bg-black/60 text-white",
                )}
              >
                <PinIcon filled={pinned} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {note && <p className="note mt-1">{note}</p>}
    </div>
  );
}
