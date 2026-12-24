import type { ReactNode } from "react";

import { cx } from "./kit.tsx";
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
      className={cx(
        "rounded-lg border border-line px-2.5 py-1.5",
        name === "random" && "bg-warn-soft",
      )}
      data-group={name}
      open={open}
      onToggle={(e) => {
        if (e.currentTarget.open !== open) setOpen(openKey, e.currentTarget.open);
      }}
    >
      <summary className="py-1 font-bold max-lg:py-2">{title}</summary>
      <ul className="my-1.5 flex flex-col gap-1">{open && children()}</ul>
      {footer}
    </details>
  );
}
