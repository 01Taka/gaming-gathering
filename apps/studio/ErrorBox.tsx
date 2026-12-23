import { currentErrorText } from "./game.ts";
import { type GameError, setStudio } from "./state.ts";
import { copyText } from "./ui.ts";

/** エラーの番号ごとの一言（ゲーム画面のエラー表示と同じ） */
const LEADS = {
  400: "コードにエラーがあり、正しく読み込めないようです。AIに修正を依頼しましょう。",
  500: "ゲームの途中でエラーが起きて、止まってしまいました。AIに修正を依頼しましょう。",
};

/** ゲームが止まったときに、開発エディタの上に出す */
export function ErrorBox({ error }: { error: GameError }) {
  const { line } = error;
  const code = error.code === 400 ? 400 : 500;
  return (
    <div id="error-box" className="error-box">
      <p className="error-code" id="error-code">
        {code}
      </p>
      <p className="error-lead" id="error-lead">
        {error.lead ?? LEADS[code]}
      </p>
      <div className="row">
        <button
          type="button"
          className="error-copy"
          id="copy-error"
          onClick={() => copyText(currentErrorText(), "error")}
        >
          修正依頼をコピー
        </button>
      </div>
      <details>
        <summary>くわしく</summary>
        <p className="error-title" id="error-title">
          {error.title}
        </p>
        <pre id="error-message">{error.message}</pre>
        {line && (
          <button
            type="button"
            id="goto-line"
            onClick={() => setStudio({ view: "code", codeLine: line })}
          >
            その行を見る
          </button>
        )}
      </details>
    </div>
  );
}
