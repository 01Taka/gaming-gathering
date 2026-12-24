import { readMeta } from "../../packages/shared/src/index.ts";
import { ownIdsOf } from "./asset-state.ts";
import type { Project } from "./db.ts";
import { FavoriteButton } from "./FavoriteDialog.tsx";
import { postedWorks } from "./favorites.ts";
import { Button, cx, Heading } from "./kit.tsx";
import { isMine, ownerOf } from "./owner.ts";
import { openWork, removeProject, startNewDraft } from "./projects.ts";
import { getStudio, useStudio } from "./state.ts";
import { isPending } from "./submit.ts";
import { moveWork } from "./submit-flow.ts";
import { toast } from "./ui.ts";
import { shortTime } from "./versions.ts";
import { showTab } from "./views.ts";
import { WorkImage } from "./WorkImage.tsx";

/** 「＋ 新しい作品を作る」 */
async function start() {
  if (getStudio().draft.key) await startNewDraft();
  showTab("prompt");
  toast(
    "作りたいゲームを書いて文章をコピーし、AI のコードを「📋 貼り付けて実行」すると作品ができます",
  );
}

/** 作品を開いて、開発エディタに移る */
async function open(p: Project) {
  if (p.key === getStudio().draft.key || (await openWork(p))) showTab("prompt");
}

/** 📁 作品一覧 */
export function ProjectList() {
  const studio = useStudio();
  const { projects } = studio;
  const key = useStudio((s) => s.draft.key);
  useStudio((s) => s.assetsRead); // 素材の数が変わる
  const { memberId } = studio.draft;
  // 学籍番号を入れる前は分けない（開くときに、その作品のIDに切り替えるか聞く）
  const mine = projects.filter((p) => !memberId || isMine(p, memberId));
  const others = projects.filter((p) => !mine.includes(p));
  if (!projects.length) return <FirstWork />;
  const favorites = new Set(
    postedWorks(studio)
      .filter((w) => w.favorite)
      .map((w) => w.gameId),
  );
  return (
    <>
      <Heading
        title={memberId ? `${memberId} の作品` : "作品一覧"}
        tip={
          <>
            今のメンバーIDで作った、このブラウザに保存されている作品です。作品ごとに、コード・素材・これまでのバージョン・開発エディタに書いた文章が残ります。
            <br />
            「＋ 新しい作品を作る」のあと、はじめてコードを「📋
            貼り付けて実行」したときに作品ができます。
          </>
        }
      >
        <FavoriteButton />
        <Button look="primary" id="new-project" onClick={start}>
          ＋ 新しい作品を作る
        </Button>
      </Heading>
      <ul className="flex flex-col gap-2" id="project-list">
        {mine.map((p) => (
          <ProjectCard
            key={p.key}
            project={p}
            current={p.key === key}
            favorite={Boolean(p.submitKey) && favorites.has(p.gameId)}
          />
        ))}
      </ul>
      {!mine.length && <p className="note">まだ作品がありません。</p>}
      {others.length > 0 && <OtherWorks key={memberId} works={others} open={!mine.length} />}
    </>
  );
}

/** ほかのメンバーIDの作品。学籍番号を入れ間違えた人が、消えたと思わないように出す */
function OtherWorks({ works, open }: { works: Project[]; open: boolean }) {
  return (
    <details className="mt-5" id="other-projects" open={open}>
      <summary className="cursor-pointer py-1.5 font-bold">ほかのIDの作品 {works.length}本</summary>
      <ul className="mt-2 flex flex-col gap-2">
        {works.map((p) => (
          <ProjectCard key={p.key} project={p} other />
        ))}
      </ul>
    </details>
  );
}

/** 「このIDに移す」。移しているあいだは押せない */
function MoveButton({ project }: { project: Project }) {
  const last = project.lastSubmit;
  const moving = last?.kind === "move" && isPending(last.state) && !last.timeout;
  return (
    <Button
      size="small"
      className="max-lg:col-span-2 max-lg:row-start-3 max-lg:mt-1 max-lg:justify-self-start"
      disabled={moving}
      onClick={(e) => {
        e.stopPropagation();
        moveWork(project);
      }}
    >
      {moving ? "移しています…" : "このIDに移す"}
    </Button>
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

function ProjectCard(props: {
  project: Project;
  current?: boolean;
  favorite?: boolean;
  /** ほかのIDの作品 */
  other?: boolean;
}) {
  const { project, current, favorite, other } = props;
  const canMove = useStudio((s) => Boolean(s.draft.memberId)) && other;
  const { title, ver } = readMeta(project.code);
  const facts = [
    other && ownerOf(project),
    favorite && "★ 自信作",
    ver !== null && `ver ${ver}`,
    !other && `オリジナル素材 ${ownIdsOf(project).length} 個`,
    !other && project.updatedAt && `更新 ${shortTime(project.updatedAt)}`,
    project.copyOf && "バックアップから足した別の版",
  ];
  // カードのどこを押しても開く
  return (
    <li
      className={cx(
        "relative flex cursor-pointer items-center gap-3 rounded-lg border p-2 hover:border-accent",
        current ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-panel",
      )}
      aria-current={current || undefined}
      onClick={() => open(project)}
    >
      <WorkImage image={project.cover?.image} />
      {/* スマホの幅では、名前の右に「削除」、その下に説明だけを出し、文字の入る幅を広げる。
          カードを押せば開くので「開く」は見せず、読み上げのためにだけ残す */}
      <div className="flex min-w-0 flex-1 items-center gap-3 max-lg:grid max-lg:grid-cols-[1fr_auto] max-lg:gap-x-1.5 max-lg:gap-y-0">
        <div className="min-w-0 flex-1 max-lg:contents">
          <strong className="block truncate">
            {title || (project.code.trim() ? "（タイトルなし）" : "（まだコードがありません）")}
          </strong>
          <span className="note max-lg:col-span-2 max-lg:row-start-2">
            {facts.filter(Boolean).join("・")}
          </span>
        </div>
        <div className="flex flex-none gap-1.5 max-lg:contents">
          {canMove && <MoveButton project={project} />}
          <Button
            size="small"
            look={current || other ? "plain" : "primary"}
            className="max-lg:sr-only"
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
