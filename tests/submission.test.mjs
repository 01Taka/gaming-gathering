// 提出のスクリプト（scripts/submission.mjs）の、表紙の扱いを確かめる。
// 使い捨てのリポジトリと、にせの GitHub API の上で動かす（ネットにはつながない）
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "gg-submission-"));
const work = join(dir, "work");
const origin = join(dir, "origin.git");
const MEMBER = "2026-maple-otter";
const GAME = "k7q2xm4p";
const BRANCH = `submission/${MEMBER}/${GAME}`;
const year = new Date(Date.now() + 9 * 3600 * 1000).getUTCFullYear();
const folder = `games/${year}/${MEMBER}/${GAME}-cat-fish`;

const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
/** 提出のブランチにあるファイルの中身（なければ null） */
const inBranch = (path) => {
  try {
    return execFileSync("git", ["show", `${BRANCH}:${path}`], {
      cwd: origin,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
};

// にせの GitHub: 開いている PR は1つだけ
let pr = null;
const comments = [];
const api = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const url = new URL(req.url, "http://x");
    let out = {};
    if (req.method === "GET" && url.pathname.endsWith("/pulls"))
      out = pr && url.searchParams.get("head") === `o:${pr.head}` ? [pr] : [];
    if (url.pathname.endsWith("/files")) out = [];
    if (req.method === "POST" && url.pathname.endsWith("/pulls"))
      out = pr = {
        number: 7,
        html_url: "https://github.com/o/r/pull/7",
        head: JSON.parse(body).head,
      };
    if (req.method === "PATCH") out = pr;
    if (url.pathname.endsWith("/comments")) comments.push(JSON.parse(body).body);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
  });
});
await new Promise((r) => api.listen(0, "127.0.0.1", r));

/** JPEG に見える、640×360 の表紙（tag で中身を変える） */
const jpeg = (tag, width = 640) =>
  Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 104, width >> 8, width & 255, 3],
    ...new Array(20).fill(tag),
  ]);
const code = (n) =>
  `GG.defineGame({\n  api: 1,\n  gameId: "${GAME}",\n  meta: {\n    title: "ねこ",\n    slug: "cat-fish",\n    howToPlay: "x",\n  },\n  controls: "move",\n  setup() {\n    this.n = ${n};\n  },\n});\n`;

/** Actions のジョブと同じように、main をチェックアウトしたところから動かす */
async function run(env, inputs) {
  git(work, "checkout", "-q", "-f", "main");
  const output = join(dir, "output");
  writeFileSync(output, "");
  writeFileSync(
    join(dir, "event.json"),
    JSON.stringify({ repository: { default_branch: "main" }, inputs }),
  );
  await promisify(execFile)(process.execPath, [join(work, "scripts/submission.mjs")], {
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      GITHUB_TOKEN: "x",
      GITHUB_REPOSITORY: "o/r",
      GITHUB_API_URL: `http://127.0.0.1:${api.address().port}`,
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_EVENT_PATH: join(dir, "event.json"),
      GITHUB_OUTPUT: output,
      ...env,
    },
  });
  return Object.fromEntries(
    readFileSync(output, "utf8")
      .trim()
      .split("\n")
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
}

let count = 0;
/** 中継と同じように inbox ブランチに置いて、提出する */
async function submit(payload) {
  const ticket = `t00000${++count}`;
  git(work, "checkout", "-q", "-f", "--orphan", ticket);
  writeFileSync(
    join(work, "submission.json"),
    JSON.stringify({ memberId: MEMBER, gameId: GAME, title: "ねこ", ...payload }),
  );
  git(work, "add", "submission.json");
  git(work, "commit", "-q", "-m", "inbox");
  git(work, "push", "-q", "origin", `HEAD:refs/heads/inbox/${ticket}`);
  return run({}, { mode: "submit", ticket, member: MEMBER, game: GAME, from: "" });
}
/** 起動テストのあとの報告。shot は、起動テストのジョブが撮った表紙 */
const report = (out, shot, state = "ok") => {
  if (shot) writeFileSync(join(dir, "cover.jpg"), shot);
  else rmSync(join(dir, "cover.jpg"), { force: true });
  return run(
    {
      GG_STAGE: "launch-report",
      GG_SUBMIT_STATE: out.state,
      GG_PR_URL: out.pr,
      GG_LAUNCH_RESULT: JSON.stringify({ state, message: "", errors: [] }),
      GG_COVER_FILE: join(dir, "cover.jpg"),
      GG_COVER_FOLDER: out.cover,
    },
    { ticket: "t000000" },
  );
};
const dataUrl = (bytes) => `data:image/jpeg;base64,${bytes.toString("base64")}`;
const cover = () => inBranch(`${folder}/cover.jpg`);

