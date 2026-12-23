import type { ClipboardEvent } from "react";

import { Modal } from "./Modal.tsx";
import { setStudio, useStudio } from "./state.ts";

const close = () => setStudio({ pasteInto: null });

/** クリップボードを読めないときの貼り付け欄。貼り付けたら、すぐに使う */
export function PasteDialog() {
  const then = useStudio((s) => s.pasteInto);
  function paste(e: ClipboardEvent) {
    const text = e.clipboardData.getData("text");
    if (!text.trim()) return;
    e.preventDefault();
    close();
    then?.(text);
  }
  return (
    <Modal id="paste-dialog" open={Boolean(then)} onClose={close}>
      <p>AIの答えを、下の欄に貼り付けてください（Ctrl + V）。貼り付けるとすぐに反映されます。</p>
      <textarea id="paste-box" rows={6} aria-label="AIの答えの貼り付け欄" onPaste={paste} />
      <div className="row">
        <button type="button" id="paste-cancel" onClick={close}>
          やめる
        </button>
      </div>
    </Modal>
  );
}
