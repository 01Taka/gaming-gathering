// GitHub Actions で動く: 作品の提出（Issue フォーム）を読み、ZIP をチェックして PR を作る。
// Issue の本文と ZIP の中身は生徒が書いたものなので、決まった形のもの以外は使わず、コードも実行しない。
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

import { MEMBER_ID_RE } from "../apps/studio/member-id.js";
import { checkPackage, GAME_ID_RE, LIMITS, readMeta } from "../apps/studio/rules.js";
import { readZip } from "../apps/studio/zip.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
const issue = event.issue;
const defaultBranch = event.repository.default_branch;

async function api(method, path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

const comment = (text) =>
  api("POST", `/repos/${repo}/issues/${issue.number}/comments`, { body: text });

/** Issue フォームの本文から「### 見出し」ごとの値を取り出す */
function parseForm(body) {
  const fields = {};
  const parts = String(body ?? "").split(/^###\s+/m);
  for (const part of parts.slice(1)) {
    const nl = part.indexOf("\n");
    const label = part.slice(0, nl).trim();
    const value = part.slice(nl + 1).trim();
    fields[label] = value === "_No response_" ? "" : value;
  }
  return fields;
}

async function downloadZip(text) {
  const m = /https:\/\/github\.com\/user-attachments\/files\/\d+\/[^\s)\]"'<>]+/.exec(text);
  if (!m)
    return {
      error:
        "ZIPファイルが見つかりません。ZIPをフォームの「ZIPファイル」欄にドラッグしてください。",
    };
  let res = await fetch(m[0]);
  if (res.status === 404 || res.status === 403) {
    res = await fetch(m[0], { headers: { authorization: `Bearer ${token}` } });
  }
  if (!res.ok) return { error: `ZIPをダウンロードできませんでした（${res.status}）` };
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > LIMITS.total + 1024 * 1024) return { error: "ZIPが大きすぎます" };
  return { bytes };
}

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function failMessage(errors, warnings = []) {
  return [
    "❌ **提出を受け付けられませんでした**",
    "",
    ...errors.map((e) => `- ${e}`),
    ...(warnings.length ? ["", "注意:", ...warnings.map((w) => `- ${w}`)] : []),
    "",
    "直したら、このIssueを編集（右上の … → Edit）して、新しいZIPを貼り直してください。もう一度チェックされます。",
  ].join("\n");
}

