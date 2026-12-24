// 提出の前の確認。人が見て決めるもの（カード）と、機械が確かめたものを分けて出す
import { useEffect, useRef } from "react";

import { readMeta } from "../../packages/shared/src/index.ts";
import { card } from "../site/works.ts";
import { Box, Button, cx } from "./kit.tsx";
import { useStudio } from "./state.ts";
import type { Check } from "./submit-checks.ts";
import { showView } from "./views.ts";

export function Checks({ items }: { items: Check[] }) {
  const hasCode = useStudio((s) => Boolean(s.draft.code.trim()));
  const pick = (state: Check["state"]) => items.filter((i) => i.state === state);
  const ng = pick("ng");
  return (
    <div className="my-3 flex flex-col gap-3" id="checks">
      {ng.length > 0 && (
        <Box tone="danger" id="checks-ng">
          <h3>直すと提出できます</h3>
          <Lines items={ng} />
        </Box>
      )}
      {hasCode && <PublicCard warnings={pick("warn")} />}
      {items.length > 0 && !ng.length && (
        <details id="checks-auto">
          <summary className="text-ok">✔ 自動の確認は、問題ありません</summary>
          <Lines items={pick("ok")} />
        </details>
      )}
    </div>
  );
}

const MARKS = {
  ok: { mark: "✔", color: "text-ok" },
  warn: { mark: "!", color: "text-warn" },
  ng: { mark: "✖", color: "text-danger" },
};

function Lines({ items }: { items: Check[] }) {
  return (
    <ul className="mt-1.5 flex flex-col gap-1">
      {items.map(({ state, text }) => (
        <li key={text} className="flex">
          <span className={cx("w-[1.4em] flex-none font-bold", MARKS[state].color)}>
            {MARKS[state].mark}
          </span>
          {text}
        </li>
      ))}
    </ul>
  );
}

/** 公開されたときに見えるもの。よいかどうかは人が決めるので、✔ は付けない */
function PublicCard({ warnings }: { warnings: Check[] }) {
  const how = useStudio((s) => readMeta(s.draft.code).description.trim());
  return (
    <Box id="public-card">
      <div className="row">
        <h3>公開されたときの見え方</h3>
        <span className="note">これでよいか見てください</span>
        <Button size="small" className="ml-auto" onClick={() => showView("thumb")}>
          直す
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap items-start gap-4">
        <GalleryCard />
        <div className="min-w-40 flex-1 wrap-anywhere">
          <span className="note">タイトル画面に出る説明</span>
          <p className={cx("whitespace-pre-wrap", !how && "text-warn")}>{how || "（説明なし）"}</p>
        </div>
      </div>
      {warnings.length > 0 && <Lines items={warnings} />}
    </Box>
  );
}

/** ギャラリーに並ぶカード。ギャラリーと同じ関数と CSS で作るので、見た目がずれない */
function GalleryCard() {
  const code = useStudio((s) => s.draft.code);
  const image = useStudio((s) => s.draft.cover?.image);
  const author = useStudio((s) => s.draft.memberId); // 提出するときに、作者はこのメンバーIDになる
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { title, controls } = readMeta(code);
    box.current?.replaceChildren(
      card({ title: title || "（タイトルなし）", author, controls, image }, "div"),
    );
  }, [code, image, author]);
  return <div className="w-52 flex-none" ref={box} />;
}
