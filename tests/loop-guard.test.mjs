// 終わらないくり返しの見張り: 差し込んだコードが同じ動きをすること、行がずれないことを確かめる（npm test）
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { parse as parseJs } from "acorn";

import { guardLoops } from "../packages/shared/src/index.ts";

// 結果を return で返して比べたいので、いちばん外の return を許す
const parse = (code, options) => parseJs(code, { ...options, allowReturnOutsideFunction: true });

/** 差し込んだコードを動かして、結果と、確認が呼ばれた行を返す */
function run(code) {
  const guarded = guardLoops(code, parse);
  assert.equal(guarded.split("\n").length, code.split("\n").length, "行の数は変えない");
  const calls = [];
  const result = new Function("__ggLoop", guarded)((line, loop) => calls.push(`${line}:${loop}`));
  assert.deepEqual(result, new Function(code)(), code);
  return calls;
}

assert.deepEqual(run("let n = 0;\nwhile (n < 3) { n++; }\nreturn n;"), Array(3).fill("2:while"));
// { } のない書き方・空のくり返し・do・入れ子
assert.equal(run("let n = 0; while (n < 3) n++; return n;").length, 3);
assert.equal(run("let n = 0; while (n++ < 3); return n;").length, 3);
assert.deepEqual(run("let n = 0;\ndo n++\nwhile (n < 2)\nreturn n;"), ["2:do", "2:do"]);
assert.equal(
  run("let s = 0; for (let i = 0; i < 2; i++) for (const k of [1, 2]) s += k; return s").length,
  6,
);
assert.equal(
  run("let s = ''; for (const k in { a: 1, b: 2 }) if (k) s += k; else s += 1; return s;").length,
  2,
);
// 名前つきの break / continue、くり返しの中の関数
run(`let s = 0;
outer: for (let i = 0; i < 5; i++) { for (;;) { if (i % 2) continue outer; if (i > 3) break outer; s += i; break; } }
return s;`);
assert.equal(
  run("return [1, 2].map((v) => { let t = 0; for (;;) { if (++t > v) return t; } });").length,
  5,
);
// 文字やコメントの中は変えない
const text =
  'const a = "while (true) {}"; // for (;;) {}\nconst b = `for (;;) {}`; const c = /while(1){}/;';
assert.equal(guardLoops(text, parse), text);
// 文法エラーのコードはそのまま（エラーはブラウザが出す）
assert.equal(guardLoops("while (true) {", parse), "while (true) {");

// サンプルのコードも、差し込んだあとで文法が壊れない
const dir = new URL("../games/samples/", import.meta.url);
for (const name of readdirSync(dir)) {
  const code = readFileSync(new URL(`${name}/game.js`, dir), "utf8");
  new Function("GG", "__ggLoop", guardLoops(code, parse));
}
console.log("くり返しの見張り: OK");
