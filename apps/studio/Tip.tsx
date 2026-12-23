import type { ReactNode } from "react";

/** 補足の説明（ⓘ を押したときだけ出す。出す場所は studio.js が決める） */
export function Tip({ children }: { children: ReactNode }) {
  return (
    <details className="info">
      <summary aria-label="説明を見る" title="説明">
        i
      </summary>
      <div className="info-body">{children}</div>
    </details>
  );
}
