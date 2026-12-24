// 自信作（作者が選ぶおすすめ）。公開されている作品から選び、中継に頼んで印を付け替える。画面は FavoriteDialog.tsx
import { GAME_ID_RE, readMeta } from "../../packages/shared/src/index.ts";
import { notify } from "./ask.ts";
import { getStudio, remember, setStudio, type StudioState } from "./state.ts";
import { sendFavorite, submitStage, waitResult } from "./submit.ts";
import { withPassphrase } from "./submit-flow.ts";
import { toast } from "./ui.ts";

/** このブラウザから変えた自信作（作品ID）。サイトの公開が追いつくまで使う */
export type Favorites = { memberId: string; ids: string[]; at: number };

/** 投稿した作品 */
export type PostedWork = {
  gameId: string;
  title: string;
  /** サムネイルの画像の場所。なければ空 */
  image: string;
  /** 作品の鍵。このブラウザから提出した作品でなければ空（自信作を変えられない） */
  key: string;
  favorite: boolean;
};

type Source = Pick<StudioState, "projects" | "draft" | "favorites">;

/** 今のメンバーIDで投稿した、公開されている作品（新しい年から） */
export function postedWorks({ projects, draft, favorites }: Source): PostedWork[] {
  const { memberId } = draft;
  const { games = [], builtAt = 0 } = window.GG_SITE ?? {};
  // 変えたあとに作られたサイトなら、サイトのほうが新しい
  const changed =
    favorites?.memberId === memberId && favorites.at > builtAt ? new Set(favorites.ids) : null;
  const mine = new Map(
    projects
      .filter((p) => p.submitKey && p.submittedAs?.memberId === memberId)
      .map((p) => [p.submittedAs!.gameId, p]),
  );
  const works = games
    .filter((g) => g.path.split("/")[2] === memberId)
    .map((g): PostedWork => {
      const id = g.path.split("/")[3].split("-")[0];
      const gameId = GAME_ID_RE.test(id) ? id : g.path; // 作品ID ができる前の作品は、数だけ数える
      return {
        gameId,
        title: g.title,
        image: g.cover ? `../${g.path}/cover.jpg` : "",
        key: mine.get(gameId)?.submitKey ?? "",
        favorite: changed?.has(gameId) ?? Boolean(g.favorite),
      };
    })
    .reverse();
  // 公開されたばかりで、開いているページの一覧にまだない作品
  const known = new Set(works.map((w) => w.gameId));
  const added = [...mine]
    .filter(([id, p]) => !known.has(id) && submitStage(p.lastSubmit) === "approved")
    .map(([gameId, p]) => ({
      gameId,
      title: readMeta(p.code).title,
      image: p.cover?.image ?? "",
      key: p.submitKey,
      favorite: changed?.has(gameId) ?? false,
    }));
  return [...added, ...works];
}

/** 選んだ作品を自信作にする。変わったものだけを送り、結果を待つ */
export async function saveFavorites(works: PostedWork[], chosen: Set<string>) {
  const { memberId } = getStudio().draft;
  const changes = works.filter((w) => w.key && w.favorite !== chosen.has(w.gameId));
  setStudio({ pickingFavorites: false });
  if (!changes.length) return;
  setStudio({ savingFavorites: true });
  try {
    const sent = await withPassphrase((passphrase) =>
      sendFavorite({
        passphrase,
        memberId,
        works: changes.map(({ gameId, key }) => ({ gameId, key, on: chosen.has(gameId) })),
      }),
    );
    if (!sent.ok) {
      notify(`自信作を変えられませんでした。\n${sent.message}`);
      return;
    }
    toast("★ 自信作を変えています（1分くらい）…", 6000);
    const r = await waitResult(sent.ticket ?? "", () => {});
    if (r.timeout) {
      notify(
        "自信作を変えた結果が、まだ届いていません。\n少しあとで、ギャラリーを確かめてください。",
      );
    } else if (r.state === "ok" || r.state === "same") {
      const favorites = { memberId, ids: [...chosen], at: Date.now() };
      setStudio({ favorites });
      remember("favorites", favorites);
      toast("★ 自信作を変えました。数分でギャラリーに出ます", 6000);
    } else {
      notify(`自信作を変えられませんでした。\n${r.message}`);
    }
  } finally {
    setStudio({ savingFavorites: false });
  }
}