async function main() {
  const fields = parseForm(issue.body);
  // 公開されるので学籍番号ではなくメンバーID（制作ページが学籍番号から自動で決めたもの）を使う
  const memberId = (fields["メンバーID"] ?? "").trim().toLowerCase();
  const formGameId = (fields["作品ID"] ?? "").trim();
  const errors = [];
  if (!MEMBER_ID_RE.test(memberId))
    errors.push(
      "メンバーIDが正しくありません。制作ページの「📦 保存・提出」にあるメンバーID（例: 2026-maple-otter）を書いてください（学籍番号は書かないでください）",
    );
  if (formGameId && !GAME_ID_RE.test(formGameId))
    errors.push("作品IDは半角の小文字・数字・- で2〜30文字にしてください");
  if (errors.length) return comment(failMessage(errors));

  const dl = await downloadZip(fields["ZIPファイル"] ?? "");
  if (dl.error) return comment(failMessage([dl.error]));

  let files;
  try {
    files = await readZip(dl.bytes, { maxTotal: LIMITS.total + 1024 * 1024 });
  } catch (err) {
    return comment(failMessage([`ZIPを開けませんでした: ${err.message}`]));
  }
  const result = checkPackage(files);
  if (result.code !== null) {
    try {
      // 文法だけを確かめる（実行はしない）
      new Script(result.code, { filename: "game.js" });
    } catch (err) {
      const line = /game\.js:(\d+)/.exec(String(err.stack))?.[1];
      result.errors.push(
        `game.js に文法エラーがあります${line ? `（${line} 行目付近）` : ""}: ${err.message}`,
      );
    }
  }
  // 作品で使えるのはライブラリ（library/）の素材だけ。ファイルの素材は受け付けない
  // （フリー素材の多くは再配布が禁止されていて、公開リポジトリに置けないため）
  if (result.assets.length) {
    result.errors.push(
      `素材のファイル（${result.assets.map((a) => `${a.name}.${a.ext}`).join("、")}）は提出できません。作品で使えるのはライブラリの素材だけです。制作ページの「提出用ZIPをダウンロード」で作り直してください（自分だけの素材は、代わりのライブラリ素材になります）。`,
    );
  }
  const meta = readMeta(result.code ?? "");
  if (meta.author && meta.author !== memberId) {
    result.warnings.push(`game.js の author（${meta.author}）がメンバーIDと違います`);
  }
  // 作品IDは game.js の id（AIが決めたもの）を優先し、なければフォームの値を使う
  const gameId = GAME_ID_RE.test(meta.id) ? meta.id : formGameId;
  if (!gameId) {
    result.errors.push(
      "作品IDがありません（game.js に id を書くか、フォームの「作品ID」に入れてください）",
    );
  } else if (formGameId && formGameId !== gameId) {
    result.warnings.push(
      `フォームの作品ID（${formGameId}）ではなく、game.js の id（${gameId}）を使いました`,
    );
  }
  if (result.errors.length) return comment(failMessage(result.errors, result.warnings));

  // 年は提出した日の日本時間の年
  const year = new Date(Date.now() + 9 * 3600 * 1000).getUTCFullYear();
  const folder = `games/${year}/${memberId}/${gameId}`;
  const dir = join(root, folder);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "game.js"), result.code);
  for (const a of result.assets) writeFileSync(join(dir, "assets", `${a.name}.${a.ext}`), a.data);
  if (result.assets.length === 0) rmSync(join(dir, "assets"), { recursive: true });

  const branch = `submission/${memberId}/${gameId}`;
  git("config", "user.name", "github-actions[bot]");
  git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
  git("checkout", "-B", branch);
  git("add", "--all", "--", folder);
  if (!git("status", "--porcelain", "--", folder)) {
    return comment(`ℹ️ 前回の提出と中身が同じだったので、変更はありません。（${folder}）`);
  }
  git(
    "commit",
    "-m",
    `作品の提出: ${meta.title || gameId}（${memberId}）`,
    "-m",
    `Issue #${issue.number}`,
  );
  git("push", "--force", "origin", branch);

  const owner = repo.split("/")[0];
  const open = await api(
    "GET",
    `/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(branch)}`,
  );
  const title = `作品の提出: ${meta.title || gameId}（${memberId}）`;
  const body = [
    `#${issue.number} からの自動提出です。`,
    "",
    `- 場所: \`${folder}\``,
    `- タイトル: ${meta.title || "(なし)"}`,
    `- 素材: ${result.assets.length} 個`,
    ...(result.warnings.length ? ["", "注意:", ...result.warnings.map((w) => `- ${w}`)] : []),
    "",
    "管理者は遊んで確かめてからマージしてください。マージするとギャラリーに載ります。",
    "",
    `Closes #${issue.number}`,
  ].join("\n");
  const pr = open.length
    ? await api("PATCH", `/repos/${repo}/pulls/${open[0].number}`, { title, body })
    : await api("POST", `/repos/${repo}/pulls`, { title, body, head: branch, base: defaultBranch });

  await comment(
    [
      "✅ **チェックを通りました。**",
      "",
      `提出の PR: ${pr.html_url}`,
      "先輩が遊んで確かめてからマージします。マージされるとギャラリーに載ります。",
      ...(result.warnings.length ? ["", "注意:", ...result.warnings.map((w) => `- ${w}`)] : []),
      "",
      "出し直すときは、このIssueを編集して新しいZIPを貼り直してください。",
    ].join("\n"),
  );
}

main().catch(async (err) => {
  console.error(err);
  try {
    await comment("⚠️ 自動チェックの途中で問題が起きました。先輩に知らせてください。");
  } catch {
    // コメントもできないときはログだけ残す
  }
  process.exit(1);
});
