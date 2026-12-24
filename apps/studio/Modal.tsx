import { type ReactNode, useEffect, useRef } from "react";

import { cx } from "./kit.tsx";

/** ページの手前に開く画面。中身は、開いているあいだだけ作る（閉じるたびに、入力の途中のものは消える） */
export function Modal(props: {
  id: string;
  open: boolean;
  /** Esc キーで閉じたとき */
  onClose: () => void;
  /** 見出しの id */
  labelledBy?: string;
  /** 広く使う画面 */
  wide?: boolean;
  children: ReactNode;
}) {
  const { id, open, onClose, labelledBy, wide, children } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog
      id={id}
      ref={dialog}
      className={cx(
        "m-auto w-[92vw] rounded-xl bg-panel p-5 text-ink shadow-xl backdrop:bg-black/45",
        wide ? "max-w-170" : "max-w-125",
      )}
      aria-labelledby={labelledBy}
      // 閉じた知らせは少し遅れて届く。続けて開き直した画面を、閉じてしまわないように
      onClose={(e) => open && !e.currentTarget.open && onClose()}
    >
      {open && children}
    </dialog>
  );
}
