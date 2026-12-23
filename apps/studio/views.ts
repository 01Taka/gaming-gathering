// 左側のタブと、右側の表示の切り替え
import { refreshOwnAssets } from "./asset-store.ts";
import { refreshBackupInfo } from "./backup-all.ts";
import { ensureCover } from "./cover.ts";
import { setStudio, type TabName, type ViewName } from "./state.ts";

export function showTab(tab: TabName) {
  setStudio({ tab });
  if (tab === "submit") refreshBackupInfo();
  // ほかのタブで足した素材も出す
  if (tab === "library") refreshOwnAssets().catch(() => {});
}

export function showView(view: ViewName) {
  setStudio(view === "message" ? { view, unread: false } : { view });
  if (view === "thumb") ensureCover();
}
