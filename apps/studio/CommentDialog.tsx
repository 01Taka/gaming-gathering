// 遊んだ人からのコメントを読む画面と、それを開くボタン
import { COMMENT_KINDS } from "../site/comment-kinds.ts";
import {
  closeComments,
  commentsOf,
  copyRequest,
  hideComment,
  openComments,
  useComments,
  type WorkComment,
} from "./comments.ts";
import { Button, cx, Heading } from "./kit.tsx";
import { Modal } from "./Modal.tsx";
import { shortTime } from "./versions.ts";

/** 作品一覧のカードに出すボタン。コメントがなければ出さない */
export function CommentButton({ gameId, title }: { gameId: string; title: string }) {
  const comments = useComments();
  const { list, fresh } = commentsOf(comments, gameId);
  if (!list.length) return null;
  return (
    <div className="mt-1 max-lg:col-span-2 max-lg:row-start-3">
      <Button
        size="small"
        className={cx(fresh > 0 && "border-accent font-bold text-accent")}
        data-ui="comments"
        onClick={(e) => {
          e.stopPropagation(); // カードを押したことにしない
          openComments(gameId, title);
        }}
      >
        💬 {fresh ? `新しいコメント ${fresh}` : `コメント ${list.length}`}
      </Button>
    </div>
  );
}

export function CommentDialog() {
  const open = useComments((s) => s.open);
  return (
    <Modal
      id="comment-dialog"
      open={open !== null}
      onClose={closeComments}
      labelledBy="comments-title"
    >
      {open && <CommentList {...open} />}
    </Modal>
  );
}

function CommentList({ gameId, title, seen }: { gameId: string; title: string; seen: number }) {
  const comments = useComments();
  const { list } = commentsOf(comments, gameId);
  return (
    <>
      <Heading
        title={<span id="comments-title">「{title}」へのコメント</span>}
        tip={
          <>
            ギャラリーで遊んだ部員からのコメントです。あなたと管理者だけが読めます。
            <br />
            困ったコメントは「消す」で消せます。続くときは部員に知らせてください。
          </>
        }
      />
      <ul className="my-3 flex max-h-[60vh] flex-col gap-2 overflow-auto p-0.5">
        {list.map((c) => (
          <Item key={c.id} comment={c} gameId={gameId} fresh={c.at > seen} />
        ))}
      </ul>
      {!list.length && <p className="note mb-3">コメントはもうありません。</p>}
      <Button onClick={closeComments}>閉じる</Button>
    </>
  );
}

function Item(props: { comment: WorkComment; gameId: string; fresh: boolean }) {
  const { comment, gameId, fresh } = props;
  const { kind, text, ver, result, device, from, at } = comment;
  const facts = [shortTime(at), ver && `ver ${ver}`, result, device];
  return (
    <li
      className={cx(
        "rounded-lg border px-3.5 py-3",
        fresh ? "border-accent bg-accent-soft" : "border-line bg-panel",
      )}
    >
      <strong className="text-sm">
        {COMMENT_KINDS[kind]}
        {fresh && <span className="ml-2 text-accent">新しい</span>}
      </strong>
      <p className="my-1 wrap-anywhere whitespace-pre-wrap">{text}</p>
      <p className="note">
        {facts.filter(Boolean).join("・")}
        {from && (
          <>
            <br />
            {from} と名乗っています
          </>
        )}
      </p>
      <div className="row mt-2">
        {kind !== "good" && (
          <Button size="small" onClick={() => copyRequest(comment)}>
            📋 AIに頼む文をコピー
          </Button>
        )}
        <Button
          size="small"
          className="ml-auto text-danger"
          onClick={() => hideComment(gameId, comment)}
        >
          消す
        </Button>
      </div>
    </li>
  );
}
