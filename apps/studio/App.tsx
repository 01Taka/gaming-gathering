// 制作ページの全体
import type { ReactNode } from "react";

import { AssetEditor } from "./AssetEditor.tsx";
import { BackupRemind } from "./BackupArea.tsx";
import { ChoiceDialog } from "./ChoiceDialog.tsx";
import { DevEditor } from "./DevEditor.tsx";
import { Tab, TabPanel, Tabs } from "./kit.tsx";
import { OwnAdd } from "./OwnAdd.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import { Picker } from "./Picker.tsx";
import { PlayPane } from "./PlayPane.tsx";
import { ProjectList } from "./ProjectList.tsx";
import { type TabName, useStudio } from "./state.ts";
import { StudentBadge, StudentDialog } from "./StudentId.tsx";
import { SubmitTab } from "./SubmitTab.tsx";
import { showTab } from "./views.ts";

export function App() {
  return (
    <div className="flex min-h-full flex-col lg:h-full">
      <Header />
      <main className="grid min-h-0 flex-1 gap-4 p-4 lg:grid-cols-[minmax(420px,1fr)_minmax(480px,1.25fr)]">
        <WorkPane />
        <PlayPane />
      </main>
      <StudentDialog />
      <PasteDialog />
      <ChoiceDialog />
      <Picker />
      <OwnAdd />
    </div>
  );
}

function Header() {
  const saveStatus = useStudio((s) => s.saveStatus);
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-night px-4 py-2 text-white">
      <a className="font-bold text-white no-underline" href="../">
        Gaming Gathering
      </a>
      <span className="text-white/75">制作ページ</span>
      <StudentBadge />
      <span id="save-status" className="text-[13px] text-white/75" aria-live="polite">
        {saveStatus}
      </span>
      <a className="ml-auto text-white" href="../gallery.html">
        ギャラリー
      </a>
    </header>
  );
}

/** 左側: 作品一覧・開発エディタ・素材エディタ・保存と提出 */
function WorkPane() {
  const now = useStudio((s) => s.tab);
  const tab = (name: TabName, label: string) => (
    <Tab data-tab={name} selected={now === name} onClick={() => showTab(name)}>
      {label}
    </Tab>
  );
  // 子を縮めないのは、長い一覧があっても、上の切り替えがつぶれないように
  const panel = (name: TabName, content: ReactNode) => (
    <TabPanel className="gap-3 *:shrink-0" id={`tab-${name}`} hidden={now !== name}>
      {content}
    </TabPanel>
  );
  return (
    <section className="flex min-h-0 min-w-0 flex-col gap-2.5">
      <BackupRemind />
      <div className="flex min-h-0 flex-1 flex-col">
        <Tabs>
          {tab("projects", "📁 作品一覧")}
          {tab("prompt", "🛠 開発エディタ")}
          {tab("library", "🎨 素材エディタ")}
          {tab("submit", "📦 保存・提出")}
        </Tabs>
        {panel("projects", <ProjectList />)}
        {panel("prompt", <DevEditor />)}
        {panel("library", <AssetEditor />)}
        {panel("submit", <SubmitTab />)}
      </div>
    </section>
  );
}
