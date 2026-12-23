import type { ReactNode } from "react";

import { setOpen, usePicker } from "./picker-state.ts";

/** 開いたり閉じたりできる欄。数が多いので、行（children）は開いているあいだだけ作る */
export function Group(props: {
  /** 開いているかを覚えておく名前 */
  openKey: string;
  name: string;
  title: string;
  atFirst?: boolean;
  footer?: ReactNode;
  children: () => ReactNode;
}) {
  const { openKey, name, title, atFirst = false, footer, children } = props;
  const open = usePicker((s) => s.open[openKey] ?? atFirst);
  return (
    <details
      className="lib-group"
      data-group={name}
      open={open}
      onToggle={(e) => {
        if (e.currentTarget.open !== open) setOpen(openKey, e.currentTarget.open);
      }}
    >
      <summary>{title}</summary>
      <ul className="asset-list">{open && children()}</ul>
      {footer}
    </details>
  );
}
