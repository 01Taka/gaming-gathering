import { copyRequest, openRequestForm } from "./requests.ts";
import { type AiRequest, setStudio, type StudioState, useStudio } from "./state.ts";
import { Tip } from "./Tip.tsx";
import { shortTime } from "./versions.ts";

/** 右側の「メッセージ」: AI のメッセージ（メモの「メッセージ」）と「できない」答え */
export function Messages() {
  const request = useStudio((s) => s.request);
  const draft = useStudio((s) => s.draft);
  const versions = useStudio((s) => s.versions);
  const log = messageLog({ draft, versions });
  return (
    <>
      {request && <RequestBox request={request} />}
      {log.length > 0 && (
        <ol id="message-log" className="message-log">
          {log.map((m, i) => (
            <li key={i} className={m.kind}>
              <p className="meta">{m.heading}</p>
              {m.kind === "request" ? (
                <pre>{m.text}</pre>
              ) : (
                <ul>
                  {m.items.map((text, n) => (
                    <li key={n}>{text}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
      {!request && !log.length && (
        <p className="note" id="message-empty">
          AIからのメッセージ（AIが自分で決めたこと、確かめてほしいことなど）と、「今のエンジンではできない」と答えたときの説明が、ここに古いものまで全部出ます。
        </p>
      )}
    </>
  );
}

type Message = { at: number; heading: string } & (
  { kind: "message"; items: string[] } | { kind: "request"; text: string }
);

/** 開いている作品の全部の版から、新しい順に並べる */
function messageLog({ draft, versions }: Pick<StudioState, "draft" | "versions">): Message[] {
  const heading = (parts: (string | false)[]) => parts.filter(Boolean).join("・");
  const messages = versions.map((h): Message => {
    const ver = h.ver !== null && `ver ${h.ver}`;
    return {
      kind: "message",
      at: h.savedAt,
      heading: heading(["💬 AIからのメッセージ", ver, shortTime(h.savedAt)]),
      items: h.notes?.messages ?? [],
    };
  });
  const requests = draft.requests.map((r): Message => {
    const at = r.at ?? 0;
    const ver = (r.ver ?? null) !== null && `ver ${r.ver} のあと`;
    return {
      kind: "request",
      at,
      heading: heading(["🚫 AIの答え: 今のエンジンではできない", ver, at > 0 && shortTime(at)]),
      text: r.student || (r.summary ? `できないこと: ${r.summary}` : r.text),
    };
  });
  return [...messages, ...requests]
    .filter((m) => m.kind === "request" || m.items.length > 0)
    .sort((a, b) => b.at - a.at);
}

function RequestBox({ request }: { request: AiRequest }) {
  return (
    <div id="request-box" className="request-box">
      <p className="request-title">AIの答え: 今のエンジンではできないことがあります</p>
      <pre id="request-student">{request.student || request.raw}</pre>
      <p className="note">
        「かわりにできること」の番号を ChatGPT
        に伝えると、そのまま作り続けられます。どうしても今の形で作りたいときは、部員に相談してください（エンジンに機能を足すか、別のやり方を一緒に考えます）。
      </p>
      <div className="row">
        <button
          type="button"
          className="primary"
          id="request-open"
          onClick={() => openRequestForm(request)}
        >
          部員に修正を依頼する
        </button>
        <button type="button" id="request-copy" onClick={() => copyRequest(request)}>
          相談の文章をコピー
        </button>
        <Tip>
          この内容は部員に自動で届きます（自動で送る設定のとき）。急ぎのときや詳しく相談したいときは「部員に修正を依頼する」から。GitHub
          アカウントがない人は「相談の文章をコピー」して部員に送ってください。
        </Tip>
        <span className="spacer" />
        <button type="button" id="request-close" onClick={() => setStudio({ request: null })}>
          閉じる
        </button>
      </div>
    </div>
  );
}
