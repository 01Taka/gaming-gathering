import { currentErrorText } from "./game.ts";
import { Box, Button, cx } from "./kit.tsx";
import { readPasted } from "./paste.ts";
import { pasteAndRun } from "./paste-run.ts";
import { type GameError, setStudio, useStudio } from "./state.ts";
import { copyText } from "./ui.ts";
import { showView } from "./views.ts";

/** エラーの番号ごとの一言（ゲーム画面のエラー表示と同じ） */
const LEADS = {
  400: "コードにエラーがあり、正しく読み込めないようです。AIに修正を依頼しましょう。",
  500: "ゲームの途中でエラーが起きて、止まってしまいました。AIに修正を依頼しましょう。",
};

/** ゲームが止まったときに、開発エディタの上（スマホでは、ゲームのあった所）に出す */
export function ErrorBox({ error, phone }: { error: GameError; phone?: boolean }) {
  const { line } = error;
  const copied = useStudio((s) => s.errorCopied);
  const code = error.code === 400 ? 400 : 500;
  return (
    <Box tone="danger" id="error-box" className="border-2 text-center">
      <p className="text-6xl/none font-extrabold text-danger" id="error-code">
        {code}
      </p>
      <p className="my-2.5" id="error-lead">
        {error.lead ?? LEADS[code]}
      </p>
      {/* スマホでは、「作る」の下のボタンと同じ順に出す。コピーするまでは、貼り付けるものがない */}
      <div
        className={cx("row justify-center", phone && "flex-nowrap *:min-h-12 *:flex-1 *:px-1.5!")}
      >
        <Button
          look={phone && copied ? "plain" : "primary"}
          id="copy-error"
          onClick={() => {
            copyText(currentErrorText(), "error");
            setStudio({ errorCopied: true });
          }}
        >
          {phone && copied ? "もう一度コピー" : "修正依頼をコピー"}
        </Button>
        {phone && copied && (
          <Button look="primary" id="error-paste" onClick={() => readPasted(pasteAndRun)}>
            📋 貼り付けて実行
          </Button>
        )}
      </div>
      <details className="mt-2 text-left">
        <summary>くわしく</summary>
        <p className="my-1.5 font-bold text-danger" id="error-title">
          {error.title}
        </p>
        <pre className="mb-2.5 font-mono text-[13px] whitespace-pre-wrap" id="error-message">
          {error.message}
        </pre>
        {line && (
          <Button
            id="goto-line"
            onClick={() => {
              showView("code");
              setStudio({ codeLine: line });
            }}
          >
            その行を見る
          </Button>
        )}
      </details>
    </Box>
  );
}
