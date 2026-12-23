import { type ReactNode, type SyntheticEvent, useRef } from "react";

import { useCloseOutside } from "./use-close-outside.ts";

const WIDTH = 340;
/** 画面の端との間 */
const EDGE = 8;

/** 補足の説明（ⓘ を押したときだけ出す） */
export function Tip({ children }: { children: ReactNode }) {
  const details = useCloseOutside({ onScroll: true });
  const body = useRef<HTMLDivElement>(null);

  // パネルの端で切れないように、画面に対して置く。下に入りきらなければ上に出す
  function place(e: SyntheticEvent<HTMLDetailsElement>) {
    if (!e.currentTarget.open || !body.current) return;
    const mark = e.currentTarget.getBoundingClientRect();
    const { style } = body.current;
    const width = Math.min(WIDTH, window.innerWidth - EDGE * 2);
    style.width = `${width}px`;
    style.left = `${Math.max(EDGE, Math.min(mark.left - 8, window.innerWidth - width - EDGE))}px`;
    const below = mark.bottom + 6;
    style.top = `${below}px`;
    const { height } = body.current.getBoundingClientRect();
    if (below + height > window.innerHeight - EDGE)
      style.top = `${Math.max(EDGE, mark.top - 6 - height)}px`;
  }

  return (
    <details className="info" ref={details} onToggle={place}>
      <summary aria-label="説明を見る" title="説明">
        i
      </summary>
      <div className="info-body" ref={body}>
        {children}
      </div>
    </details>
  );
}
