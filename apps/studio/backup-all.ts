// 全作品・これまでのバージョン・オリジナル素材を、1つの ZIP で保存する・読み込む。中身の作り方は backup.ts
import { formatSize, makeSmallZip, type ZipFile } from "../../packages/shared/src/index.ts";
import { isTouch } from "../site/touch.ts";
import { notify } from "./ask.ts";
import { refreshOwnAssets } from "./asset-store.ts";
import { backupDue, backupFiles, planRestore, readBackup } from "./backup.ts";
import { getSetting, readEverything, setSetting, writeRestored } from "./db.ts";
import { isMine } from "./owner.ts";
import { openOwnWork, openProject } from "./projects.ts";
import { getStudio, reloadProjects, savePendingEdits, setStudio } from "./state.ts";
import { download, toast, today } from "./ui.ts";
import { reloadVersions } from "./versions.ts";
import { showTab } from "./views.ts";

/** 「全作品をまとめて保存」 */
export async function backupAll() {
  setStudio({ backingUp: true });
  try {
    await savePendingEdits();
    const at = Date.now();
    const everything = await readEverything();
    const zip = await makeSmallZip(backupFiles(everything, at));
    download(`gaming-gathering-backup-${today()}.zip`, zip, "application/zip");
    await setSetting("lastBackup", { at, size: zip.length });
    toast(
      `${everything.projects.length} 作品をまとめて保存しました（${formatSize(zip.length)}）。ダウンロードのフォルダを確かめてください`,
      5000,
    );
  } catch (err) {
    console.error(err);
    notify(`バックアップを作れませんでした: ${(err as Error).message}`);
  } finally {
    setStudio({ backingUp: false });
    refreshBackupInfo();
  }
}

/** 保存してあるものの数と大きさの見込み、すすめるお知らせを出し直す */
export async function refreshBackupInfo() {
  try {
    const { projects, history, own } = await readEverything();
    const last = await getSetting<{ at: number }>("lastBackup");
    const laterAt = (await getSetting<number>("backupLater")) ?? 0;
    // コードはよく縮む（実測でおよそ10分の1以下）。画像と音はほとんど縮まない
    const text = [...projects, ...history].reduce((n, o) => n + (o.code ?? "").length, 0);
    setStudio({
      backup: {
        works: projects.length,
        versions: history.length,
        own: own.length,
        size: own.reduce((n, a) => n + a.size, 0) + text / 10,
        lastAt: last?.at ?? null,
        due: backupDue(history, { lastAt: last?.at, laterAt, phone: isTouch }),
      },
    });
  } catch (err) {
    console.error(err);
  }
}

/** お知らせの「あとで」 */
export async function remindLater() {
  await setSetting("backupLater", Date.now()).catch(() => {});
  setStudio(({ backup }) => ({ backup: backup && { ...backup, due: 0 } }));
}

/** 全作品のバックアップを読み込む。今ある作品は消さずに合流させる */
export async function restoreAll(files: ZipFile[]) {
  const incoming = readBackup(files);
  await savePendingEdits();
  const plan = planRestore(await readEverything(), incoming);
  await writeRestored(plan);
  await refreshOwnAssets();
  await reloadProjects();
  // 開いている作品が新しくなったら、開き直す
  const { draft } = getStudio();
  const reopen = plan.projects.find((p) => p.key === draft.key);
  if (reopen && isMine(reopen)) await openProject(reopen);
  else if (reopen || !draft.key) await openOwnWork();
  reloadVersions();
  refreshBackupInfo();
  showTab("projects");
  const { added, updated, kept, both, own } = plan.counts;
  const lines = [
    added && `足した作品: ${added}`,
    updated && `バックアップのほうが新しかったので、置き換えた作品: ${updated}`,
    kept && `今のほうが新しいか同じなので、そのままの作品: ${kept}`,
    both && `両方で別々に変わっていたので、両方残した作品: ${both}`,
    own && `足したオリジナル素材: ${own}`,
  ].filter(Boolean);
  notify(`バックアップを読み込みました。\n${lines.map((l) => `・${l}`).join("\n")}`);
}
