// 自信作を選ぶ画面と、それを開くボタン
import { useState } from "react";

import { favoriteLimit } from "../../packages/shared/src/index.ts";
import { type PostedWork, postedWorks, saveFavorites } from "./favorites.ts";
import { Button, cx, Heading } from "./kit.tsx";
import { Modal } from "./Modal.tsx";
import { setStudio, useStudio } from "./state.ts";
import { oneClickEnabled } from "./submit.ts";
import { WorkImage } from "./WorkImage.tsx";

const close = () => setStudio({ pickingFavorites: false });

/** 「★ 自信作を選ぶ」。公開されている作品があるときだけ出す */
export function FavoriteButton() {
  const studio = useStudio();
  if (!oneClickEnabled() || !postedWorks(studio).length) return null;
  return (
    <Button
      id="pick-favorites"
      disabled={studio.savingFavorites}
      onClick={() => setStudio({ pickingFavorites: true })}
    >
      {studio.savingFavorites ? "★ 変えています…" : "★ 自信作を選ぶ"}
    </Button>
  );
}

export function FavoriteDialog() {
  const open = useStudio((s) => s.pickingFavorites);
  return (
    <Modal id="favorite-dialog" open={open} onClose={close} labelledBy="favorite-title">
      <Choose />
    </Modal>
  );
}

function Choose() {
  const [works] = useState(() => postedWorks(useStudio.getState()));
  const [chosen, setChosen] = useState(
    () => new Set(works.filter((w) => w.favorite).map((w) => w.gameId)),
  );
  const limit = favoriteLimit(works.length);
  const full = chosen.size >= limit;
  function toggle({ gameId }: PostedWork) {
    const next = new Set(chosen);
    if (!next.delete(gameId)) next.add(gameId);
    setChosen(next);
  }
  return (
    <>
      <Heading
        title={<span id="favorite-title">自信作を選ぶ</span>}
        tip={
          <>
            ギャラリーのカードに「★ 自信作」と付き、ピックアップにも出やすくなります。
            <br />
            選べるのは、投稿した作品3本につき1本（1本目から選べます。最大5本）です。いつでも選び直せます。
          </>
        }
      >
        <span className="font-bold" id="favorite-count" aria-live="polite">
          {chosen.size} / {limit} 本
        </span>
      </Heading>
      <ul className="my-3 flex max-h-[55vh] flex-col gap-2 overflow-auto p-0.5">
        {works.map((work) => {
          const on = chosen.has(work.gameId);
          const locked = !work.key || (!on && full);
          return (
            <li key={work.gameId}>
              <button
                type="button"
                className={cx(
                  "flex w-full items-center gap-3 rounded-lg border p-2 text-left",
                  on ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-panel",
                  locked ? "opacity-50" : "cursor-pointer hover:border-accent",
                )}
                aria-pressed={on}
                disabled={locked}
                onClick={() => toggle(work)}
              >
                <WorkImage image={work.image} />
                <span className="min-w-0 flex-1">
                  <strong className="block truncate">{work.title}</strong>
                  {!work.key && (
                    <span className="note">このブラウザから提出した作品ではありません</span>
                  )}
                </span>
                <span
                  className={cx("flex-none px-2 text-2xl", on ? "text-accent" : "text-quiet")}
                  aria-hidden="true"
                >
                  {on ? "★" : "☆"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="row">
        <Button look="primary" id="favorite-save" onClick={() => saveFavorites(works, chosen)}>
          決定
        </Button>
        <Button onClick={close}>やめる</Button>
      </div>
    </>
  );
}
