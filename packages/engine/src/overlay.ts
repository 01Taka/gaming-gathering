// game.js でエラーが起きたときに、日本語で大きく表示する画面（キット用）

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

let shown = false;

export function showErrorOverlay(report: ErrorReport): void {
  if (shown) return;
  shown = true;

  const where = report.line ? `game.js の ${report.line} 行目` : "場所は特定できませんでした";
  const aiText = [
    "game.js を実行したら次のエラーが出ました。原因を直した game.js の全文を、1つのコードブロックで出力してください。",
    "",
    `エラー: ${report.message}`,
    `場所: ${where}`,
  ].join("\n");

  const box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:9999",
    "background:rgba(20,0,0,0.92)",
    "color:#fff",
    "font-family:system-ui,'Segoe UI','Yu Gothic UI',Meiryo,sans-serif",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "padding:24px",
  ].join(";");

  const inner = document.createElement("div");
  inner.style.cssText = "max-width:880px;width:100%";

  const h = document.createElement("h1");
  h.textContent = `⚠ ${report.title}`;
  h.style.cssText = "font-size:32px;margin:0 0 16px;color:#ff8a80";

  const pWhere = document.createElement("p");
  pWhere.textContent = where;
  pWhere.style.cssText = "font-size:22px;margin:0 0 8px;font-weight:bold";

  const pre = document.createElement("pre");
  pre.textContent = report.message;
  pre.style.cssText =
    "font-size:18px;white-space:pre-wrap;background:#000;padding:16px;border-radius:8px;margin:0 0 16px";

  inner.append(h, pWhere, pre);

  if (report.hint) {
    const hint = document.createElement("p");
    hint.textContent = `ヒント: ${report.hint}`;
    hint.style.cssText = "font-size:18px;margin:0 0 16px;color:#ffe082";
    inner.append(hint);
  }

  const howto = document.createElement("p");
  howto.textContent =
    "下のボタンでエラー内容をコピーして、そのまま ChatGPT に貼り付けてください。直った game.js を貼り替えたら、F5 で再読み込みします。";
  howto.style.cssText = "font-size:16px;margin:0 0 16px;line-height:1.6";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "AIに貼る文章をコピー";
  btn.style.cssText =
    "font-size:20px;padding:12px 24px;border-radius:8px;border:none;background:#ff8a80;color:#000;cursor:pointer;font-weight:bold";
  btn.addEventListener("click", () => {
    const done = () => (btn.textContent = "コピーしました！");
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(aiText).then(done, () => fallbackCopy(aiText, done));
    } else {
      fallbackCopy(aiText, done);
    }
  });

  inner.append(howto, btn);
  box.append(inner);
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
