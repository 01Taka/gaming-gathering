// スマホで AI のアプリに行くと、ブラウザがこのページを閉じて、戻ったときに読み込み直すことがある。
// そのとき同じ作品の同じ画面から続けられるように、見ていた所を覚えておく
import { currentErrorText } from "./game.ts";
import { getStudio, setStudio, type TabName, useStudio, type ViewName } from "./state.ts";
import { isNarrow } from "./ui.ts";
import { showTab, showView } from "./views.ts";

/** ブラウザによってはタブごとの保存（sessionStorage）が残らないので、localStorage に覚える */
const STORE = "gg-studio-place";
/** これより前のものは「戻ってきた」のではなく「開き直した」とみなし、いつもの画面から始める */
const KEEP_MS = 6 * 60 * 60 * 1000;

type Place = {
  at: number;
  /** 作品（まだ作品になっていない新しい作品なら ""） */
  key: string;
  tab: TabName;
  pane: "work" | "play";
  view: ViewName;
  /** コピーした修正依頼（コピーしていなければ ""） */
  copiedError: string;
};

function savePlace() {
  const { tab, pane, view, draft, errorCopied } = getStudio();
  if (!tab) return; // 開いている途中
  const copiedError = errorCopied ? currentErrorText() : "";
  const place: Place = { at: Date.now(), key: draft.key, tab, pane, view, copiedError };
  try {
    localStorage.setItem(STORE, JSON.stringify(place));
  } catch {
    // 覚えられなくても、作業は続けられる
  }
}

/** 戻る所。PC の幅や、しばらくたったときは null */
export function lastPlace(): Place | null {
  if (!isNarrow()) return null;
  try {
    const place = JSON.parse(localStorage.getItem(STORE) ?? "null") as Place | null;
    return place && Date.now() - place.at < KEEP_MS ? place : null;
  } catch {
    return null;
  }
}

/** 作品を開いたあとで、見ていた画面に戻す */
export function returnTo({ tab, pane, view, copiedError }: Place) {
  const { play } = getStudio();
  if (play) setStudio({ resumed: { playId: play.id, copiedError } });
  showTab(tab);
  // AI の「できない」答えは覚えていないので、ゲームに戻す
  if (pane === "play") showView(view === "message" ? "game" : view);
}

useStudio.subscribe((now, before) => {
  if (
    now.tab !== before.tab ||
    now.pane !== before.pane ||
    now.view !== before.view ||
    now.draft.key !== before.draft.key ||
    now.errorCopied !== before.errorCopied
  )
    savePlace();
});
// 離れた時刻も覚える
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") savePlace();
});
