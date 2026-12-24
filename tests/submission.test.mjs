// 提出のスクリプト（scripts/submission.mjs）の、サムネイルの扱い・自動マージ・自信作・作品の移動を確かめる。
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
// PR で変わったファイル（自動マージの判断に使う）と、届いた書き込み
let prFiles = [];
let calls = [];
let mergeFails = 0;
const api = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const url = new URL(req.url, "http://x");
    let out = {};
    if (req.method === "GET" && url.pathname.endsWith("/pulls"))
      out = pr && url.searchParams.get("head") === `o:${pr.head}` ? [pr] : [];
    if (url.pathname.endsWith("/files")) out = prFiles;
    if (req.method !== "GET")
      calls.push({ path: url.pathname, body: body ? JSON.parse(body) : null });
    if (url.pathname.endsWith("/merge") && mergeFails-- > 0) return res.writeHead(405).end("{}");
    if (req.method === "POST" && url.pathname.endsWith("/pulls"))
      out = pr = {
        number: 7,
        html_url: "https://github.com/o/r/pull/7",
        head: JSON.parse(body).head,
      };
    if (req.method === "PATCH") out = pr;
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
  });
});
await new Promise((r) => api.listen(0, "127.0.0.1", r));

/** JPEG に見える、640×360 のサムネイル（tag で中身を変える） */
const jpeg = (tag, width = 640) =>
  Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 104, width >> 8, width & 255, 3],
    ...new Array(20).fill(tag),
  ]);
const code = (n) =>
  `GG.defineGame({\n  api: 1,\n  gameId: "${GAME}",\n  meta: {\n    title: "ねこ",\n    slug: "cat-fish",\n    description: "x",\n  },\n  controls: { move: "移動" },\n  setup() {\n    this.n = ${n};\n  },\n});\n`;

/** Actions のジョブと同じように、main をチェックアウトしたところから動かす */
async function run(inputs, env = {}) {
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
  return run({
    mode: "submit",
    ticket,
    member: MEMBER,
    game: payload.gameId ?? GAME,
    from: "",
  });
}
const dataUrl = (bytes) => `data:image/jpeg;base64,${bytes.toString("base64")}`;
const cover = () => inBranch(`${folder}/cover.jpg`);

