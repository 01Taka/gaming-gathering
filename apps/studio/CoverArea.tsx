import { isTouch } from "../site/touch.ts";
import { readCoverInput, restoreCover, setCoverAuto, setCoverInput, shootAgain } from "./cover.ts";
import { backToGame } from "./game.ts";
import { Button, Heading, InlineLabel } from "./kit.tsx";
import { openPlayer } from "./player.ts";
import { useStudio } from "./state.ts";
import { toast } from "./ui.ts";

/** 自動更新がオンのあいだは、自分では撮れない */
export const COVER_LOCKED = "「サムネイルを自動で更新する」をオフにすると使えます";

/** 遊びながら、好きな場面で撮る */
function playToShoot() {
  backToGame();
  if (isTouch) {
    openPlayer();
    toast("撮りたい場面で右上の ✕ を押し、「サムネイルを撮る」を押してください", 5000);
  } else toast("遊びながら、好きな場面で X キーを押してください", 5000);
}

/** 今のサムネイルと、自動更新・撮り直し・前のサムネイル */
export function CoverArea() {
  const { key, cover, coverAuto, coverInput, coverPast } = useStudio((s) => s.draft);
  const busy = useStudio((s) => s.shootingKey !== "" && s.shootingKey === key);
  const title = coverAuto ? COVER_LOCKED : "";
  return (
    <section className="flex flex-col gap-2.5" id="covers">
      <Heading
        title="サムネイル"
        tip={`ギャラリーとタイトル画面に出る絵です。コードを貼るたびに、裏で遊んで、ゲームオーバーになる0.5秒前を撮ります。自分で最後まで遊ぶと、その0.5秒前の場面に替わります（前の版で遊んだときと、提出したままの作品では替わりません）。チェックを外すと今の絵で固定され、自分で撮れるようになります。「撮り直す」は裏でもう1回撮り、「遊びながら撮る」は${isTouch ? "、撮りたい場面で ✕ を押してから「サムネイルを撮る」で" : "好きな場面で X キーを押して"}撮ります。前のサムネイルは5枚まで残り、押すとそれに替わって、自動更新はオフになります。オリジナル素材は公開されないので、「代わり」の絵で写ります。`}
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
              onChange={(e) => setCoverAuto(e.target.checked)}
            />
            サムネイルを自動で更新する
          </InlineLabel>
          <InlineLabel>
            裏で撮るときの動き
            <select
              id="cover-input"
              value={coverInput}
              onChange={(e) => setCoverInput(readCoverInput(e.target.value))}
            >
              <option value="random">ランダムに入力する</option>
              <option value="none">何も入力しない</option>
            </select>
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
        </div>
      </div>
      {coverPast.length > 0 && (
        <div id="cover-past">
          <span className="note">前のサムネイル（押すと替わります）</span>
          <div
            id="cover-past-list"
            className="mt-1 grid grid-cols-[repeat(5,minmax(0,120px))] gap-2"
          >
            {coverPast.map((image, i) => (
              <button
                key={image}
                type="button"
                className="cursor-pointer overflow-hidden rounded-lg border border-line hover:border-accent"
                title="このサムネイルに替える"
                onClick={() => restoreCover(image)}
              >
                <img className="aspect-video w-full" src={image} alt={`前のサムネイル ${i + 1}`} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
