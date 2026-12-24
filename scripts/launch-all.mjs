// games/ の全作品に起動テスト（scripts/launch-test.mjs）をする。エンジンの変更で、前の作品が動かなくなっていないかを見る。
//   npm run gg:engine && node scripts/launch-all.mjs [1/2]
// 1/2 のように渡すと、2つに分けた1つ目だけ動かす（CI で台数を分ける。作品が増えて遅くなったら、分ける数を増やす）
// 1本でも、固まる・起動できない・途中でエラーになる・テストできない（Chrome がないなど）があれば失敗にする
import { execFile } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { listGameRefs } from "./festival-config.mjs";

const run = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [part, parts] = (process.argv[2] ?? "1/1").split("/").map(Number);
const queue = listGameRefs(join(root, "games")).filter((_, i) => i % parts === part - 1);
const total = queue.length;
let failed = 0;

async function launch(ref) {
  // エンジンの変更は後半にも効くので、終わりまで遊ぶ
  const args = [
    join(root, "scripts/launch-test.mjs"),
    join(root, "games", ref, "game.js"),
    "--full",
  ];
  try {
    const { stdout } = await run(process.execPath, args, {
      timeout: 3 * 60 * 1000,
    });
    return JSON.parse(stdout.trim().split("\n").at(-1));
  } catch (err) {
    return { state: "skipped", message: `テストが途中で止まりました: ${err.message}`, errors: [] };
  }
}

async function worker() {
  for (let ref = queue.shift(); ref; ref = queue.shift()) {
    const r = await launch(ref);
    const ok = r.state === "ok" && !r.errors.length;
    if (!ok) failed++;
    const why = [r.message, ...r.errors].filter(Boolean).join(" / ");
    console.log(`${ok ? "ok  " : "FAIL"} ${ref}${ok ? "" : ` [${r.state}] ${why}`}`);
  }
}

// 重くなると固まったと取り違えるので、同時に3本まで
await Promise.all([worker(), worker(), worker()]);
console.log(failed ? `${total} 本のうち ${failed} 本に問題があります` : `全 ${total} 本 ok`);
process.exit(failed ? 1 : 0);
