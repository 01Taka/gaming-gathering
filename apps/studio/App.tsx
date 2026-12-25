// 制作ページの全体
import type { ReactNode } from "react";

import { readMeta } from "../../packages/shared/src/index.ts";
import { AssetEditor } from "./AssetEditor.tsx";
import { BackupRemind } from "./BackupArea.tsx";
import { ChoiceDialog } from "./ChoiceDialog.tsx";
import { CommentDialog } from "./CommentDialog.tsx";
import { hasFresh, useComments } from "./comments.ts";
import { DevEditor } from "./DevEditor.tsx";
import { FavoriteDialog } from "./FavoriteDialog.tsx";
import { cx, Tab, TabPanel, Tabs } from "./kit.tsx";
import { OwnAdd } from "./OwnAdd.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import { Picker } from "./Picker.tsx";
import { PlayPane } from "./PlayPane.tsx";
import { ProjectList } from "./ProjectList.tsx";
import { type TabName, useStudio } from "./state.ts";
import { StudentBadge, StudentDialog } from "./StudentId.tsx";
import { SubmitTab } from "./SubmitTab.tsx";
import { showTab, showView } from "./views.ts";

export function App() {
  const pane = useStudio((s) => s.pane);
  return (
    <div className="flex min-h-full flex-col lg:h-full">
      <Header />
      <main className="grid min-h-0 flex-1 gap-4 p-4 max-lg:block max-lg:px-safe-4 max-lg:pb-[calc(--spacing(6)+var(--nav)+env(safe-area-inset-bottom))] lg:grid-cols-[minmax(420px,1fr)_minmax(480px,1.25fr)]">
        <WorkPane className={cx(pane !== "work" && "max-lg:hidden")} />
        <PlayPane className={cx(pane !== "play" && "max-lg:hidden")} />
      </main>
      <PhoneNav />
      <StudentDialog />
      <PasteDialog />
      <FavoriteDialog />
      <CommentDialog />
      <ChoiceDialog />
      <Picker />
      <OwnAdd />
    </div>
  );
}

function Header() {
  const saveStatus = useStudio((s) => s.saveStatus);
  const title = useStudio((s) => readMeta(s.draft.code).title);
  const quietStatus = !saveStatus.startsWith("保存できません");
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-night px-4 py-2 text-white max-lg:py-1 max-lg:pt-[calc(--spacing(1)+env(safe-area-inset-top))]">
      <a className="font-bold text-white no-underline max-lg:hidden" href="../">
        Gaming Gathering
      </a>
      <span className="text-white/75 max-lg:hidden">制作ページ</span>
      {/* スマホの幅では1つの画面しか見えないので、どの作品を触っているかを出す */}
      <strong className="min-w-0 flex-1 truncate lg:hidden" id="phone-title">
        {title || "制作ページ"}
      </strong>
      <StudentBadge />
      <span
        id="save-status"
        className={cx("text-[13px] text-white/75", quietStatus && "max-lg:hidden")}
        aria-live="polite"
      >
        {saveStatus}
      </span>
      <a className="ml-auto text-white max-lg:py-2.5" href="../gallery.html">
        ギャラリー
      </a>
    </header>
  );
}

const TABS = [
  ["projects", "📁", "作品一覧", "作品"],
  ["prompt", "🛠", "開発エディタ", "作る"],
  ["library", "🎨", "素材エディタ", "素材"],
  ["submit", "📦", "保存・提出", "提出"],
] as const;

/** スマホの幅で、画面の下に出すメニュー。右側の画面（ゲームなど）は「遊ぶ」にまとめる */
function PhoneNav() {
  const { tab, pane, view, unread } = useStudio();
  const comments = useComments(hasFresh);
  const item = (icon: string, label: string, now: boolean, open: () => void, dot = false) => (
    <button
      key={label}
      type="button"
      className={cx(
        "relative flex flex-1 cursor-pointer flex-col items-center justify-center text-xs short:flex-row short:gap-1.5",
        now ? "font-bold text-accent" : "text-quiet",
      )}
      aria-current={now ? "page" : undefined}
      onClick={open}
    >
      <span className="text-xl/6" aria-hidden="true">
        {icon}
      </span>
      {label}
      {dot && <span className="absolute top-1.5 left-1/2 ml-3 size-2 rounded-full bg-danger" />}
    </button>
  );
  const [works, make, ...rest] = TABS.map(([name, icon, , label]) =>
    item(
      icon,
      label,
      pane === "work" && tab === name,
      () => showTab(name),
      name === "projects" && comments,
    ),
  );
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-10 box-content flex h-(--nav) border-t border-line bg-panel px-safe pb-[env(safe-area-inset-bottom)] lg:hidden"
      id="phone-nav"
      aria-label="画面の切り替え"
    >
      {works}
      {make}
      {item("🎮", "遊ぶ", pane === "play", () => showView(view), unread)}
      {rest}
    </nav>
  );
}

/** 左側: 作品一覧・開発エディタ・素材エディタ・保存と提出 */
function WorkPane({ className }: { className: string }) {
  const now = useStudio((s) => s.tab);
  const comments = useComments(hasFresh);
  const tab = (name: TabName, label: string) => (
    <Tab key={name} data-tab={name} selected={now === name} onClick={() => showTab(name)}>
      {label}
      {name === "projects" && comments && (
        <span
          className="ml-1.5 inline-block size-2 rounded-full bg-danger align-middle"
          role="img"
          aria-label="新しいコメントがあります"
        />
      )}
    </Tab>
  );
  // 子を縮めないのは、長い一覧があっても、上の切り替えがつぶれないように
  const panel = (name: TabName, content: ReactNode) => (
    <TabPanel className="gap-3 *:shrink-0" id={`tab-${name}`} hidden={now !== name}>
      {content}
    </TabPanel>
  );
  return (
    <section className={cx("flex min-h-0 min-w-0 flex-col gap-2.5", className)}>
      <BackupRemind />
      <div className="flex min-h-0 flex-1 flex-col">
        <Tabs className="max-lg:hidden">
          {TABS.map(([name, icon, label]) => tab(name, `${icon} ${label}`))}
        </Tabs>
        {panel("projects", <ProjectList />)}
        {panel("prompt", <DevEditor />)}
        {panel("library", <AssetEditor />)}
        {panel("submit", <SubmitTab />)}
      </div>
    </section>
  );
}
