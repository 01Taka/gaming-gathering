import { useEffect } from "react";

import type { LastSubmit } from "./db.ts";
import { Box, cx } from "./kit.tsx";
import { useStudio } from "./state.ts";
import { isPending, type SubmitStage, submitStage } from "./submit.ts";
import { checkMerged } from "./submit-flow.ts";
import { shortTime } from "./versions.ts";

/** 提出の段階の名前。失敗したときは、代わりに「提出失敗」を出す */
const STAGES: [SubmitStage, string][] = [
  ["submitting", "提出中"],
  ["checking", "自動チェック中"],
  ["waiting", "提出完了（承認待ち）"],
  ["approved", "承認済み"],
];

/** 「🚀 提出する」の下に、最後の提出・移動の結果を出す */
export function SubmitResult() {
  const key = useStudio((s) => s.draft.key);
  const last = useStudio((s) => s.draft.lastSubmit);
  const stage = submitStage(last);
  useEffect(() => {
    if (last?.kind === "submit" && stage === "waiting") checkMerged(key, last);
  }, [key, last, stage]);
  if (!last) return null;
  const { look, text } = last.kind === "move" ? moveText(last) : submitText(last, stage);
  return (
    <Box tone={look} className="mt-2.5" id="oneclick-result" aria-live="polite">
      {last.kind === "submit" && <Steps stage={stage} />}
      <p>{text}</p>
      {last.message && <pre className="mt-1.5 font-sans whitespace-pre-wrap">{last.message}</pre>}
      {last.prUrl?.startsWith("https://github.com/") && (
        <a href={last.prUrl} target="_blank" rel="noopener">
          GitHub で様子を見る
        </a>
      )}
    </Box>
  );
}

const STEP = "rounded-full border px-2.5 py-0.5";
const STEP_LOOKS = {
  done: "border-ok bg-panel text-ok",
  now: "border-accent bg-accent font-bold text-white",
  later: "border-line bg-panel text-quiet",
  failed: "border-danger bg-danger font-bold text-white",
};

function Steps({ stage }: { stage: SubmitStage | null }) {
  const at = STAGES.findIndex(([id]) => id === stage); // 失敗なら -1
  const lookOf = (i: number) => (i < at ? "done" : i === at ? "now" : "later");
  return (
    <ol className="mb-2 flex flex-wrap gap-1 text-[13px]">
      {STAGES.map(([id, label], i) => (
        <li key={id} className={cx(STEP, STEP_LOOKS[lookOf(i)])}>
          {label}
        </li>
      ))}
      {stage === "failed" && <li className={cx(STEP, STEP_LOOKS.failed)}>提出失敗</li>}
    </ol>
  );
}

type Text = { look: "plain" | "ok" | "danger"; text: string };

/** 作品の移動（起動テストはない） */
function moveText(s: LastSubmit): Text {
  const when = shortTime(s.at);
  if (isPending(s.state))
    return {
      look: "plain",
      text: s.timeout
        ? `⏳ 作品の移動の結果がまだ届いていません（${when}）。少しあとで、このタブを開き直してください。`
        : "⏳ 作品の移動を受け付けました。自動でチェックしています（1〜3分）…",
    };
  if (s.state === "ok" || s.state === "same")
    return {
      look: "ok",
      text: `✅ 作品を ${s.to} に移しました（${when}）。先輩が確かめてから、ギャラリーの作者の表示が変わります。`,
    };
  return { look: "danger", text: `❌ 作品の移動ができませんでした（${when}）。` };
}

function submitText(s: LastSubmit, stage: SubmitStage | null): Text {
  const when = shortTime(s.at);
  if (stage === "submitting" && !s.ticket) return { look: "plain", text: "⏳ 送っています…" };
  if (stage === "submitting")
    return {
      look: "plain",
      text: s.timeout
        ? `⏳ 提出の結果がまだ届いていません（${when}）。少しあとで、このタブを開き直してください。`
        : "⏳ 提出を受け付けました。形と文法をチェックしています（1分くらい）…",
    };
  if (stage === "checking")
    return {
      look: "plain",
      text: s.timeout
        ? `⏳ 自動チェックの結果がまだ届いていません（${when}）。少しあとで、このタブを開き直してください。`
        : "⏳ 自動チェック中です。ゲームを実際に動かして、遊べるか確かめています（1分くらい）…",
    };
  if (stage === "waiting")
    return {
      look: "ok",
      text:
        s.state === "same"
          ? `ℹ️ 前に提出したものと同じ内容なので、変わりはありません（${when}）。先輩の承認を待っています。`
          : `✅ 提出できました（${when}）。先輩が遊んで確かめて承認すると、ギャラリーに載ります。`,
    };
  if (stage === "approved")
    return {
      look: "ok",
      text:
        s.state === "same" && !s.prUrl
          ? `✅ ギャラリーに載っているものと同じ内容なので、変わりはありません（${when}）。`
          : `🎉 取り込まれました。数分でギャラリーに載ります（提出 ${when}）。`,
    };
  return {
    look: "danger",
    text: `❌ 提出できませんでした（${when}）。直してから、もう一度押してください。`,
  };
}
