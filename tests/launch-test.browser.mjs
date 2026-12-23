// 起動テスト（scripts/launch-test.mjs）が、遊べない作品だけを止めることを確かめる（npm run test:launch）
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "gg-launch-test-"));
const game = (body) =>
  `GG.defineGame({ api: 1, meta: { title: "x", author: "sample" }, controls: { space: "x" }, timeLimit: 60, ${body} });`;

const cases = [
  ["ふつうの作品", game("setup() {}, update() {}"), "ok", 0],
  ["update がない作品", game("setup() {}"), "ok", 0],
  ["始まるときのエラー", game("setup() { nope(); }"), "boot-error", 0],
  ["始まってすぐのエラー", game("update() { nope(); }"), "boot-error", 0],
  [
    "途中のエラー（知らせるだけ）",
    game("setup() { this.t = 0; }, update(g, dt) { this.t += dt; if (this.t > 5) nope(); }"),
    "ok",
    1,
  ],
  ["文法エラー", "GG.defineGame({", "boot-error", 1],
  ["終わらないくり返し", game("setup() { while (true) {} }"), "hang", 0],
];

async function check([name, code, state, errors], i) {
  const file = join(dir, `${i}.js`);
  writeFileSync(file, code);
  const { stdout } = await promisify(execFile)(process.execPath, [
    join(root, "scripts/launch-test.mjs"),
    file,
  ]);
  const r = JSON.parse(stdout.trim().split("\n").at(-1));
  assert.equal(r.state, state, `${name}: ${stdout}`);
  assert.equal(r.errors.length, errors, `${name}: ${stdout}`);
  console.log(`ok   起動テスト: ${name}`);
}

try {
  // 重くなると固まったと取り違えるので、同時に2本まで
  const queue = cases.map((c, i) => [c, i]);
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await check(...next);
  };
  await Promise.all([worker(), worker()]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
