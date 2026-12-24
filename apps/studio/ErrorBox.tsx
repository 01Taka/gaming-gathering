import { currentErrorText } from "./game.ts";
import { Box, Button } from "./kit.tsx";
import { OpenAi } from "./OpenAi.tsx";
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
  const full = useStudio((s) => s.full);
  const code = error.code === 400 ? 400 : 500;
  return (
    <Box tone="danger" id="error-box" className="border-2 text-center">
      <p className="text-6xl/none font-extrabold text-danger" id="error-code">
        {code}
      </p>
      <p className="my-2.5" id="error-lead">
        {error.lead ?? LEADS[code]}
      </p>
      <div className="row justify-center">
        <Button
          look="primary"
          id="copy-error"
          onClick={() => copyText(currentErrorText(), "error")}
        >
          修正依頼をコピー
        </Button>
        {/* スマホでは「作る」に戻らなくても、直して試すところまでできるように */}
        {phone && (
          <>
            <OpenAi id="error-ai" />
            {/* 閉じているときは、上に同じボタンがある */}
            {full && (
              <Button look="primary" id="error-paste" onClick={() => readPasted(pasteAndRun)}>
                貼り付けて実行
              </Button>
            )}
          </>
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
