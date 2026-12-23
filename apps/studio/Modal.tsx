import { type ReactNode, useEffect, useRef } from "react";

/** ページの手前に開く画面。中身は、開いているあいだだけ作る（閉じるたびに、入力の途中のものは消える） */
export function Modal(props: {
  id: string;
  open: boolean;
  /** 閉じたとき（Esc キーで閉じたときも） */
  onClose: () => void;
  children: ReactNode;
}) {
  const { id, open, onClose, children } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog id={id} ref={dialog} onClose={onClose}>
      {open && children}
    </dialog>
  );
}
