// 制作ページの全体
import type { ReactNode } from "react";

import { AssetEditor } from "./AssetEditor.tsx";
import { BackupRemind } from "./BackupArea.tsx";
import { ChoiceDialog } from "./ChoiceDialog.tsx";
import { DevEditor } from "./DevEditor.tsx";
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
    <>
      <Header />
      <main className="layout">
        <WorkPane />
        <PlayPane />
      </main>
      <StudentDialog />
      <PasteDialog />
      <ChoiceDialog />
      <Picker />
      <OwnAdd />
    </>
  );
}

function Header() {
  const saveStatus = useStudio((s) => s.saveStatus);
  return (
    <header className="top">
      <a className="logo" href="../">
        Gaming Gathering
      </a>
      <span className="page-name">制作ページ</span>
      <span id="save-status" className="save-status" aria-live="polite">
        {saveStatus}
      </span>
      <StudentBadge />
      <nav className="top-links">
        <a href="../gallery.html">ギャラリー</a>
      </nav>
    </header>
  );
}

/** 左側: 作品一覧・開発エディタ・素材エディタ・保存と提出 */
function WorkPane() {
  const now = useStudio((s) => s.tab);
  const tab = (name: TabName, label: string) => (
    <button
      type="button"
      role="tab"
      data-tab={name}
      aria-selected={now === name}
      onClick={() => showTab(name)}
    >
      {label}
    </button>
  );
  const panel = (name: TabName, content: ReactNode) => (
    <div className="panel" id={`tab-${name}`} role="tabpanel" hidden={now !== name}>
      {content}
    </div>
  );
  return (
    <section className="work">
      <nav className="tabs" role="tablist">
        {tab("projects", "📁 作品一覧")}
        {tab("prompt", "🛠 開発エディタ")}
        {tab("library", "🎨 素材エディタ")}
        {tab("submit", "📦 保存・提出")}
      </nav>
      <BackupRemind />
      {panel("projects", <ProjectList />)}
      {panel("prompt", <DevEditor />)}
      {panel("library", <AssetEditor />)}
      {panel("submit", <SubmitTab />)}
    </section>
  );
}
