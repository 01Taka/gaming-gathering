// 右側の「コード」（見るだけ）
import { useEffect, useRef } from "react";

import { readMeta } from "../../packages/shared/src/index.ts";
import { setStudio, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";

/** 1行の高さ（studio.css の .editor と同じ） */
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
        <span className="meta" id="code-meta">
          {title && `「${title}」${ver !== null ? ` ver ${ver}` : ""} `}
          {lines.length}行
        </span>
        <span className="badge">閲覧専用</span>
        <span className="spacer" />
        <Tip>
          コードは見るだけで、ここでは書きかえられません（間違えて壊さないため）。直したいときは AI
          に頼んで、新しいコードを「📋 貼り付けて実行」してください。Ctrl + Enter
          で最初から動かせます。
        </Tip>
      </div>
      <div className="editor">
        <pre className="gutter" id="gutter" aria-hidden="true" ref={gutter}>
          {lines.map((_, i) => `${i + 1}\n`).join("")}
        </pre>
        <textarea
          id="code"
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
