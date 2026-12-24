// 「📦 保存・提出」のいちばん上に出す、今の作品の提出の状態
import { useEffect, useState } from "react";

import { readMeta } from "../../packages/shared/src/index.ts";
import type { LastSubmit } from "./db.ts";
import { Box } from "./kit.tsx";
import { useStudio } from "./state.ts";
import { codeHash, currentState, isPending, submitStage, type SubmitState } from "./submit.ts";
import { checkMerged } from "./submit-flow.ts";
import { shortTime } from "./versions.ts";

/** 今の作品の提出の状態。印（ハッシュ）を計算し終わるまでは null */
export function useSubmitState(): SubmitState | null {
  const { key, code, cover, gameId, memberId, lastSubmit, submittedAs } = useStudio((s) => s.draft);
  const [now, setNow] = useState({ key: "", hash: "" });
  const image = cover?.image ?? "";
  useEffect(() => {
    let stale = false;
    codeHash(code + image).then((hash) => {
      if (!stale) setNow({ key, hash });
    });
    return () => {
      stale = true;
    };
  }, [key, code, image]);
  if (now.key !== key) return null;
  const known = submittedAs?.memberId === memberId && submittedAs.gameId === gameId;
  return currentState(lastSubmit, { memberId, gameId, hash: now.hash, known });
}

/** 今の作品が提出済みかを1つだけ出す。変更があれば、前の提出の結果は「済み」に見せない */
export function SubmitStatus({ state }: { state: SubmitState }) {
  const key = useStudio((s) => s.draft.key);
  const last = useStudio((s) => s.draft.lastSubmit);
  const ver = useStudio((s) => readMeta(s.draft.code).ver);
  const open = useStudio((s) => s.tab === "submit");
  useEffect(() => {
    if (open && last?.kind === "submit" && submitStage(last) === "waiting") checkMerged(key, last);
  }, [open, key, last]);
  const { tone, title, text } = statusText(state, last, ver);
  // 前の提出の結果とリンクは、今の作品の話のときだけ出す
  const about = state === "never" || state === "changed" ? null : last;
  return (
    <Box tone={tone} className="mb-4" id="submit-status" data-state={state} aria-live="polite">
      <p className="text-lg font-bold">{title}</p>
      {text && <p className="mt-1">{text}</p>}
      {about?.message && (
        <pre className="mt-1.5 font-sans whitespace-pre-wrap">{about.message}</pre>
      )}
      {about?.prUrl?.startsWith("https://github.com/") && (
        <a className="text-[13px]" href={about.prUrl} target="_blank" rel="noopener">
          GitHub で様子を見る
        </a>
      )}
    </Box>
  );
}

type Text = { tone: "plain" | "ok" | "warn" | "danger"; title: string; text?: string };

const LATE = "少しあとで、このページを開き直してください。";

function statusText(state: SubmitState, last: LastSubmit | null, ver: number | null): Text {
  if (state === "never" || !last)
    return state === "never"
      ? { tone: "plain", title: "まだ提出していません" }
      : {
          tone: "plain",
          title: "前に提出した作品です",
          text: "このブラウザに記録がないので、今の内容が提出済みかは分かりません。",
        };
  const when = shortTime(last.at);
  const sent = last.ver ? `ver ${last.ver}` : "作品";
  const stage = submitStage(last);
  switch (state) {
    case "moved":
      return moveText(last);
    case "sending":
      if (!last.ticket) return { tone: "plain", title: `⏳ ${sent} を送っています…` };
      return last.timeout
        ? {
            tone: "warn",
            title: "⏳ 提出の結果がまだ届いていません",
            text: `${when} に提出しました。${LATE}`,
          }
        : {
            tone: "plain",
            title: `⏳ ${sent} をチェックしています（1〜3分）`,
            text: "通ると、ギャラリーに載ります。",
          };
    case "failed":
      return {
        tone: "danger",
        title: `❌ ${last.ver ? `${sent} は` : ""}提出できませんでした`,
        text: `${when} の提出です。直してから、もう一度押してください。`,
      };
    case "changed": {
      const from = `${when} に提出した${last.ver ? ` ${sent} ` : "もの"}`;
      const now = ver && last.ver && ver !== last.ver ? `今の作品は ver ${ver} です。` : "";
      const before = {
        submitting: `${from}は、チェック中です。`,
        checking: `${from}は、チェック中です。`,
        waiting: `${from}は、ギャラリーに載るのを待っています。`,
        approved: `ギャラリーにあるのは、${from}です。`,
        failed: "",
      }[stage ?? "failed"];
      return { tone: "warn", title: "● まだ提出していない変更があります", text: before + now };
    }
    case "unknown":
      return {
        tone: "plain",
        title: "前に提出した作品です",
        text: `${when} に提出しました。今の内容と同じかは分かりません。`,
      };
    case "latest":
      return {
        tone: "ok",
        title: `✔ 最新の内容${last.ver ? `（${sent}）` : ""}が提出済みです`,
        text:
          stage === "approved"
            ? `${when} に提出しました。ギャラリーに載っています（反映まで数分かかることがあります）。`
            : `${when} に提出しました。ギャラリーに載るのを待っています。先輩の確認が要る作品は、確認のあとに載ります。`,
      };
  }
}

/** 作品の移動（起動テストはない） */
function moveText(s: LastSubmit): Text {
  const when = shortTime(s.at);
  if (isPending(s.state))
    return s.timeout
      ? {
          tone: "warn",
          title: "⏳ 作者を変えた結果がまだ届いていません",
          text: `${when} に受け付けました。${LATE}`,
        }
      : { tone: "plain", title: "⏳ 作者を変えています（1〜3分）" };
  if (s.state === "ok" || s.state === "same")
    return {
      tone: "ok",
      title: `✔ 作者を ${s.to} に変えました`,
      text: `${when} に受け付けました。ギャラリーの作者の表示は、${s.prUrl ? "先輩が確かめてから" : "数分で"}変わります。`,
    };
  return {
    tone: "danger",
    title: "❌ 作者を変えられませんでした",
    text: `${when} に受け付けました。`,
  };
}
