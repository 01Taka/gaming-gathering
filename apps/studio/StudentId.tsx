// 学籍番号を入れるところ: 右上の表示、聞く画面、「保存・提出」の中の入力欄
import { type FormEvent, useEffect, useRef, useState } from "react";

import { type MemberIdResult, toMemberId } from "../../packages/shared/src/index.ts";
import { hasMemberId, identityLabel, setIdentity } from "./identity.ts";
import { getStudio, setStudio, useStudio } from "./state.ts";
import { toast } from "./ui.js";

/** 右上の表示。押すと入れ直せる */
export function StudentBadge() {
  const draft = useStudio((s) => s.draft);
  const ok = hasMemberId(draft.memberId);
  return (
    <button
      type="button"
      id="student-badge"
      className={ok ? "student-badge" : "student-badge missing"}
      onClick={() => setStudio({ askingId: true })}
    >
      {ok ? `メンバーID: ${identityLabel(draft)}` : "⚠ 学籍番号が未入力"}
    </button>
  );
}

const BAD_ID =
  "使えない文字が入っています。学籍番号を半角の英字と数字で入れてください（例: A26123）";

/** 学籍番号の入力。入力中は、メンバーIDがどうなるかを見せる */
function useStudentIdInput(initial: string, emptyError: string, done?: () => void) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [found, setFound] = useState<MemberIdResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let old = false; // 入力が進んでいたら、古い結果は出さない
    toMemberId(value).then((r) => !old && setFound(r));
    return () => {
      old = true;
    };
  }, [value]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim() || !(await setIdentity(value))) {
      setError(value.trim() ? BAD_ID : emptyError);
      input.current?.focus();
      return;
    }
    done?.();
    toast(`メンバーIDは ${getStudio().draft.memberId} です`);
  }

  const unusual = "（いつもと違う形の学籍番号なので、別の作り方で決めました）";
  return {
    submit,
    error,
    preview:
      found?.memberId && `メンバーID: ${found.memberId}${found.kind === "fallback" ? unusual : ""}`,
    inputProps: {
      ref: input,
      value,
      autoComplete: "off",
      placeholder: "例: A26123",
      "aria-label": "学籍番号",
      onChange: (e: { target: HTMLInputElement }) => {
        setValue(e.target.value);
        setError("");
      },
    },
  };
}

/** 学籍番号を聞く画面（はじめて開いたときと、右上を押したとき） */
export function StudentDialog() {
  const asking = useStudio((s) => s.askingId);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => setStudio({ askingId: false });
  useEffect(() => {
    if (asking) dialog.current?.showModal();
    else dialog.current?.close();
  }, [asking]);
  return (
    <dialog id="student-dialog" ref={dialog} onClose={close}>
      {asking && <StudentForm close={close} />}
    </dialog>
  );
}

function StudentForm({ close }: { close: () => void }) {
  const { studentId, memberId } = getStudio().draft; // メンバーIDを直接入れた人はそれを出す
  const { submit, error, preview, inputProps } = useStudentIdInput(
    studentId || memberId,
    "学籍番号を入れてください。今入れないときは「あとで入力する」を押します。",
    close,
  );
  return (
    <form id="student-form" onSubmit={submit}>
      <h2>学籍番号を入れてください</h2>
      <p>
        学籍番号から、作者として公開される「メンバーID」（例:
        2026-maple-otter）が自動で決まります。学籍番号そのものは公開されません。このPCのこのブラウザに保存されるので、次からは入れなくて大丈夫です。
      </p>
      <input id="student-dialog-input" {...inputProps} />
      <p className="member-preview" id="student-dialog-preview" aria-live="polite">
        {preview}
      </p>
      {error && (
        <p className="error" id="student-dialog-error">
          {error}
        </p>
      )}
      <div className="row">
        <button type="submit" className="primary" id="student-dialog-ok">
          はじめる
        </button>
        <button type="button" id="student-dialog-later" onClick={close}>
          あとで入力する
        </button>
      </div>
      <small>
        右上の表示からいつでも変えられます。部員からメンバーIDを受け取った人は、学籍番号の代わりにそのメンバーIDを入れてください。
      </small>
    </form>
  );
}

/** 「保存・提出」で、学籍番号がまだないときに提出の代わりに出す */
export function NeedStudentId() {
  const memberId = useStudio((s) => s.draft.memberId);
  return hasMemberId(memberId) ? null : <NeedStudentIdForm />;
}

function NeedStudentIdForm() {
  const { submit, error, preview, inputProps } = useStudentIdInput(
    "",
    "学籍番号を入れてください。",
  );
  return (
    <form className="need-id" id="submit-need-id" onSubmit={submit}>
      <p>
        提出するには学籍番号が必要です。学籍番号から、作者として公開される「メンバーID」が自動で決まります（学籍番号そのものは公開されません）。
      </p>
      <div className="row">
        <input id="submit-id-input" {...inputProps} />
        <button type="submit" className="primary">
          決定
        </button>
      </div>
      <p className="member-preview" id="submit-id-preview" aria-live="polite">
        {preview}
      </p>
      {error && (
        <p className="error" id="submit-id-error">
          {error}
        </p>
      )}
    </form>
  );
}
