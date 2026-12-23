// 「📦 保存・提出」のタブ
import { useState } from "react";

import { readMeta, sanitizeSlug } from "../../packages/shared/src/index.ts";
import { BackupArea } from "./BackupArea.tsx";
import { DevArea } from "./DevArea.tsx";
import { hasMemberId, identityLabel } from "./identity.ts";
import { useStudio } from "./state.ts";
import { NeedStudentId } from "./StudentId.tsx";
import { oneClickEnabled } from "./submit.ts";
import { submitChecks } from "./submit-checks.ts";
import { submitWork } from "./submit-flow.ts";
import { SubmitResult } from "./SubmitResult.tsx";
import { Tip } from "./Tip.tsx";
import { useCommit } from "./use-commit.ts";
import { editNames } from "./versions.ts";
import { downloadSubmission, openSubmitForm } from "./work-zip.ts";

export function SubmitTab() {
  const ready = useStudio((s) => hasMemberId(s.draft.memberId));
  return (
    <>
      <div className="head">
        <h2>提出する</h2>
        <Tip>
          提出した作品は、作者（メンバーID）の名前で MIT
          ライセンスとして公開されます（だれでも遊んだり、直したりできます）。
        </Tip>
      </div>
      {ready ? (
        <div id="submit-ready">
          <WorkNames />
          <Checks />
          {oneClickEnabled() && <OneClick />}
          <ManualSubmit />
        </div>
      ) : (
        <NeedStudentId />
      )}
      <BackupArea />
      <DevArea />
    </>
  );
}

/** メンバーID と、作品のフォルダに使う名前 */
function WorkNames() {
  const draft = useStudio((s) => s.draft);
  const { slug } = readMeta(draft.code);
  const field = useCommit(slug, (text) => editNames({ slug: sanitizeSlug(text) }));
  const noCode = !draft.code.trim();
  return (
    <div className="form-grid">
      <span>メンバーID</span>
      <div className="row">
        <code id="member-id">{identityLabel(draft)}</code>
        <Tip>
          作者として公開される名前です。学籍番号から自動で決まり、学籍番号そのものは公開されません。（
          ）の中の学籍番号は、このページにだけ表示されます。間違っていたら右上から直せます。
        </Tip>
      </div>
      <label htmlFor="game-slug">安全な名前</label>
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
        <small id="game-id-note">{noCode && "コードを貼ると入ります。"}</small>
      </div>
    </div>
  );
}

function Checks() {
  const state = useStudio();
  // 開いているあいだだけ調べる
  const items = state.tab === "submit" ? submitChecks(state) : [];
  return (
    <ul className="checks" id="checks">
      {items.map(({ state, text }) => (
        <li key={text} className={state}>
          {text}
        </li>
      ))}
    </ul>
  );
}

/** ワンクリック提出（中継の URL があるときだけ出す） */
function OneClick() {
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await submitWork();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="oneclick" id="oneclick">
      <div className="row">
        <button
          type="button"
          className="primary big"
          id="oneclick-submit"
          disabled={busy}
          onClick={submit}
        >
          🚀 提出する
        </button>
        <Tip>
          押すと、作品がサークルに届きます。自動のチェックに通ると、先輩が遊んで確かめてからギャラリーに載ります。
          <br />
          はじめて提出すると、この作品の「鍵」がこのブラウザに保存されます。出し直しは、このブラウザから押してください（別のPCでは、「ZIPで保存」したバックアップを読み込んでから）。
        </Tip>
      </div>
      <SubmitResult />
    </div>
  );
}

/** ZIP と GitHub での提出。ワンクリック提出があるときは、「別の方法」としてたたむ */
function ManualSubmit() {
  const steps = (
    <ol className="howto">
      <li>
        <button type="button" className="primary" id="download-zip" onClick={downloadSubmission}>
          提出用ZIPをダウンロード
        </button>
      </li>
      <li>
        <span className="row">
          <button type="button" id="open-form" onClick={openSubmitForm}>
            GitHub の提出フォームを開く
          </button>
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
    <details className="manual-submit" id="manual-submit">
      <summary id="manual-submit-summary">ZIP と GitHub で提出する（別の方法）</summary>
      {steps}
    </details>
  );
}
