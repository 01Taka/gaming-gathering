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
      {/* スマホの幅では、名前の右に「削除」、その下に説明と「開く」を並べ、文字の入る幅を広げる */}
      <div className="flex min-w-0 flex-1 items-center gap-3 max-lg:grid max-lg:grid-cols-[1fr_auto] max-lg:gap-x-1.5 max-lg:gap-y-0">
        <div className="min-w-0 flex-1 max-lg:contents">
          <strong className="block truncate">
            {title || (project.code.trim() ? "（タイトルなし）" : "（まだコードがありません）")}
          </strong>
          <span className="note max-lg:order-1">{facts.filter(Boolean).join("・")}</span>
        </div>
        <div className="flex flex-none gap-1.5 max-lg:contents">
          <Button
            size="small"
            look={current ? "plain" : "primary"}
            className={cx("max-lg:order-1 max-lg:self-end", current && "max-lg:hidden")}
          >
            {current ? "編集中" : "開く"}
          </Button>
          <Button
            size="small"
            className="text-danger max-lg:flex max-lg:size-10 max-lg:items-center max-lg:justify-center max-lg:justify-self-end max-lg:border-0 max-lg:bg-transparent max-lg:p-0"
            aria-label={`${title || "作品"}を削除`}
            onClick={(e) => {
              e.stopPropagation();
              removeProject(project);
            }}
          >
            <TrashIcon className="lg:hidden" />
            <span className="max-lg:hidden">削除</span>
          </Button>
        </div>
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

const TrashIcon = ({ className }: { className: string }) => (
  <svg
    className={className}
    viewBox="0 0 20 20"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 5.5h14M8 5.5V3h4v2.5M5 5.5l.8 11.5h8.4L15 5.5M8.3 9v5M11.7 9v5" />
  </svg>
);
