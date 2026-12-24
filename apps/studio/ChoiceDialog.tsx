import { type FormEvent, useState } from "react";

import { answer, type Asking } from "./ask.ts";
import { Button } from "./kit.tsx";
import { Modal } from "./Modal.tsx";
import { useStudio } from "./state.ts";

/** 開いたときに、はじめに選ばれているようにする（React の autoFocus は、画面を開く前に効いてしまう） */
const focusFirst = (el: HTMLElement | null) => el?.setAttribute("autofocus", "");

/** 確認・警告・入力の画面。出すときは ask.ts の関数を使う */
export function ChoiceDialog() {
  const asking = useStudio((s) => s.asking);
  return (
    <Modal
      id="choice-dialog"
      open={Boolean(asking)}
      onClose={() => answer(null)}
      labelledBy="choice-message"
    >
      {/* 長い一覧でも、ボタンはいつも見えるように */}
      <p
        className="mb-4 max-h-[60vh] overflow-auto wrap-anywhere whitespace-pre-wrap"
        id="choice-message"
      >
        {asking?.message}
      </p>
      {asking?.input ? <TextForm /> : asking && <Choices choices={asking.choices} />}
    </Modal>
  );
}

function Choices({ choices }: Pick<Asking, "choices">) {
  // 元に戻せないことは、うっかり Enter を押しても進まないように
  const first = choices.some((c) => c.look === "danger")
    ? choices.find((c) => c.look !== "danger")
    : choices[0];
  return (
    <div className="flex flex-col gap-2" id="choice-buttons">
      {choices.map((c) => (
        <Button
          key={c.value}
          ref={c === first ? focusFirst : undefined}
          look={c.look}
          onClick={() => answer(c.value)}
        >
          {c.label}
        </Button>
      ))}
    </div>
  );
}

function TextForm() {
  const [text, setText] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    answer(text);
  }
  return (
    <form id="choice-form" onSubmit={submit}>
      <input
        id="choice-input"
        className="mb-4 w-full"
        ref={focusFirst}
        autoComplete="off"
        aria-labelledby="choice-message"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-col gap-2">
        <Button type="submit" look="primary">
          決定
        </Button>
        <Button onClick={() => answer(null)}>やめる</Button>
      </div>
    </form>
  );
}
