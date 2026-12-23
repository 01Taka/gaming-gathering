import { readMeta } from "../../packages/shared/src/index.ts";
import { ownIdsOf } from "./asset-state.ts";
import type { Project } from "./db.ts";
import { openProject, removeProject, startNewDraft } from "./projects.ts";
import { getStudio, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";
import { toast } from "./ui.ts";
import { shortTime } from "./versions.ts";
import { showTab } from "./views.ts";

/** 「＋ 新しい作品を作る」 */
async function start() {
  if (getStudio().draft.key) await startNewDraft();
  showTab("prompt");
  toast(
    "作りたいゲームを書いて文章をコピーし、AI のコードを「📋 貼り付けて実行」すると作品ができます",
  );
}

/** 作品を開く。編集中の作品なら、開発エディタに移動するだけ */
async function open(p: Project) {
  if (p.key !== getStudio().draft.key) await openProject(p);
  showTab("prompt");
}

/** 📁 作品一覧 */
export function ProjectList() {
  const projects = useStudio((s) => s.projects);
  const key = useStudio((s) => s.draft.key);
  useStudio((s) => s.assetsRead); // 素材の数が変わる
  return (
    <>
      <div className="head">
        <h2>作品一覧</h2>
        <Tip>
          このPCのこのブラウザに保存されている作品です。作品ごとに、コード・素材・これまでのバージョン・開発エディタに書いた文章が残ります。
          <br />
          「＋ 新しい作品を作る」のあと、はじめてコードを「📋
          貼り付けて実行」したときに作品ができます。
        </Tip>
      </div>
      <div className="row">
        <button type="button" className="primary" id="new-project" onClick={start}>
          ＋ 新しい作品を作る
        </button>
      </div>
      <ul className="projects" id="project-list">
        {projects.map((p) => (
          <ProjectCard
            key={p.key}
            project={p}
            current={p.key === key}
            open={() => open(p)}
            remove={() => removeProject(p)}
          />
        ))}
      </ul>
    </>
  );
}

function ProjectCard(props: {
  project: Project;
  current: boolean;
  open: () => void;
  remove: () => void;
}) {
  const { project, current, open, remove } = props;
  const { title, ver } = readMeta(project.code);
  const facts = [
    ver !== null && `ver ${ver}`,
    `オリジナル素材 ${ownIdsOf(project).length} 個`,
    project.updatedAt && `更新 ${shortTime(project.updatedAt)}`,
    project.copyOf && "バックアップから足した別の版",
  ];
  // カードのどこを押しても開く
  return (
    <li className={current ? "project current" : "project"} onClick={open}>
      <div className="info">
        <strong>
          {title || (project.code.trim() ? "（タイトルなし）" : "（まだコードがありません）")}
        </strong>
        <span className="meta">{facts.filter(Boolean).join("・")}</span>
      </div>
      <div className="actions">
        <button type="button" className={current ? undefined : "primary"}>
          {current ? "編集中" : "開く"}
        </button>
        <button
          type="button"
          className="danger-quiet"
          onClick={(e) => {
            e.stopPropagation();
            remove();
          }}
        >
          削除
        </button>
      </div>
    </li>
  );
}
