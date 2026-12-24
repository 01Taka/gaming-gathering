// 左側のタブと、右側の表示の切り替え。スマホの幅では、左右のうち、切り替えたほうだけを出す
import { refreshOwnAssets } from "./asset-store.ts";
import { refreshBackupInfo } from "./backup-all.ts";
import { closePlayer } from "./player.ts";
import { editDraft, getStudio, setStudio, type TabName, type ViewName } from "./state.ts";

/** スマホの幅ではページごとスクロールするので、別の画面に移ったら上から見せる */
function toTop(changed: boolean) {
  if (changed) window.scrollTo(0, 0);
}

export function showTab(tab: TabName) {
  closePlayer();
  const before = getStudio();
  setStudio({ tab, pane: "work" });
  toTop(before.tab !== tab || before.pane !== "work");
  if (tab === "submit") refreshBackupInfo();
  // ほかのタブで足した素材も出す
  if (tab === "library") refreshOwnAssets().catch(() => {});
}

export function showView(view: ViewName) {
  closePlayer();
  const before = getStudio();
  setStudio({ view, pane: "play", ...(view === "message" && { unread: false }) });
  toTop(before.view !== view || before.pane !== "play");
  if (view === "thumb" && before.draft.coverNew) editDraft({ coverNew: false });
}