try {
  mkdirSync(work);
  git(dir, "init", "-q", "--bare", origin);
  git(work, "init", "-q", "-b", "main");
  git(work, "config", "user.name", "test");
  git(work, "config", "user.email", "test@example.com");
  for (const d of ["scripts", "packages/shared"])
    cpSync(join(root, d), join(work, d), { recursive: true });
  cpSync(join(root, "package.json"), join(work, "package.json"));
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "main");
  git(work, "remote", "add", "origin", `file://${origin}`);
  git(work, "push", "-q", "origin", "main");

  // 送られたサムネイルが、作品と一緒に入る
  let out = await submit({ code: code(1), cover: dataUrl(jpeg(1)) });
  assert.equal(out.state, "ok");
  assert.deepEqual(cover(), jpeg(1));

  // コードが同じでも、サムネイルだけの出し直しができる
  out = await submit({ code: code(1), cover: dataUrl(jpeg(2)) });
  assert.equal(out.state, "ok");
  assert.deepEqual(cover(), jpeg(2));
  out = await submit({ code: code(1), cover: dataUrl(jpeg(2)) });
  assert.equal(out.state, "same");

  // 届かなかったとき（中継が前の版）と、決まりに合わないものは、前のサムネイルを残す
  for (const [n, bad] of [
    [2, undefined],
    [3, dataUrl(jpeg(3, 100))],
    [4, "data:text/html;base64,AAAA"],
  ]) {
    out = await submit({ code: code(n), cover: bad });
    assert.equal(out.state, "ok");
    assert.deepEqual(cover(), jpeg(2));
    assert.ok(inBranch(`${folder}/game.js`).toString().includes(`this.n = ${n};`));
  }

  // 起動テストに通ったら、テストしたのと同じ中身（sha）を自動でマージして、サイトを公開する
  const sha = git(origin, "rev-parse", BRANCH).trim();
  assert.equal(out.sha, sha);
  const own = [{ filename: `${folder}/game.js` }];
  const launchReport = async ({ state = "ok", files = own, env = {} } = {}) => {
    calls = [];
    prFiles = files;
    await run(
      { mode: "submit", ticket: "t000050", member: MEMBER, game: GAME, from: "" },
      {
        GG_STAGE: "launch-report",
        GG_AUTO_MERGE: "on",
        GG_SUBMIT_STATE: "ok",
        GG_SUBMIT_SHA: sha,
        GG_PR_URL: "https://github.com/o/r/pull/7",
        GG_LAUNCH_RESULT: JSON.stringify({ state, message: "", errors: [] }),
        ...env,
      },
    );
    const of = (end) => calls.filter((c) => c.path.endsWith(end));
    return {
      merges: of("/merge"),
      deploys: of("/pages.yml/dispatches"),
      comment: of("/7/comments")[0].body.body,
    };
  };
  let r = await launchReport();
  assert.deepEqual(r.merges[0].body, { sha, merge_method: "merge" });
  assert.deepEqual(r.deploys[0].body, { ref: "main" });
  assert.ok(r.comment.includes("自動でマージしました"));
  // GitHub の準備がまだなら、やり直す
  mergeFails = 1;
  r = await launchReport();
  assert.equal(r.merges.length, 2);
  assert.equal(r.deploys.length, 1);
  mergeFails = 0;
  // 通らなかった・テストできなかった・設定がないとき・ほかの場所も変わるときは、マージしない
  for (const o of [
    { state: "hang" },
    { state: "boot-error" },
    { state: "skipped" },
    { env: { GG_AUTO_MERGE: "" } },
    { files: [...own, { filename: "festival/2027.js" }] },
  ]) {
    r = await launchReport(o);
    assert.equal(r.merges.length + r.deploys.length, 0, JSON.stringify(o));
  }
  assert.ok(r.comment.includes("自動ではマージしません"));

  // メンバーIDを直して移すと、サムネイルも移る
  await run({
    mode: "move",
    ticket: "t000099",
    member: "2026-kind-gull",
    game: GAME,
    from: MEMBER,
  });
  const moved = execFileSync(
    "git",
    [
      "show",
      `submission/2026-kind-gull/${GAME}:${folder.replace(MEMBER, "2026-kind-gull")}/cover.jpg`,
    ],
    { cwd: origin },
  );
  assert.deepEqual(moved, jpeg(2));

  // 自信作: main にある作品の数で上限が決まる。main に直接入れて、サイトを公開する
  const ids = ["aaaaaaa2", "bbbbbbb2", "ccccccc2", "ddddddd2"];
  const place = (id, y = year) => `games/${y}/${MEMBER}/${id}-cat`;
  const addWork = (path) => {
    mkdirSync(join(work, path), { recursive: true });
    writeFileSync(join(work, path, "game.js"), code(1));
  };
  git(work, "checkout", "-q", "-f", "main");
  for (const id of ids.slice(0, 3)) addWork(place(id));
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "works");
  git(work, "push", "-q", "origin", "main");
  const favorites = () =>
    git(origin, "ls-tree", "-r", "--name-only", "main")
      .split("\n")
      .filter((f) => f.endsWith("/favorite"));
  const mark = async (marks) => {
    calls = [];
    await run({
      mode: "favorite",
      ticket: "t000077",
      member: MEMBER,
      game: marks.slice(0, 8),
      marks,
    });
    return calls.filter((c) => c.path.endsWith("/pages.yml/dispatches")).length;
  };
  assert.equal(await mark(`${ids[0]}:on`), 1);
  assert.deepEqual(favorites(), [`${place(ids[0])}/favorite`]);
  // 同じ指定なら何もしない。3本なら1つまで。公開されていない作品には付けられない
  assert.equal(await mark(`${ids[0]}:on`), 0);
  assert.equal(await mark(`${ids[1]}:on`), 0);
  assert.equal(await mark(`${ids[0]}:off,${ids[3]}:on`), 0);
  assert.deepEqual(favorites(), [`${place(ids[0])}/favorite`]);
  // 付け替え。その間に main が進んでいても、やり直して入れる
  const other = join(dir, "other");
  git(dir, "clone", "-q", "-b", "main", `file://${origin}`, other);
  git(other, "config", "user.name", "test");
  git(other, "config", "user.email", "test@example.com");
  mkdirSync(join(other, place(ids[3], year + 1)), { recursive: true });
  writeFileSync(join(other, place(ids[3], year + 1), "game.js"), code(1));
  git(other, "add", "-A");
  git(other, "commit", "-q", "-m", "other");
  git(other, "push", "-q", "origin", "main");
  assert.equal(await mark(`${ids[0]}:off,${ids[1]}:on`), 1);
  assert.deepEqual(favorites(), [`${place(ids[1])}/favorite`]);
  // 年をまたいで4本になったので、2つ目も付けられる
  assert.equal(await mark(`${ids[3]}:on`), 1);
  assert.equal(favorites().length, 2);

  // 作品の移動: 確かめることがなければ、PR を作らずに main に入れて、サイトを公開する
  const GULL = "2026-kind-gull";
  const move = async (id, from, to, env = { GG_AUTO_MERGE: "on" }) => {
    calls = [];
    pr = null;
    await run({ mode: "move", ticket: "t000088", member: to, game: id, from }, env);
    const of = (end) => calls.filter((c) => c.path.endsWith(end));
    return { prs: of("/pulls"), deploys: of("/pages.yml/dispatches").length };
  };
  const inMain = (path) => {
    try {
      return git(origin, "show", `main:${path}`);
    } catch {
      return null;
    }
  };
  const gullPlace = (id) => place(id).replace(MEMBER, GULL);
  let m = await move(ids[1], MEMBER, GULL);
  assert.deepEqual([m.prs.length, m.deploys], [0, 1]);
  assert.equal(inMain(`${place(ids[1])}/game.js`), null);
  assert.ok(inMain(`${gullPlace(ids[1])}/game.js`).includes(`author: "${GULL}"`));
  // 1本目なので、自信作のまま。もう移してあれば、何もしない
  assert.ok(favorites().includes(`${gullPlace(ids[1])}/favorite`));
  m = await move(ids[1], MEMBER, GULL);
  assert.deepEqual([m.prs.length, m.deploys], [0, 0]);
  // その間に main が進んでいても、やり直して入れる。2つ目の自信作は、2本では多いので印が外れる
  git(other, "pull", "-q", "origin", "main");
  writeFileSync(join(other, "note.txt"), "x");
  git(other, "add", "-A");
  git(other, "commit", "-q", "-m", "other");
  git(other, "push", "-q", "origin", "main");
  assert.equal(await mark(`${ids[3]}:off,${ids[0]}:on`), 1);
  writeFileSync(join(other, "note.txt"), "y");
  git(other, "add", "-A");
  git(other, "commit", "-q", "-m", "other2");
  git(other, "pull", "-q", "--no-rebase", "origin", "main");
  git(other, "push", "-q", "origin", "main");
  m = await move(ids[0], MEMBER, GULL);
  assert.deepEqual([m.prs.length, m.deploys], [0, 1]);
  assert.equal(inMain("note.txt").trim(), "y");
  assert.ok(inMain(`${gullPlace(ids[0])}/game.js`));
  assert.ok(!favorites().includes(`${gullPlace(ids[0])}/favorite`));
  // 文化祭のセットに入っている作品と、自動マージが off のときは、PR にする
  git(work, "checkout", "-q", "-f", "main");
  git(work, "pull", "-q", "origin", "main");
  mkdirSync(join(work, "festival"), { recursive: true });
  const set = `GG_FESTIVAL({ sets: [{ games: ["${place(ids[2]).replace("games/", "")}"] }] });`;
  writeFileSync(join(work, "festival/2027.js"), set);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "festival");
  git(work, "push", "-q", "origin", "main");
  m = await move(ids[2], MEMBER, GULL);
  assert.deepEqual([m.prs.length, m.deploys], [1, 0]);
  assert.match(m.prs[0].body.body, /文化祭のセットに入っている作品なので/);
  assert.ok(inMain(`${place(ids[2])}/game.js`), "main はまだ変わらない");
  m = await move(ids[1], GULL, MEMBER, {});
  assert.deepEqual([m.prs.length, m.deploys], [1, 0]);
  // 元に戻す（まだマージされていない PR があれば、続きも PR にする）
  const open = { number: 7, html_url: "https://github.com/o/r/pull/7" };
  const back = async (head) => {
    calls = [];
    pr = head && { ...open, head };
    const inputs = { mode: "move", ticket: "t000089", member: MEMBER, game: ids[1], from: GULL };
    await run(inputs, { GG_AUTO_MERGE: "on" });
    return calls.some((c) => c.path.endsWith("/pages.yml/dispatches"));
  };
  assert.equal(await back(`submission/${MEMBER}/${ids[1]}`), false);
  assert.equal(await back(null), true);
  assert.ok(inMain(`${place(ids[1])}/game.js`).includes(`author: "${MEMBER}"`));

  // 出し直しても、名前が変わっても、自信作のまま
  pr = null;
  const again = code(9).replace(GAME, ids[1]).replace("cat-fish", "dog");
  assert.equal((await submit({ gameId: ids[1], code: again })).state, "ok");
  const tree = git(origin, "ls-tree", "-r", "--name-only", `submission/${MEMBER}/${ids[1]}`);
  assert.ok(tree.includes(`${ids[1]}-dog/favorite`));
  assert.ok(!tree.includes(`${ids[1]}-cat/`));
  console.log("submission: ok");
} finally {
  api.close();
  rmSync(dir, { recursive: true, force: true });
}
