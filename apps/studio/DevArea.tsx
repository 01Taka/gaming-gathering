import { parseNotes, readMeta } from "../../packages/shared/src/index.ts";
import { setSetting } from "./db.ts";
import { feedbackEnabledBySite, flush, sameText } from "./feedback.ts";
import { InlineLabel } from "./kit.tsx";
import { setStudio, type StudioState, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";

async function setSendFeedback(sendFeedback: boolean) {
  setStudio({ sendFeedback });
  await setSetting("sendFeedback", sendFeedback);
  if (sendFeedback) flush().catch(() => {});
}

/** 「保存・提出」のいちばん下の、開発者向けの欄。出すものがなければ、欄ごと出さない */
export function DevArea() {
  const send = useStudio((s) => s.sendFeedback);
  const draft = useStudio((s) => s.draft);
  const versions = useStudio((s) => s.versions);
  const ideas = collectIdeas({ draft, versions });
  const canSend = feedbackEnabledBySite();
  if (!ideas.length && !canSend) return null;
  return (
    <div id="dev-section">
      <div className="row">
        <h2>開発者向け</h2>
        <Tip>
          AIが今のAPIだけで作るために妥協したところ・作れなかったことと、あれば楽になる機能の案です（エンジンを作っている部員向け）。
          <br />
          自動で送るときに送るのはコードではなく、AIが書いた改善案・相談の文と、作品ID・メンバーIDだけです（学籍番号は送りません）。送り先はサークルの非公開のスプレッドシートです。
        </Tip>
      </div>
      {canSend && (
        <p id="send-feedback-row">
          <InlineLabel>
            <input
              type="checkbox"
              id="send-feedback"
              checked={send}
              onChange={(e) => setSendFeedback(e.target.checked)}
            />{" "}
            AIの改善案と「できない」答えを、エンジンを作っている部員に自動で送る
          </InlineLabel>
        </p>
      )}
      {ideas.length > 0 && (
        <details className="mt-2 text-sm" id="ideas-box">
          <summary className="text-quiet" id="ideas-summary">
            AIからの改善案・相談（開発者向け）{ideas.length} 件
          </summary>
          <ul className="mt-1 list-disc pl-5" id="ideas-list">
            {ideas.map((idea) => (
              <li key={`${idea.request}:${idea.text}`}>
                <span className="note">
                  {[
                    idea.request && "できなかったこと（#GG-REQUEST）",
                    idea.vers.length > 0 && `ver ${idea.vers.join(", ")}`,
                  ]
                    .filter(Boolean)
                    .join("・")}
                </span>
                <pre className="mb-1.5 font-sans whitespace-pre-wrap">{idea.text}</pre>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

type Idea = { text: string; vers: number[]; request: boolean };

/** この作品のすべてのバージョンから、AIの改善案と「できない」答えを集める（同じ文は1回だけ） */
function collectIdeas({ draft, versions }: Pick<StudioState, "draft" | "versions">): Idea[] {
  const seen = new Map<string, Idea>();
  function add(text: string, ver: number | null | undefined, request = false) {
    const key = `${request}:${sameText(text)}`;
    const idea = seen.get(key) ?? { text, vers: [], request };
    seen.set(key, idea);
    if (typeof ver === "number" && !idea.vers.includes(ver)) idea.vers.push(ver);
  }
  for (const h of [...versions].reverse()) for (const t of h.notes?.ideas ?? []) add(t, h.ver);
  // 今のコードは、版に残すまでの短いあいだだけ、一覧にない
  const { ver } = readMeta(draft.code);
  for (const t of parseNotes(draft.code)?.ideas ?? []) add(t, ver);
  for (const r of draft.requests) add(r.text, r.ver, true);
  return [...seen.values()];
}