try {
  mkdirSync(work);
  git(dir, "init", "-q", "--bare", origin);
  git(work, "init", "-q", "-b", "main");
  git(work, "config", "user.name", "test");
  git(work, "config", "user.email", "test@example.com");
  for (const d of ["scripts", "apps/studio"])
    cpSync(join(root, d), join(work, d), { recursive: true });
  cpSync(join(root, "package.json"), join(work, "package.json"));
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "main");
  git(work, "remote", "add", "origin", `file://${origin}`);
  git(work, "push", "-q", "origin", "main");

  // 選んだ表紙は、そのまま入る
  let out = await submit({ code: code(1), cover: dataUrl(jpeg(1)) });
  assert.equal(out.state, "ok");
  assert.equal(out.cover, "");
  assert.deepEqual(cover(), jpeg(1));
  await report(out, jpeg(9));
  assert.deepEqual(cover(), jpeg(1), "選んだ表紙を、自動で撮ったもので上書きしない");

  // コードが同じでも、表紙だけの出し直しができる
  out = await submit({ code: code(1), cover: dataUrl(jpeg(2)) });
  assert.equal(out.state, "ok");
  assert.deepEqual(cover(), jpeg(2));

  // 表紙がなくコードが変わったら、自動で撮ったものに替わる。撮れなければ前のまま
  out = await submit({ code: code(2) });
  assert.equal(out.cover, folder);
  assert.deepEqual(cover(), jpeg(2));
  await report(out, null);
  assert.deepEqual(cover(), jpeg(2));
  await report(out, jpeg(3, 100));
  assert.deepEqual(cover(), jpeg(2), "決まりに合わない画像は入れない");
  await report(out, jpeg(3), "hang");
  assert.deepEqual(cover(), jpeg(2), "起動テストで止まったら入れない");
  assert.ok(!comments.some((c) => c.includes("自動で撮った")));
  await report(out, jpeg(3));
  assert.deepEqual(cover(), jpeg(3));
  assert.match(comments.at(-1), /自動で撮った/);
  assert.match(inBranch(`${folder}/game.js`).toString(), /this\.n = 2/);

  // 中身も表紙も同じなら、変わらない。おかしな表紙は、ないのと同じ
  out = await submit({ code: code(2) });
  assert.equal(out.state, "same");
  assert.equal(out.cover, "");
  out = await submit({ code: code(3), cover: "data:text/html;base64,AAAA" });
  assert.equal(out.state, "ok");
  assert.equal(out.cover, folder);

  // フォルダの場所がおかしければ、何もしない
  const before = cover();
  await report({ ...out, cover: `${folder}/../../x` }, jpeg(4));
  assert.deepEqual(cover(), before);

  // メンバーIDを直して移すと、表紙も移る
  await run(
    {},
    { mode: "move", ticket: "t000099", member: "2026-kind-gull", game: GAME, from: MEMBER },
  );
  const moved = execFileSync(
    "git",
    [
      "show",
      `submission/2026-kind-gull/${GAME}:${folder.replace(MEMBER, "2026-kind-gull")}/cover.jpg`,
    ],
    { cwd: origin },
  );
  assert.deepEqual(moved, before);
  console.log("submission: ok");
} finally {
  api.close();
  rmSync(dir, { recursive: true, force: true });
}
