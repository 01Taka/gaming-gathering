import { readCoverInput, restoreCover, setCoverAuto, setCoverInput, shootAgain } from "./cover.ts";
import { useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";

/** 自動更新がオンのあいだは、自分では撮れない */
const lockedTitle = (auto: boolean) =>
  auto ? "「サムネイルを自動で更新する」をオフにすると使えます" : "";

/** 今のサムネイルと、自動更新・撮り直し・前のサムネイル */
export function CoverArea({ play }: { play: () => void }) {
  const { key, cover, coverAuto, coverInput, coverPast } = useStudio((s) => s.draft);
  const busy = useStudio((s) => s.shootingKey !== "" && s.shootingKey === key);
  const title = lockedTitle(coverAuto);
  return (
    <section className="covers" id="covers">
      <img id="cover-image" alt="今のサムネイル" hidden={!cover} src={cover?.image} />
      <div className="cover-side">
        <div className="row">
          <label className="inline toggle">
            <input
              type="checkbox"
              id="cover-auto"
              checked={coverAuto}
              onChange={(e) => setCoverAuto(e.target.checked)}
            />{" "}
            サムネイルを自動で更新する
          </label>
          <Tip>
            ギャラリーとタイトル画面に出る絵です。コードを貼るたびに、裏で遊んで、ゲームオーバーになる0.5秒前を撮ります。チェックを外すと今の絵で固定され、自分で撮れるようになります。「撮り直す」は裏でもう1回撮り、「遊びながら撮る」は好きな場面で
            X
            キーを押して撮ります。前のサムネイルは5枚まで残り、押すとそれに替わって、自動更新はオフになります。オリジナル素材は公開されないので、「代わり」の絵で写ります。
          </Tip>
        </div>
        <p className="note" id="cover-note" role="status">
          {busy && "撮影中…"}
        </p>
        <label className="inline">
          裏で撮るときの動き{" "}
          <select
            id="cover-input"
            value={coverInput}
            onChange={(e) => setCoverInput(readCoverInput(e.target.value))}
          >
            <option value="random">ランダムに入力する</option>
            <option value="none">何も入力しない</option>
          </select>
        </label>
        <div className="row">
          <button
            type="button"
            id="cover-again"
            disabled={coverAuto || busy}
            title={title}
            onClick={shootAgain}
          >
            🔄 撮り直す
          </button>
          <button type="button" id="cover-play" disabled={coverAuto} title={title} onClick={play}>
            📷 遊びながら撮る
          </button>
        </div>
      </div>
      {coverPast.length > 0 && (
        <div className="cover-past" id="cover-past">
          <span>前のサムネイル（押すと替わります）</span>
          <div id="cover-past-list">
            {coverPast.map((image, i) => (
              <button
                key={image}
                type="button"
                title="このサムネイルに替える"
                onClick={() => restoreCover(image)}
              >
                <img src={image} alt={`前のサムネイル ${i + 1}`} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** ゲームの画面の上に置く「📷 サムネイルを撮る」 */
export function ShotButton({ shot }: { shot: () => void }) {
  const auto = useStudio((s) => s.draft.coverAuto);
  return (
    <button type="button" id="cover-shot" disabled={auto} title={lockedTitle(auto)} onClick={shot}>
      📷 サムネイルを撮る（X）
    </button>
  );
}
