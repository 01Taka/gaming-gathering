import { type ReactNode, useEffect, useRef } from "react";

/** ページの手前に開く画面。中身は、開いているあいだだけ作る（閉じるたびに、入力の途中のものは消える） */
export function Modal(props: {
  id: string;
  open: boolean;
  /** Esc キーで閉じたとき */
  onClose: () => void;
  /** 見出しの id */
  labelledBy?: string;
  children: ReactNode;
}) {
  const { id, open, onClose, labelledBy, children } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog
      id={id}
      ref={dialog}
      aria-labelledby={labelledBy}
      // 閉じた知らせは少し遅れて届く。続けて開き直した画面を、閉じてしまわないように
      onClose={(e) => open && !e.currentTarget.open && onClose()}
    >
      {open && children}
    </dialog>
  );
}
