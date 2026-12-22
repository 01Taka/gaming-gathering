// 終わらないくり返し（無限ループ）の見張り。
// ゲームを動かす直前に、while・do・for の中へ「長くかかりすぎていないか」の確認を差し込む。
// 変えるのは動かすときの写しだけで、行の数は変えない（エラーの行番号がずれないように）。
// 差し込む __ggLoop は play.html にある。

const LOOPS = {
  WhileStatement: "while",
  DoWhileStatement: "do",
  ForStatement: "for",
  ForInStatement: "for",
  ForOfStatement: "for",
};

/**
 * @param {string} code game.js
 * @param {(code: string, options: object) => object} parse acorn の parse
 * @returns {string} 確認を差し込んだコード。文法エラーで読めないときは、そのまま返す（エラーはブラウザが出す）
 */
export function guardLoops(code, parse) {
  let tree;
  try {
    tree = parse(code, { ecmaVersion: "latest", sourceType: "script", locations: true });
  } catch {
    return code;
  }
  /** @type {[number, string][]} 差し込む場所と文字 */
  const inserts = [];
  const stack = [tree];
  while (stack.length) {
    const node = stack.pop();
    const loop = LOOPS[node.type];
    if (loop) {
      const { body } = node;
      const check = `__ggLoop(${node.loc.start.line},"${loop}");`;
      if (body.type === "BlockStatement") inserts.push([body.start + 1, check]);
      else inserts.push([body.start, `{${check}`], [body.end, "}"]);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const v of value) if (typeof v?.type === "string") stack.push(v);
      } else if (typeof value?.type === "string") stack.push(value);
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

/** 画面と、AI に渡す文章に出す説明。AI には行番号を渡さない（line を null にする。linesAround を見る） */
export function loopMessage(line, loop) {
  return `${line ? `${line} 行目の ` : ""}${loop} のくり返しが、2秒たっても終わりませんでした。終わる条件を満たせないまま、ずっとくり返している可能性があります。`;
}
