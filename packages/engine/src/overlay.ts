// game.js でエラーが起きたときに、日本語で大きく表示する画面（制作ページ用）

export interface ErrorReport {
  title: string;
  message: string;
  line?: number;
  column?: number;
  hint?: string;
}

/** Errorのスタックから game.js の行番号を探す */
export function findGameLine(err: unknown): { line?: number; column?: number } {
  const stack = err instanceof Error && err.stack ? err.stack : "";
  const m = stack.match(/game\.js:(\d+):(\d+)/);
  if (!m) return {};
  return { line: Number(m[1]), column: Number(m[2]) };
}

export function errorMessageOf(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

/** よくあるエラーに一言ヒントを添える */
export function hintFor(message: string): string | undefined {
  if (/is not defined/.test(message)) {
    return "存在しない名前を使っています。スペルミスか、GG のAPIにない関数を使っていないか確認してください。";
  }
  if (/Cannot read properties of undefined|Cannot read property/.test(message)) {
    return "まだ作られていないもの（undefined）を使おうとしています。setup で作り忘れていないか、this. を付け忘れていないか確認してください。";
  }
  if (/is not a function/.test(message)) {
    return "関数ではないものを呼び出しています。GG のAPIにない関数を使っていないか確認してください。";
  }
  return undefined;
}

/** 大きく出す番号: 読み込めない = 400、動いている途中で止まった = 500 */
export type ErrorCode = 400 | 500;

export const ERROR_LEAD: Record<ErrorCode, string> = {
  400: "コードにエラーがあり、正しく読み込めないようです。AIに修正を依頼しましょう。",
  500: "ゲームの途中でエラーが起きて、止まってしまいました。AIに修正を依頼しましょう。",
};

let shown = false;
/** 制作ページから届いた「修正依頼」の文章（版の番号などが入る）。なければ自分で作る */
let studioText = "";

window.addEventListener("message", (e) => {
  if (e.source !== window.parent) return;
  const msg = e.data as { source?: string; type?: string; text?: unknown } | null;
  if (msg?.source === "gg-studio" && msg.type === "error-text" && typeof msg.text === "string") {
    studioText = msg.text;
  }
});

/**
 * エラー画面。怖く見えないように、白い画面に大きな番号（404 のような見慣れた形）と
 * 一言、コピーボタンだけを出す。くわしい内容は「くわしく」を開くと見える。
 */
export function showErrorOverlay(report: ErrorReport, code: ErrorCode = 500): void {
  if (shown) return;
  shown = true;

  const where = report.line ? `game.js の ${report.line} 行目` : "場所は特定できませんでした";
  const ownText = [
    "game.js を実行したら次のエラーが出ました。原因を直した game.js の全文を、1つのコードブロックで出力してください。",
    "",
    `エラー: ${report.message}`,
    `場所: ${where}`,
  ].join("\n");

  const font = "system-ui,'Segoe UI','Yu Gothic UI',Meiryo,sans-serif";
  const box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:9999",
    "background:#fff",
    "color:#222",
    `font-family:${font}`,
    "display:flex",
    "flex-direction:column",
    "align-items:center",
    "justify-content:center",
    "gap:20px",
    "padding:24px",
    "text-align:center",
  ].join(";");

  const num = document.createElement("div");
  num.textContent = String(code);
  num.style.cssText =
    "font-size:min(34vh,30vw);font-weight:800;line-height:1;color:#222;letter-spacing:0.04em";

  const lead = document.createElement("p");
  lead.textContent = ERROR_LEAD[code];
  lead.style.cssText = "font-size:clamp(16px,3vw,24px);margin:0;line-height:1.6";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "修正依頼をコピー";
  btn.style.cssText = `font:inherit;font-size:clamp(16px,2.6vw,20px);padding:10px 28px;border-radius:8px;border:2px solid #222;background:#fff;color:#222;cursor:pointer;font-family:${font}`;
  btn.addEventListener("click", () => {
    const text = studioText || ownText;
    const done = () => (btn.textContent = "コピーしました");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  });

  const details = document.createElement("details");
  details.style.cssText = "max-width:880px;width:100%;color:#666;font-size:14px;text-align:left";
  const summary = document.createElement("summary");
  summary.textContent = "くわしく";
  summary.style.cssText = "cursor:pointer;text-align:center";
  const pre = document.createElement("pre");
  pre.textContent = [where, report.message, report.hint ? `ヒント: ${report.hint}` : ""]
    .filter(Boolean)
    .join("\n");
  pre.style.cssText =
    "white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:8px;margin:8px 0 0;max-height:30vh;overflow:auto";
  details.append(summary, pre);

  box.append(num, lead, btn, details);
  document.body.append(box);
}

function fallbackCopy(text: string, done: () => void) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.append(ta);
  ta.select();
  try {
    document.execCommand("copy");
    done();
  } finally {
    ta.remove();
  }
}
