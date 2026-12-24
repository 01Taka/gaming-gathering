// 右側の「コード」（見るだけ）
import { useEffect, useRef } from "react";

import { readMeta } from "../../packages/shared/src/index.ts";
import { isTouch } from "../site/touch.ts";
import { setStudio, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";

/** 1行の高さ（下の text-sm/5 と同じ） */
const LINE_PX = 20;

export function CodeView() {
  const code = useStudio((s) => s.draft.code);
  const line = useStudio((s) => s.codeLine);
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLPreElement>(null);
  const lines = code.split("\n");
  const { title, ver } = readMeta(code);

  // 「その行を見る」: その行を選んだ状態にする
  useEffect(() => {
    if (line === null || !area.current) return;
    const rows = area.current.value.split("\n");
    const start = rows.slice(0, line - 1).reduce((n, row) => n + row.length + 1, 0);
    area.current.focus();
    area.current.setSelectionRange(start, start + (rows[line - 1] ?? "").length);
    area.current.scrollTop = Math.max(0, (line - 5) * LINE_PX);
    setStudio({ codeLine: null });
  }, [line]);

  return (
    <>
      <div className="row">
        <span className="note" id="code-meta">
          {title && `「${title}」${ver !== null ? ` ver ${ver}` : ""} `}
          {lines.length}行
        </span>
        <span className="rounded-full bg-bg px-2.5 py-0.5 text-[13px] text-quiet">閲覧専用</span>
        <span className="flex-1" />
        <Tip>
          コードは見るだけで、ここでは書きかえられません（間違えて壊さないため）。直したいときは AI
          に頼んで、新しいコードを「📋 貼り付けて実行」してください。
          {!isTouch && "Ctrl + Enter で最初から動かせます。"}
        </Tip>
      </div>
      <div className="flex min-h-70 flex-1 overflow-hidden max-lg:h-[62dvh] max-lg:flex-none rounded-lg border border-line bg-bg font-mono text-sm/5">
        <pre
          className="min-w-12 overflow-hidden border-r border-line p-2 text-right text-quiet/70 select-none"
          id="gutter"
          aria-hidden="true"
          ref={gutter}
        >
          {lines.map((_, i) => `${i + 1}\n`).join("")}
        </pre>
        <textarea
          id="code"
          className="flex-1 resize-none overflow-auto rounded-none border-0 bg-panel p-2 whitespace-pre outline-none [tab-size:2]"
          ref={area}
          value={code}
          readOnly
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-label="game.js のコード（閲覧専用）"
          placeholder="AIのコードをコピーして「📋 貼り付けて実行」を押すと、ここにコードが表示されます"
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
        />
      </div>
    </>
  );
}
