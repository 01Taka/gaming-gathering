// 提出の前の確認。人が見て決めるもの（カード）と、機械が確かめたものを分けて出す
import { controlsText, readMeta } from "../../packages/shared/src/index.ts";
import { Box, Button, Cover, cx } from "./kit.tsx";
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
  const code = useStudio((s) => s.draft.code);
  const image = useStudio((s) => s.draft.cover?.image);
  const { title, howToPlay, controls } = readMeta(code);
  const how = howToPlay.trim();
  return (
    <Box id="public-card">
      <div className="row">
        <h3>公開されたときの見え方</h3>
        <span className="note">これでよいか見てください</span>
        <Button size="small" className="ml-auto" onClick={() => showView("thumb")}>
          直す
        </Button>
      </div>
      <div className="mt-2 flex items-start gap-3">
        <Cover image={image} />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <strong className="block">{title || "（タイトルなし）"}</strong>
          <p className={cx("text-sm whitespace-pre-wrap", !how && "text-warn")}>
            {how || "（説明なし）"}
          </p>
          <span className="note">使う操作: {controlsText(controls)}</span>
        </div>
      </div>
      {warnings.length > 0 && <Lines items={warnings} />}
    </Box>
  );
}
