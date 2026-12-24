// ブラウザのテストを、同時に動かす（先に npm run build）。遊び終わるのを待つ時間がほとんどなので、順番に動かすより早い
//   node scripts/test-browser.mjs studio site festival:1/2
// festival:1/2 は、tests/festival.browser.mjs のテストを2つに分けた1つ目。記録は、1つ終わるごとにまとめて出す
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";

const tests = resolve(import.meta.dirname, "..", "tests");
const names = process.argv.slice(2);
if (!names.length) {
  console.error("動かすテストの名前を書いてください（例: studio site festival:1/2）");
  process.exit(1);
}

const run = (name) =>
  new Promise((done) => {
    const start = Date.now();
    const [file, ...args] = name.split(":");
    const child = spawn(process.execPath, [join(tests, `${file}.browser.mjs`), ...args]);
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    child.on("close", (code) => {
      const sec = Math.round((Date.now() - start) / 1000);
      console.log(`${code === 0 ? "ok  " : "FAIL"} ${name}（${sec}秒）\n${log}`);
      done(code === 0);
    });
  });

const results = await Promise.all(names.map(run));
const failed = names.filter((_, i) => !results[i]);
if (failed.length) console.error(`失敗: ${failed.join("、")}`);
process.exit(failed.length ? 1 : 0);
