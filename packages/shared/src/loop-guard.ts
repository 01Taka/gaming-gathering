// 終わらないくり返し（無限ループ）の見張り。
// ゲームを動かす直前に、while・do・for の中へ「長くかかりすぎていないか」の確認を差し込む。
// 変えるのは動かすときの写しだけで、行の数は変えない（エラーの行番号がずれないように）。
// 差し込む __ggLoop は play.html にある。

const LOOPS: Record<string, string> = {
  WhileStatement: "while",
  DoWhileStatement: "do",
  ForStatement: "for",
  ForInStatement: "for",
  ForOfStatement: "for",
};

/** acorn の parse が返す木のうち、ここで見るところ */
type Node = {
  type: string;
  start: number;
  end: number;
  loc?: { start: { line: number } } | null;
  body?: Node;
};
type Parse = (
  code: string,
  options: { ecmaVersion: "latest"; sourceType: "script"; locations: true },
) => unknown;

/**
 * game.js に、くり返しの確認を差し込む。parse には acorn の parse を渡す。
 * 文法エラーで読めないときは、そのまま返す（エラーはブラウザが出す）
 */
export function guardLoops(code: string, parse: Parse): string {
  let tree: Node;
  try {
    tree = parse(code, { ecmaVersion: "latest", sourceType: "script", locations: true }) as Node;
  } catch {
    return code;
  }
  /** 差し込む場所と文字 */
  const inserts: [number, string][] = [];
  const stack = [tree];
  while (stack.length) {
    const node = stack.pop()!;
    const loop = LOOPS[node.type];
    if (loop) {
      const body = node.body!;
      const check = `__ggLoop(${node.loc!.start.line},"${loop}");`;
      if (body.type === "BlockStatement") inserts.push([body.start + 1, check]);
      else inserts.push([body.start, `{${check}`], [body.end, "}"]);
    }
    for (const value of Object.values(node) as unknown[]) {
      if (Array.isArray(value)) {
        for (const v of value) if (isNode(v)) stack.push(v);
      } else if (isNode(value)) stack.push(value);
    }
  }
  inserts.sort((a, b) => a[0] - b[0]);
  let out = "";
  let from = 0;
  for (const [at, text] of inserts) {
    out += code.slice(from, at) + text;
    from = at;
  }
  return out + code.slice(from);
}

const isNode = (value: unknown): value is Node => typeof (value as Node | null)?.type === "string";

/** 画面と、AI に渡す文章に出す説明。AI には行番号を渡さない（line を null にする。linesAround を見る） */
export function loopMessage(line: number | null, loop: string): string {
  return `${line ? `${line} 行目の ` : ""}${loop} のくり返しが、2秒たっても終わりませんでした。終わる条件を満たせないまま、ずっとくり返している可能性があります。`;
}
