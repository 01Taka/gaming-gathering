// ブラウザのテストを、2つずつ同時に動かす（先に npm run build）。遊び終わるのを待つ時間が長いので、順番に動かすより早い
//   npm run test:browser                              … tests/*.browser.mjs を全部
//   npm run test:browser -- cover festival:1/2        … 選んで動かす。festival:1/2 は、2つに分けた1つ目
// 記録は、1つ終わるごとにまとめて出す
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const tests = resolve(import.meta.dirname, "..", "tests");
const END = ".browser.mjs";
const all = () =>
  readdirSync(tests)
    .filter((f) => f.endsWith(END))
    .map((f) => f.slice(0, -END.length));
const names = process.argv.length > 2 ? process.argv.slice(2) : all();

const run = (name) =>
  new Promise((done) => {
    const start = Date.now();
    const [file, ...args] = name.split(":");
    const child = spawn(process.execPath, [join(tests, file + END), ...args]);
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    child.on("close", (code) => {
      const sec = Math.round((Date.now() - start) / 1000);
      console.log(`${code === 0 ? "ok  " : "FAIL"} ${name}（${sec}秒）\n${log}`);
      done(code === 0);
    });
  });

// 3つ以上だと、GitHub の機械では描画が追いつかず、ゲームの時間が伸びて時間切れになる
const queue = [...names];
const failed = [];
const worker = async () => {
  for (let name = queue.shift(); name; name = queue.shift())
    if (!(await run(name))) failed.push(name);
};
await Promise.all([worker(), worker()]);
if (failed.length) console.error(`失敗: ${failed.join("、")}`);
process.exit(failed.length ? 1 : 0);
