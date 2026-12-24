// 制作ページの始まり: 画面を出し、このブラウザに保存してあるものを読む
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { loadLibrary, refreshOwnAssets } from "./asset-store.ts";
import { refreshBackupInfo } from "./backup-all.ts";
import { askPersist, getSetting, listProjects } from "./db.ts";
import type { Favorites } from "./favorites.ts";
import { flush } from "./feedback.ts";
import { runGame, takeShot } from "./game.ts";
import { hasMemberId, setIdentity } from "./identity.ts";
import { isMine } from "./owner.ts";
import { lastPlace, returnTo } from "./place.ts";
import { openProject, startNewDraft } from "./projects.ts";
import { type CopiedForm, getStudio, setDraft, setStudio, useStudio } from "./state.ts";
import { resumeWaiting } from "./submit-flow.ts";
import { fresh, toast } from "./ui.ts";
import { showTab } from "./views.ts";
import { preparePendingId } from "./work-ids.ts";

const setting = <T,>(name: string) => getSetting<T>(name).catch(() => undefined);

async function start() {
  loadLibrary();
  loadGuide();
  try {
    await refreshOwnAssets();
  } catch (err) {
    console.error(err);
    toast("オリジナル素材を読み込めませんでした。ページを再読み込みしてください", 8000, {
      warn: true,
    });
  }
  setStudio({
    newForm: (await setting<Record<string, string>>("newPrompt")) || {},
    copiedForm: (await setting<CopiedForm>("lastCopiedForm")) ?? null,
    autoClear: (await setting("autoClearForm")) !== false,
    sendFeedback: (await setting("sendFeedback")) !== false,
    pendingId: (await setting<string>("pendingGameId")) || "",
    favorites: (await setting<Favorites>("favorites")) ?? null,
    projects: await listProjects().catch(() => []),
  });
  const studentId = (await setting<string>("studentId")) || "";
  setDraft({ studentId, memberId: (await setting<string>("memberId")) || "" });
  // 前の版で学籍番号だけを保存していた人は、ここでメンバーIDを作る
  if (!hasMemberId() && studentId) await setIdentity(studentId);
  flush().catch(() => {}); // 前に送れなかったものを送る

  const { projects } = getStudio();
  const place = lastPlace();
  // ほかのIDの作品は、押して切り替えるまで開かない
  const mine = projects.filter((p) => isMine(p));
  const back = mine.find((p) => p.key === place?.key);
  if (place && (back || !place.key)) {
    await (back ? openProject(back) : startNewDraft());
    returnTo(place);
  } else {
    const last = await setting<string>("lastProject");
    const first = mine.find((p) => p.key === last) ?? mine[0];
    await (first ? openProject(first) : startNewDraft());
    showTab(projects.length > (first ? 1 : 0) ? "projects" : "prompt");
  }
  // 移しているあいだにページを閉じた作品は、開かなくても続きを待つ
  for (const p of projects) if (p.lastSubmit?.kind === "move") resumeWaiting(p);
  if (!hasMemberId()) setStudio({ askingId: true });
  refreshBackupInfo();
  askPersist();
}

async function loadGuide() {
  try {
    const res = await fetch(fresh("guide.md"));
    setStudio({ guide: await res.text() });
  } catch {
    toast("説明書を読み込めませんでした。ページを再読み込みしてください。", 8000, { warn: true });
  }
}

useStudio.subscribe((now, before) => {
  if (now.projects !== before.projects) preparePendingId();
  if (now.versions !== before.versions) refreshBackupInfo();
});

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    runGame();
    return;
  }
  // ゲームの外を押していても、X キーで撮れるように（ゲームの中で押した分は play.html が受け取る）
  if (e.code !== "KeyX" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.target instanceof Element && e.target.closest("input, textarea, select, dialog")) return;
  if (getStudio().view === "game") takeShot();
});

createRoot(document.getElementById("app")!).render(<App />);
start();
