// 「📦 保存・提出」のタブ
import { useState } from "react";

import { readMeta, sanitizeSlug } from "../../packages/shared/src/index.ts";
import { BackupArea } from "./BackupArea.tsx";
import { DevArea } from "./DevArea.tsx";
import { hasMemberId, identityLabel } from "./identity.ts";
import { Button, cx } from "./kit.tsx";
import { useStudio } from "./state.ts";
import { NeedStudentId } from "./StudentId.tsx";
import { oneClickEnabled, type SubmitState } from "./submit.ts";
import { submitChecks } from "./submit-checks.ts";
import { submitWork } from "./submit-flow.ts";
import { SubmitStatus, useSubmitState } from "./SubmitStatus.tsx";
import { Tip } from "./Tip.tsx";
import { useCommit } from "./use-commit.ts";
import { editNames } from "./versions.ts";
import { downloadSubmission, openSubmitForm } from "./work-zip.ts";

export function SubmitTab() {
  const ready = useStudio((s) => hasMemberId(s.draft.memberId));
  return (
    <>
      <div className="row">
        <h2>提出する</h2>
        <Tip>
          提出した作品は、作者（メンバーID）の名前で MIT
          ライセンスとして公開されます（だれでも遊んだり、直したりできます）。
        </Tip>
      </div>
      {ready ? <SubmitReady /> : <NeedStudentId />}
      <BackupArea />
      <DevArea />
    </>
  );
}

function SubmitReady() {
  const state = useSubmitState();
  return (
    <div id="submit-ready">
      {oneClickEnabled() && state && <SubmitStatus state={state} />}
      <WorkNames />
      <Checks />
      {oneClickEnabled() && <OneClick state={state} />}
      <ManualSubmit />
    </div>
  );
}

/** メンバーID と、作品のフォルダに使う名前 */
function WorkNames() {
  const draft = useStudio((s) => s.draft);
  const { slug } = readMeta(draft.code);
  const field = useCommit(slug, (text) => editNames({ slug: sanitizeSlug(text) }));
  const noCode = !draft.code.trim();
  return (
    <div className="grid grid-cols-[6em_1fr] items-center gap-x-3 gap-y-2">
      <span>メンバーID</span>
      <div className="row">
        <code className="font-mono" id="member-id">
          {identityLabel(draft)}
        </code>
        <Tip>
          作者として公開される名前です。学籍番号から自動で決まり、学籍番号そのものは公開されません。（
          ）の中の学籍番号は、このページにだけ表示されます。間違っていたら右上から直せます。
        </Tip>
      </div>
      <label className="font-bold" htmlFor="game-slug">
        安全な名前
      </label>
      <div>
        <div className="row">
          <input
            id="game-slug"
            autoComplete="off"
            placeholder="例: cat-fish"
            disabled={noCode}
            {...field}
          />
          <Tip>
            タイトルを英語にした短い名前（半角の英小文字と -
            だけ）。提出した作品のフォルダ名「作品ID-安全な名前」に使います。作品ID（
            <code id="game-id">{draft.gameId || "まだありません"}</code>
            ）は作品ごとに制作ページが付ける目印で、変わりません。
          </Tip>
        </div>
        <small className="note" id="game-id-note">
          {noCode && "コードを貼ると入ります。"}
        </small>
      </div>
    </div>
  );
}

const MARKS = {
  ok: { mark: "✔", color: "text-ok" },
  warn: { mark: "!", color: "text-warn" },
  ng: { mark: "✖", color: "text-danger" },
};

function Checks() {
  const state = useStudio();
  // 開いているあいだだけ調べる
  const items = state.tab === "submit" ? submitChecks(state) : [];
  return (
    <ul
      className="my-3 flex flex-col gap-1 rounded-lg border border-line bg-bg px-3.5 py-3"
      id="checks"
    >
      {items.map(({ state, text }) => (
        <li key={text} className="flex">
          <span className={cx("w-[1.4em] flex-none font-bold", MARKS[state].color)}>
            {MARKS[state].mark}
          </span>
          {text}
        </li>
      ))}
    </ul>
  );
}

/** ワンクリック提出（中継の URL があるときだけ出す） */
function OneClick({ state }: { state: SubmitState | null }) {
  const [busy, setBusy] = useState(false);
  const last = useStudio((s) => s.draft.lastSubmit);
  const ver = useStudio((s) => readMeta(s.draft.code).ver);
  // 今の内容がもう届いていれば押せない。結果が届かないままのときは、送り直せる
  const done = state === "latest" ? "提出済み" : state === "sending" ? "チェック中…" : "";
  const locked = done && !last?.timeout;
  const label =
    state !== "changed"
      ? "🚀 提出する"
      : ver && last?.ver && ver !== last.ver
        ? `🚀 ver ${ver} を提出する`
        : "🚀 変更を提出する";
  async function submit() {
    setBusy(true);
    try {
      await submitWork();
    } finally {
      setBusy(false);
      // 結果は、いちばん上に出る
      document.getElementById("submit-status")?.scrollIntoView({ block: "nearest" });
    }
  }
  return (
    <div className="my-3" id="oneclick">
      <div className="row">
        <Button
          look="primary"
          size="big"
          id="oneclick-submit"
          disabled={busy || Boolean(locked)}
          onClick={submit}
        >
          {locked ? done : label}
        </Button>
        <Tip>
          押すと、作品がサークルに届きます。自動のチェックに通ると、数分でギャラリーに載ります（文化祭のセットに入っている作品などは、先輩が確かめてから載ります）。
          <br />
          はじめて提出すると、この作品の「鍵」がこのブラウザに保存されます。出し直しは、このブラウザから押してください（別のPCでは、「ZIPで保存」したバックアップを読み込んでから）。
        </Tip>
      </div>
    </div>
  );
}

/** ZIP と GitHub での提出。ワンクリック提出があるときは、「別の方法」としてたたむ */
function ManualSubmit() {
  const steps = (
    <ol className="flex list-decimal flex-col gap-2 pl-6">
      <li>
        <Button look="primary" id="download-zip" onClick={downloadSubmission}>
          提出用ZIPをダウンロード
        </Button>
      </li>
      <li>
        <span className="row">
          <Button id="open-form" onClick={openSubmitForm}>
            GitHub の提出フォームを開く
          </Button>
          <Tip>
            GitHub にログインしてから開きます。GitHub
            アカウントがない人は、ダウンロードしたZIPを先輩に渡してください（Googleフォームは準備中）。
          </Tip>
        </span>
      </li>
      <li>
        フォームの「ZIPファイル」欄に、ダウンロードしたZIPをドラッグして「Create」を押します。
        数分で自動チェックの結果がコメントされます。
      </li>
    </ol>
  );
  if (!oneClickEnabled()) return steps;
  return (
    <details id="manual-submit">
      <summary className="mb-2 text-quiet" id="manual-submit-summary">
        ZIP と GitHub で提出する（別の方法）
      </summary>
      {steps}
    </details>
  );
}
