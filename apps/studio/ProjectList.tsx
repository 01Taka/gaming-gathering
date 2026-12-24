import { readMeta } from "../../packages/shared/src/index.ts";
import { ownIdsOf } from "./asset-state.ts";
import type { Project } from "./db.ts";
import { Button, cx, Heading } from "./kit.tsx";
import { openProject, removeProject, startNewDraft } from "./projects.ts";
import { getStudio, useStudio } from "./state.ts";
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
  if (!projects.length) return <FirstWork />;
  return (
    <>
      <Heading
        title="作品一覧"
        tip={
          <>
            このPCのこのブラウザに保存されている作品です。作品ごとに、コード・素材・これまでのバージョン・開発エディタに書いた文章が残ります。
            <br />
            「＋ 新しい作品を作る」のあと、はじめてコードを「📋
            貼り付けて実行」したときに作品ができます。
          </>
        }
      >
        <Button look="primary" id="new-project" onClick={start}>
          ＋ 新しい作品を作る
        </Button>
      </Heading>
      <ul className="flex flex-col gap-2" id="project-list">
        {projects.map((p) => (
          <ProjectCard key={p.key} project={p} current={p.key === key} />
        ))}
      </ul>
    </>
  );
}

/** 作品がまだないとき: 最初にすることを1つだけ出す */
function FirstWork() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
      <p className="font-heading text-2xl">はじめてのゲームを作ろう</p>
      <Button look="primary" size="big" id="new-project" onClick={start}>
        ＋ 作りたいゲームを書く
      </Button>
    </div>
  );
}

function ProjectCard({ project, current }: { project: Project; current: boolean }) {
  const { title, ver } = readMeta(project.code);
  const facts = [
    ver !== null && `ver ${ver}`,
    `オリジナル素材 ${ownIdsOf(project).length} 個`,
    project.updatedAt && `更新 ${shortTime(project.updatedAt)}`,
    project.copyOf && "バックアップから足した別の版",
  ];
  // カードのどこを押しても開く
  return (
    <li
      className={cx(
        "flex cursor-pointer items-center gap-3 rounded-lg border p-2 hover:border-accent",
        current ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-panel",
      )}
      aria-current={current || undefined}
      onClick={() => open(project)}
    >
      <Cover image={project.cover?.image} />
      <div className="min-w-0 flex-1">
        <strong className="block truncate">
          {title || (project.code.trim() ? "（タイトルなし）" : "（まだコードがありません）")}
        </strong>
        <span className="note">{facts.filter(Boolean).join("・")}</span>
      </div>
      <div className="flex flex-none gap-1.5">
        <Button size="small" look={current ? "plain" : "primary"}>
          {current ? "編集中" : "開く"}
        </Button>
        <Button
          size="small"
          className="text-danger"
          onClick={(e) => {
            e.stopPropagation();
            removeProject(project);
          }}
        >
          削除
        </Button>
      </div>
    </li>
  );
}

/** 作品のサムネイル。まだなければ、ギャラリーと同じ紺色 */
function Cover({ image }: { image?: string }) {
  const shape = "aspect-video w-28 flex-none rounded-md";
  if (image) return <img className={cx(shape, "object-cover")} src={image} alt="" />;
  return <div className={cx(shape, "bg-linear-to-b from-(--cover-top) to-(--cover-bottom)")} />;
}
