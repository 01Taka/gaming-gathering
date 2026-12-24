// GitHub Actions で動く: 作品を受け取ってチェックし、PR を作る。受け取り方は4つ。
//   ・Issue フォーム「[提出]」（ZIP を添付）                       … issues イベント
//   ・制作ページの「🚀 提出する」（中継の Apps Script から）       … workflow_dispatch（mode: submit）
//   ・学籍番号を直した人の作品の移動（中継の Apps Script から）     … workflow_dispatch（mode: move）。ふつうは PR を作らず main に入れる
//   ・自信作の印の付け替え（中継の Apps Script から）               … workflow_dispatch（mode: favorite）。PR は作らず main に入れる
// 中継は作品の鍵を確かめてから呼ぶので、ここでは鍵を見ない。結果は中継に知らせる（GG_RELAY_URL）。
// Issue の本文と作品の中身は生徒が書いたものなので、決まった形のもの以外は使わず、コードも実行しない。
// 作品を実際に動かす起動テスト（scripts/launch-test.mjs）は、書き込みの権限もトークンもない別のジョブで並べて動かす
// （生徒を待たせないよう、PR はテストを待たずに作る）。そのジョブはこのスクリプトを GG_STAGE=extract で呼び、
// game.js を取り出すだけにする。テストの結果（GG_LAUNCH_RESULT）は、両方が終わってから GG_STAGE=launch-report で
// PR・Issue・中継に知らせる。
// 起動テストに通った「🚀 提出する」の提出は、そこで自動でマージして公開する（GG_AUTO_MERGE が on のときだけ）。
// 作品の移動も、確かめることがなければ main に直接入れる（同じ変数が on のときだけ）。
// Issue からの提出・文化祭のセットに入っている作品は、人が確かめてマージする（scripts/auto-merge.mjs）。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

import {
  checkPackage,
  controlsText,
  COVER_FILE,
  coverBytes,
  FAVORITE_FILE,
  GAME_ID_RE,
  gameIdOf,
  LIMITS,
  MEMBER_ID_RE,
  readMeta,
  readZip,
  setMetaFields,
  workFolderName,
} from "../packages/shared/src/index.ts";
import { festivalRefs, manualReason, moveReason } from "./auto-merge.mjs";
import { applyFavorites, parseMarks, trimFavorite } from "./favorites.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const apiBase = process.env.GITHUB_API_URL || "https://api.github.com";
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
const defaultBranch = event.repository.default_branch;
// ワンクリック提出の中継（Apps Script）。設定されていれば、作品の上書きは中継（鍵つき）からだけ受け付ける
const relayUrl = (process.env.GG_RELAY_URL || "").trim();
const relaySecret = process.env.GG_RELAY_SECRET || "";
const TICKET_RE = /^t[0-9a-z]{6,20}$/;
const PR_URL_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)$/;
// 起動テストの結果（別のジョブから。なければ空）
const launchResult = (process.env.GG_LAUNCH_RESULT || "").trim();
// 自動マージ（リポジトリの変数）。中継に合言葉を設定してから on にする（合言葉がないと、だれの提出でも公開されるため）
const autoMerge = (process.env.GG_AUTO_MERGE || "").trim() === "on";
// 自動でマージするときの公開（main への push では、Actions がしたマージだと動かないので、手で呼ぶ）
const PAGES_WORKFLOW = "pages.yml";
// 起動テストで止まった PR に付けるラベル（マージしない印）
const LAUNCH_NG_LABEL = "起動テストで止まった";

async function api(method, path, body) {
  const res = await fetch(`${apiBase}${path}`, {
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

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

/** マージ前の作品を遊べるページ（apps/site/playtest.html）へのリンク。folder は games/ からの場所 */
function playtestLink(folder) {
  const [owner, name] = repo.split("/");
  return `**[▶ テストプレイ](https://${owner.toLowerCase()}.github.io/${name}/playtest.html?game=${folder})**（マージする前に、ブラウザでそのまま遊べます）`;
}

/** 提出した日の日本時間の年 */
function jstYear() {
  return new Date(Date.now() + 9 * 3600 * 1000).getUTCFullYear();
}

/**
 * 作品のフォルダ（games/<年>/<メンバーID>/<安全な名前>-<作品ID>）を、年を問わず探す。今の作業ツリーの中で。
 * 安全な名前は変わることがあるので、作品ID の部分で照合する
 */
function findWorkFolder(memberId, gameId) {
  const gamesDir = join(root, "games");
  if (!existsSync(gamesDir)) return null;
  for (const year of readdirSync(gamesDir).sort()) {
    if (!/^\d{4}$/.test(year)) continue;
    const dir = join(gamesDir, year, memberId);
    if (!existsSync(dir)) continue;
    const name = readdirSync(dir).find(
      (n) => gameIdOf(n) === gameId && existsSync(join(dir, n, "game.js")),
    );
    if (name) return `games/${year}/${memberId}/${name}`;
  }
  return null;
}

/** 文化祭のセット（festival/*.js）に書いてある作品の場所を、olds から target に書き換える */
function rewriteFestival(olds, target) {
  const changed = [];
  const festivalDir = join(root, "festival");
  if (!olds.length || !existsSync(festivalDir)) return changed;
  const newRef = target.slice("games/".length);
  for (const name of readdirSync(festivalDir)) {
    if (!name.endsWith(".js")) continue;
    const file = join(festivalDir, name);
    const text = readFileSync(file, "utf8");
    let next = text;
    for (const old of olds) {
      const oldRef = old.slice("games/".length);
      next = next.split(`"${oldRef}"`).join(`"${newRef}"`).split(`'${oldRef}'`).join(`'${newRef}'`);
    }
    if (next !== text) {
      writeFileSync(file, next);
      changed.push(`festival/${name}`);
    }
  }
  return changed;
}

async function openPr(branch) {
  const owner = repo.split("/")[0];
  const list = await api(
    "GET",
    `/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(branch)}`,
  );
  return list[0] ?? null;
}

/**
 * 作業するブランチに移る。まだマージされていない PR があればその続きから、なければ main から。
 * （作品の移動の PR のあとに出し直しても、移動が消えないように）
 */
async function checkoutWorkBranch(branch, mainSha) {
  const pr = await openPr(branch);
  if (pr) {
    git("fetch", "--depth=1", "origin", `refs/heads/${branch}`);
    git("checkout", "-B", branch, "FETCH_HEAD");
  } else {
    git("checkout", "-B", branch, mainSha);
  }
  return pr;
}

/** 変更をコミットして push し、PR を作る（あれば更新する） */
async function publish({ branch, paths, commit, title, body }) {
  // git mv・git rm で消えた場所は、もう git に伝えてあるので add しない（add すると失敗する）
  const present = paths.filter((p) => existsSync(join(root, p)));
  if (present.length) git("add", "--all", "--", ...present);
  if (!git("status", "--porcelain", "--", ...paths)) return null;
  git("commit", "-m", commit, "-m", body.split("\n")[0]);
  git("push", "--force", "origin", branch);
  const open = await openPr(branch);
  return open
    ? await api("PATCH", `/repos/${repo}/pulls/${open.number}`, { title, body })
    : await api("POST", `/repos/${repo}/pulls`, { title, body, head: branch, base: defaultBranch });
}

/**
 * PR を作らずに main に入れる。ほかの人の変更とぶつかったら、最新の main で change からやり直す。
 * change はファイルを変えて、変わった場所と記録の言葉を返す（変えることがなければ null）。入れたら true
 */
async function pushToMain(change) {
  for (let left = 4; ; left--) {
    const done = change();
    if (!done) return false;
    git("add", "--all", "--", ...done.paths);
    git("commit", "-m", done.message, ...(done.note ? ["-m", done.note] : []));
    try {
      git("push", "origin", `HEAD:refs/heads/${defaultBranch}`);
      return true;
    } catch (err) {
      if (!left) throw err;
      git("fetch", "--depth=1", "origin", `refs/heads/${defaultBranch}`);
      git("reset", "--hard", "FETCH_HEAD");
    }
  }
}

// ---------------- 作品のチェック ----------------

/** 提出された中身を確かめ、作品IDを決める */
function checkWork(files, memberId, formGameId) {
  const result = checkPackage(files);
  const { errors, warnings } = result;
  if (result.code !== null) {
    try {
      // 文法だけを確かめる（実行はしない）
      new Script(result.code, { filename: "game.js" });
    } catch (err) {
      const line = /game\.js:(\d+)/.exec(String(err.stack))?.[1];
      errors.push(
        `game.js に文法エラーがあります${line ? `（${line} 行目付近）` : ""}: ${err.message}`,
      );
    }
  }
  // 作品で使えるのはライブラリ（library/）の素材だけ。ファイルの素材は受け付けない
  // （フリー素材の多くは再配布が禁止されていて、公開リポジトリに置けないため）
  if (result.assets.length) {
    errors.push(
      `素材のファイル（${result.assets.map((a) => `${a.name}.${a.ext}`).join("、")}）は提出できません。作品で使えるのはライブラリの素材だけです。制作ページの「提出用ZIPをダウンロード」で作り直してください（オリジナル素材は提出に入りません）。`,
    );
  }
  const meta = readMeta(result.code ?? "");
  if (meta.author && meta.author !== memberId) {
    warnings.push(`game.js の author（${meta.author}）がメンバーIDと違います`);
  }
  if (result.code !== null && !meta.description.trim())
    warnings.push("遊び方の説明（description）が空です");
  // 作品IDは game.js の gameId を優先し、なければフォームの値を使う
  const gameId = GAME_ID_RE.test(meta.id) ? meta.id : formGameId;
  if (!gameId) {
    errors.push(
      "作品IDがありません（game.js に gameId を書くか、フォームの「作品ID」に入れてください）",
    );
  } else if (formGameId && formGameId !== gameId) {
    warnings.push(
      `フォームの作品ID（${formGameId}）ではなく、game.js の gameId（${gameId}）を使いました`,
    );
  }
  return { errors, warnings, code: result.code, cover: result.cover, gameId, meta };
}

/**
 * 起動テスト（ブラウザで実際に動かした結果）を読む。
 * 固まった（無限ループ）・起動できない・始まってすぐ止まる → failed。遊んでいる途中のエラーとテストできなかったときは注意
 * @returns {{ state: "ok" | "hang" | "boot-error" | "skipped", failed: boolean, lines: string[] }}
 */
function readLaunchTest() {
  let r = null;
  try {
    r = launchResult ? JSON.parse(launchResult) : null;
  } catch {
    r = null;
  }
  const text = (v) => String(v ?? "").slice(0, 500);
  if (!r || !["ok", "hang", "boot-error", "skipped"].includes(r.state)) {
    return { state: "skipped", failed: false, lines: ["起動テストの結果がありませんでした"] };
  }
  const lines = [];
  if (r.state === "hang") lines.push(text(r.message));
  else if (r.state === "boot-error") lines.push(`ゲームを始められませんでした: ${text(r.message)}`);
  else if (r.state === "skipped") lines.push(`起動テストをとばしました（${text(r.message)}）`);
  else if (r.message) lines.push(text(r.message));
  const played = Array.isArray(r.errors) ? r.errors.slice(0, 3) : [];
  for (const e of played) lines.push(`遊んでいる途中でエラーが出ました: ${text(e)}`);
  return { state: r.state, failed: r.state === "hang" || r.state === "boot-error", lines };
}

/**
 * 起動テストに通った提出を自動でマージし、サイトを公開する。できなければ PR を残す（人がマージする）
 * @returns {Promise<{ merged: boolean, reason: string }>} reason はマージしなかったわけ（生徒の画面にも出る）
 */
async function mergeSubmission(prNumber) {
  const { member, game } = event.inputs;
  const sha = process.env.GG_SUBMIT_SHA || "";
  try {
    if (!MEMBER_ID_RE.test(member) || !GAME_ID_RE.test(game) || !/^[0-9a-f]{40}$/.test(sha))
      throw new Error("提出の情報がそろっていません");
    const files = await api("GET", `/repos/${repo}/pulls/${prNumber}/files?per_page=100`);
    const reason = manualReason({
      files,
      memberId: member,
      gameId: game,
      refs: festivalRefs(root),
    });
    if (reason) return { merged: false, reason };
    // PR ができた直後は、GitHub がまだマージできるか調べていて断ることがあるので、少し待ってやり直す
    for (let left = 4; ; left--) {
      try {
        // sha: 起動テストをしたものと違う中身になっていたら、マージしない
        await api("PUT", `/repos/${repo}/pulls/${prNumber}/merge`, { sha, merge_method: "merge" });
        break;
      } catch (err) {
        if (!left) throw err;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  } catch (err) {
    console.error("自動でマージできませんでした", err);
    return {
      merged: false,
      reason: "自動で載せられなかったので、先輩が確かめてから載ります。",
    };
  }
  await deploySite();
  return { merged: true, reason: "" };
}

/** サイトの公開を始める */
async function deploySite() {
  try {
    await api("POST", `/repos/${repo}/actions/workflows/${PAGES_WORKFLOW}/dispatches`, {
      ref: defaultBranch,
    });
  } catch (err) {
    // main には入っている。次に main が変わったときに一緒に公開される
    console.error("サイトの公開を始められませんでした", err);
    process.exitCode = 1;
  }
}

/** 起動テストの結果を、PR・Issue・中継に知らせる（PR を作ったあと。GG_STAGE=launch-report） */
async function launchReport() {
  const ticket = TICKET_RE.test(event.inputs?.ticket ?? "") ? event.inputs.ticket : "";
  if (ticket) {
    await api("DELETE", `/repos/${repo}/git/refs/heads/inbox/${ticket}`).catch((err) =>
      console.warn(`inbox/${ticket} を消せませんでした`, err.message),
    );
  }
  // チェックで止めた・失敗したときは、起動テストの結果は知らせない（提出がないので）
  const submitState = process.env.GG_SUBMIT_STATE || "";
  if (submitState !== "ok" && submitState !== "same") {
    console.log(`提出の結果が ${submitState || "(なし)"} なので、起動テストの結果は知らせません`);
    return;
  }
  const t = readLaunchTest();
  const prUrl = (process.env.GG_PR_URL || "").trim();
  const prNumber = PR_URL_RE.exec(prUrl)?.[1];
  // 起動テストができなかったとき（skipped）は、動くか分からないので人が確かめる
  const auto =
    autoMerge && ticket && prNumber && t.state === "ok" ? await mergeSubmission(prNumber) : null;
  const heading = t.failed
    ? "❌ **起動テストで止まりました。マージしないでください。**"
    : t.state === "skipped"
      ? "⚠️ **起動テストができませんでした。テストプレイで確かめてからマージしてください。**"
      : "✅ **起動テスト: 始めて、固まらずに動きました。**";
  const body = [
    heading,
    "",
    "ゲームをヘッドレスの Chrome で文化祭と同じ形で動かし、ボタンを押しながら最初の10秒ほどを遊ばせたチェックです（倍速）。",
    ...(auto?.merged ? ["", "自動でマージしました。数分でギャラリーに載ります。"] : []),
    ...(auto?.reason ? ["", `自動ではマージしません: ${auto.reason}`] : []),
    ...(t.lines.length ? ["", ...t.lines.map((l) => `- ${l}`)] : []),
  ].join("\n");
  if (prNumber) {
    await api("POST", `/repos/${repo}/issues/${prNumber}/comments`, { body });
    if (t.failed) {
      await api("POST", `/repos/${repo}/issues/${prNumber}/labels`, { labels: [LAUNCH_NG_LABEL] });
    } else {
      // 出し直して直ったときは、前の印を外す
      await api(
        "DELETE",
        `/repos/${repo}/issues/${prNumber}/labels/${encodeURIComponent(LAUNCH_NG_LABEL)}`,
      ).catch(() => {});
    }
  }
  if (event.issue) {
    await issueComment(
      event.issue.number,
      t.failed
        ? [
            "❌ **提出した作品が、起動テストで止まりました。**",
            "",
            ...t.lines.map((l) => `- ${l}`),
            "",
            "直したら、このIssueを編集して新しいZIPを貼り直してください。",
          ].join("\n")
        : t.state === "skipped"
          ? "⚠️ 起動テスト（ゲームを実際に動かすチェック）ができなかったので、先輩が遊んで確かめます。"
          : "✅ 起動テスト（ゲームを実際に動かすチェック）も通りました。",
    );
  }
  if (ticket) {
    await relayPost({
      action: "launch",
      ticket,
      state: t.state,
      // 生徒の画面にも出るので、止めた理由と注意だけ
      message: [...(t.lines.length ? ["起動テスト:", ...t.lines] : []), auto?.reason]
        .filter(Boolean)
        .join("\n"),
    });
  }
}

/** 次のジョブ（起動テストの報告）に、提出の結果を渡す */
function setOutput(result) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file || !result) return;
  const state = ["ok", "same", "ng", "error"].includes(result.state) ? result.state : "error";
  const pr = PR_URL_RE.test(result.prUrl ?? "") ? result.prUrl : "";
  // sha: PR の中身（自動でマージするとき、これと同じかを確かめる）
  const sha = pr ? git("rev-parse", "HEAD") : "";
  writeFileSync(file, `state=${state}\npr=${pr}\nsha=${sha}\n`, { flag: "a" });
}

// ---------------- 提出 ----------------

/**
 * @param {{ memberId: string, formGameId: string, files: { name: string, data: Uint8Array }[],
 *   origin: { kind: "issue", number: number } | { kind: "studio", ticket: string } }} o
 * @returns {Promise<{ state: "ok" | "same" | "ng", errors: string[], warnings: string[], prUrl?: string, folder?: string }>}
 */
async function submitWork({ memberId, formGameId, files, origin, mainSha }) {
  const work = checkWork(files, memberId, formGameId);
  const { errors, warnings, gameId } = work;
  // 鍵は「メンバーID＋作品ID」に付いているので、中継から来たものは作品IDが変わってはいけない
  if (origin.kind === "studio" && gameId && gameId !== formGameId) {
    errors.push(
      `game.js の gameId（${gameId}）が、提出した作品ID（${formGameId}）と違います。制作ページで開き直してから提出してください。`,
    );
  }
  if (errors.length) return { state: "ng", errors, warnings };

  const branch = `submission/${memberId}/${gameId}`;
  // ワンクリック提出があるときは、上書きを鍵で守るので、Issue からは新しい作品だけを受け付ける
  if (origin.kind === "issue" && relayUrl) {
    if (findWorkFolder(memberId, gameId) || (await openPr(branch))) {
      errors.push(
        `作品「${gameId}」は、もう提出されています。出し直すときは、前に提出したブラウザの制作ページで「🚀 提出する」を押してください（作品の鍵で、本人の出し直しだと確かめます）。`,
      );
      return { state: "ng", errors, warnings };
    }
  }

  await checkoutWorkBranch(branch, mainSha);
  const found = findWorkFolder(memberId, gameId);
  const parent = found ? found.slice(0, found.lastIndexOf("/")) : `games/${jstYear()}/${memberId}`;
  const folder = `${parent}/${workFolderName(gameId, work.meta.slug)}`;
  const paths = [folder];
  const notes = [];
  // 安全な名前が変わったときは、前のフォルダの名前を変える（文化祭のセットの場所も書き換える）
  if (found && found !== folder) {
    git("mv", "--", found, folder);
    paths.push(found);
    notes.push(`安全な名前が変わったので、フォルダの名前を \`${found}\` から変えました`);
    for (const f of rewriteFestival([found], folder)) {
      paths.push(f);
      notes.push(`文化祭のセット（${f}）の場所も書き換えました`);
    }
  }
  const dir = join(root, folder);
  // サムネイルが送られてこなければ（中継が前の版のときなど）、前のものを残す
  const coverFile = join(dir, COVER_FILE);
  const cover = work.cover ?? (existsSync(coverFile) ? readFileSync(coverFile) : null);
  const favorite = existsSync(join(dir, FAVORITE_FILE)); // 出し直しても、自信作のまま
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "game.js"), work.code);
  if (cover) writeFileSync(coverFile, cover);
  if (favorite) writeFileSync(join(dir, FAVORITE_FILE), "");

  const label = work.meta.title || gameId;
  const from =
    origin.kind === "issue"
      ? `#${origin.number} からの自動提出です。`
      : `制作ページからの提出です（受付番号 ${origin.ticket}）。`;
  const pr = await publish({
    branch,
    paths,
    commit: `作品の提出: ${label}（${memberId}）`,
    title: `作品の提出: ${label}（${memberId}）`,
    body: [
      from,
      "",
      playtestLink(folder),
      "",
      `- 場所: \`${folder}\``,
      `- タイトル: ${work.meta.title || "(なし)"}`,
      `- 使う操作: ${controlsText(work.meta.controls)}`,
      ...notes.map((n) => `- ${n}`),
      ...(warnings.length ? ["", "注意:", ...warnings.map((w) => `- ${w}`)] : []),
      "",
      autoMerge && origin.kind === "studio"
        ? "起動テストに通ると、自動でマージされてギャラリーに載ります。載せないほうがよい作品は、マージのあとでこの PR を Revert してください。"
        : "管理者はテストプレイで確かめてからマージしてください。マージするとギャラリーに載ります。",
      ...(origin.kind === "issue" ? ["", `Closes #${origin.number}`] : []),
    ].join("\n"),
  });
  if (!pr) {
    // 中身が同じ: PR が開いていれば、起動テストの結果はその PR に書く
    const open = await openPr(branch);
    return { state: "same", errors, warnings, folder, prUrl: open?.html_url };
  }
  return { state: "ok", errors, warnings, prUrl: pr.html_url, folder };
}

// ---------------- 作品の移動（学籍番号を直したとき） ----------------

/** 作者を新しいメンバーIDにする。自信作の数が決まりを超えるなら印を外し、生徒への知らせを返す */
function settleMoved(target, to) {
  const gamePath = join(root, target, "game.js");
  writeFileSync(gamePath, setMetaFields(readFileSync(gamePath, "utf8"), { author: to }));
  return trimFavorite(root, to, target)
    ? ["自信作にできる数を超えるので、この作品の自信作の印を外しました"]
    : [];
}

/**
 * 確かめることのない移動を、PR を作らずに main に入れる。
 * 人が確かめるなら { reason }、公開済みの作品がなければ {}、移したら { result } を返す
 */
async function moveInMain({ from, to, gameId, ticket, pending }) {
  let plan = {};
  const pushed = await pushToMain(() => {
    // やり直すときは、進んだ main で決め直す
    plan = {};
    const folder = findWorkFolder(from, gameId);
    if (!folder) return null;
    const reason = moveReason(root, {
      folder,
      pending,
      exists: Boolean(findWorkFolder(to, gameId)),
    });
    plan = { reason };
    if (reason) return null;
    const [, year, , name] = folder.split("/");
    const target = `games/${year}/${to}/${name}`;
    mkdirSync(dirname(join(root, target)), { recursive: true });
    git("mv", "--", folder, target);
    const warnings = settleMoved(target, to);
    plan = { result: { state: "ok", errors: [], warnings } };
    const label = readMeta(readFileSync(join(root, target, "game.js"), "utf8")).title || gameId;
    return {
      paths: [target],
      message: `作品の移動: ${label}（${from} → ${to}）`,
      note: `受付番号 ${ticket}`,
    };
  });
  if (pushed) await deploySite();
  return plan;
}

/**
 * from の作品を to へ移す。人が確かめなくてよいものは main に直接入れ、ほかは PR にする。
 * PR では、公開済みのフォルダは git mv し、まだマージされていない提出は中身を引き継いで、
 * submission/<to>/<作品ID> の1つの PR にまとめる。
 */
async function moveWork({ from, to, gameId, ticket }) {
  const fromBranch = `submission/${from}/${gameId}`;
  const toBranch = `submission/${to}/${gameId}`;

  // まだマージされていない、前のIDでの提出
  const fromPr = await openPr(fromBranch);
  const direct = autoMerge
    ? await moveInMain({
        from,
        to,
        gameId,
        ticket,
        pending: Boolean(fromPr || (await openPr(toBranch))),
      })
    : {};
  if (direct.result) return direct.result;

  let pending = null;
  let pendingCover = null;
  let pendingName = ""; // まだマージされていない提出のフォルダの名前
  // 前のIDの PR が、さらに前のIDのフォルダを消すものだったとき（マージされないうちに2回移した）、その場所
  const earlier = [];
  if (fromPr) {
    const files = await api("GET", `/repos/${repo}/pulls/${fromPr.number}/files?per_page=100`);
    const gameRe = /^(games\/\d{4}\/[^/]+\/([a-z0-9-]+))\/game\.js$/;
    for (const f of files) {
      const gone =
        f.status === "removed" ? f.filename : f.status === "renamed" ? f.previous_filename : "";
      const m = gameRe.exec(gone ?? "");
      if (m && gameIdOf(m[2]) === gameId) earlier.push(m[1]);
    }

    git("fetch", "--depth=1", "origin", `refs/heads/${fromBranch}`);
    const re = new RegExp(`^games/\\d{4}/${from}/([a-z0-9-]+)/game\\.js$`);
    const path = git("ls-tree", "-r", "--name-only", "FETCH_HEAD", "--", "games")
      .split("\n")
      .find((f) => gameIdOf(re.exec(f)?.[1] ?? "") === gameId);
    // 中身はそのまま使うので、git() のように前後の空白を削らない
    if (path) {
      pending = execFileSync("git", ["show", `FETCH_HEAD:${path}`], { cwd: root });
      pendingName = re.exec(path)[1];
      const cover = `${dirname(path)}/${COVER_FILE}`;
      if (git("ls-tree", "--name-only", "FETCH_HEAD", "--", cover))
        pendingCover = execFileSync("git", ["show", `FETCH_HEAD:${cover}`], { cwd: root });
    }
  }

  await checkoutWorkBranch(toBranch, git("rev-parse", "HEAD"));
  // 公開済みの前の場所: 前のIDのフォルダと、前のIDの PR が消すはずだったフォルダ
  const olds = [...new Set([findWorkFolder(from, gameId), ...earlier])].filter(
    (d) => d && d.split("/")[2] !== to && existsSync(join(root, d, "game.js")),
  );
  let target = findWorkFolder(to, gameId);
  const notes = direct.reason ? [direct.reason] : [];
  if (target) {
    // 新しいIDでもう出し直していたときは、そちらが新しいので、前のIDのものは消す・使わない
    for (const old of olds) {
      git("rm", "-r", "-q", "--", old);
      notes.push(`前のIDのフォルダ \`${old}\` は、新しいIDに同じ作品があるので消しました`);
    }
    if (pending !== null) notes.push("前のIDでのまだマージされていない提出は、使いませんでした");
  } else {
    if (olds.length) {
      const [first, ...rest] = olds;
      // 名前は、まだマージされていない提出があればそちら（安全な名前を変えたかもしれないので）
      const name = pending !== null ? pendingName : first.split("/")[3];
      target = `games/${first.split("/")[1]}/${to}/${name}`;
      mkdirSync(dirname(join(root, target)), { recursive: true });
      git("mv", "--", first, target);
      for (const old of rest) {
        git("rm", "-r", "-q", "--", old);
        notes.push(`同じ作品の前の場所 \`${old}\` も消しました`);
      }
    }
    if (pending !== null) {
      target ??= `games/${jstYear()}/${to}/${pendingName}`;
      mkdirSync(join(root, target), { recursive: true });
      writeFileSync(join(root, target, "game.js"), pending);
      if (pendingCover) writeFileSync(join(root, target, COVER_FILE), pendingCover);
      notes.push("まだマージされていなかった提出の中身も入れました");
    }
  }
  if (!target) {
    return {
      state: "same",
      errors: [],
      warnings: ["移す作品が見つからなかったので、作品の鍵だけを新しいメンバーIDに移しました"],
    };
  }

  notes.push(...settleMoved(target, to));

  // 文化祭のセットに入っていれば、場所を書き換える（games/ からの場所が書いてある）
  const changed = [target, ...olds];
  for (const f of rewriteFestival(olds, target)) {
    changed.push(f);
    notes.push(`文化祭のセット（${f}）の場所も書き換えました`);
  }

  const label = readMeta(readFileSync(join(root, target, "game.js"), "utf8")).title || gameId;
  const pr = await publish({
    branch: toBranch,
    paths: changed,
    commit: `作品の移動: ${label}（${from} → ${to}）`,
    title: `作品の移動: ${label}（${from} → ${to}）`,
    body: [
      `制作ページからの作品の移動です（受付番号 ${ticket}）。学籍番号を直した人が、作品の鍵で本人だと確かめてから送っています。`,
      "",
      playtestLink(target),
      "",
      `- 前の場所: ${olds.length ? olds.map((d) => `\`${d}\``).join("、") : "(まだマージされていない提出)"}`,
      `- 新しい場所: \`${target}\``,
      "- game.js の author を新しいメンバーIDに書き換えました",
      ...notes.map((n) => `- ${n}`),
      "",
      "マージすると、ギャラリーの作者の表示が変わります。",
    ].join("\n"),
  });

  if (fromPr) {
    await api("POST", `/repos/${repo}/issues/${fromPr.number}/comments`, {
      body: `作品が ${to} に移されたので閉じます。${pr ? `続きは ${pr.html_url} です。` : ""}`,
    });
    await api("PATCH", `/repos/${repo}/pulls/${fromPr.number}`, { state: "closed" });
    await api("DELETE", `/repos/${repo}/git/refs/heads/${fromBranch}`).catch(() => {});
  }
  if (!pr) return { state: "same", errors: [], warnings: notes };
  return { state: "ok", errors: [], warnings: notes, prUrl: pr.html_url };
}

// ---------------- 自信作 ----------------

/** 自信作の印を付け替えて、main に入れる。ほかの人の変更とぶつかったら、最新の main でやり直す */
async function markFavorites({ memberId, marks }) {
  let errors = [];
  const pushed = await pushToMain(() => {
    const done = applyFavorites(root, memberId, marks);
    errors = done.errors;
    if (!done.paths.length) return null;
    return { paths: done.paths, message: `自信作の付け替え（${memberId}）` };
  });
  if (errors.length) return { state: "ng", errors, warnings: [] };
  if (!pushed) return { state: "same", errors: [], warnings: [] };
  await deploySite();
  return { state: "ok", errors: [], warnings: [] };
}

// ---------------- 結果の知らせ方 ----------------

function relayMessage(result) {
  if (result.state === "ng") {
    return [
      ...result.errors,
      ...(result.warnings.length ? ["", "注意:", ...result.warnings] : []),
    ].join("\n");
  }
  return result.warnings.join("\n");
}

/** 中継（Apps Script）に知らせる。GG_RELAY_URL がなければログだけ */
async function relayPost(body) {
  if (!relayUrl) {
    console.log("GG_RELAY_URL がないので、中継に知らせません:", body);
    return;
  }
  const res = await fetch(relayUrl, {
    method: "POST",
    headers: { "content-type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, secret: relaySecret }),
  });
  const data = await res.json().catch(() => null);
  if (!data?.ok) throw new Error(`中継に知らせられませんでした: ${JSON.stringify(data)}`);
}

function report(ticket, result) {
  return relayPost({
    action: "report",
    ticket,
    state: result.state,
    message: result.message ?? relayMessage(result),
    prUrl: result.prUrl ?? "",
  });
}

function issueComment(number, text) {
  return api("POST", `/repos/${repo}/issues/${number}/comments`, { body: text });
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

// ---------------- Issue フォームからの提出 ----------------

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
  if ((res.status === 404 || res.status === 403) && token) {
    res = await fetch(m[0], { headers: { authorization: `Bearer ${token}` } });
  }
  if (!res.ok) return { error: `ZIPをダウンロードできませんでした（${res.status}）` };
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > LIMITS.total + 1024 * 1024) return { error: "ZIPが大きすぎます" };
  return { bytes };
}

async function fromIssue(mainSha) {
  const issue = event.issue;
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
    errors.push(
      "作品IDが正しくありません。制作ページの「📦 保存・提出」にある作品ID（例: k7q2xm4p）を書いてください",
    );
  if (errors.length) return issueComment(issue.number, failMessage(errors));

  const dl = await downloadZip(fields["ZIPファイル"] ?? "");
  if (dl.error) return issueComment(issue.number, failMessage([dl.error]));
  let files;
  try {
    files = await readZip(dl.bytes, { maxTotal: LIMITS.total + 1024 * 1024 });
  } catch (err) {
    return issueComment(issue.number, failMessage([`ZIPを開けませんでした: ${err.message}`]));
  }

  const result = await submitWork({
    memberId,
    formGameId,
    files,
    origin: { kind: "issue", number: issue.number },
    mainSha,
  });
  setOutput(result);
  if (result.state === "ng")
    return issueComment(issue.number, failMessage(result.errors, result.warnings));
  if (result.state === "same")
    return issueComment(
      issue.number,
      `ℹ️ 前回の提出と中身が同じだったので、変更はありません。（${result.folder}）`,
    );
  return issueComment(
    issue.number,
    [
      "✅ **チェックを通りました。**",
      "",
      `提出の PR: ${result.prUrl}`,
      "これから、ゲームを実際に動かす起動テストをします（1分くらい。結果はここに書きます）。",
      "先輩が遊んで確かめてからマージします。マージされるとギャラリーに載ります。",
      ...(result.warnings.length ? ["", "注意:", ...result.warnings.map((w) => `- ${w}`)] : []),
      "",
      "出し直すときは、このIssueを編集して新しいZIPを貼り直してください。",
    ].join("\n"),
  );
}

// ---------------- 中継（制作ページ）からの提出・移動・自信作 ----------------

async function fromRelay(inputs, mainSha) {
  const { mode, ticket, member, game, from } = inputs;
  if (!MEMBER_ID_RE.test(member) || !GAME_ID_RE.test(game)) {
    throw new Error(`入力が正しくありません: ${JSON.stringify(inputs)}`);
  }
  if (mode === "move") {
    if (!MEMBER_ID_RE.test(from) || from === member) throw new Error("移動元が正しくありません");
    return moveWork({ from, to: member, gameId: game, ticket });
  }
  if (mode === "favorite") {
    const marks = parseMarks(inputs.marks);
    if (!marks) throw new Error("自信作の指定が正しくありません");
    return markFavorites({ memberId: member, marks });
  }
  if (mode !== "submit") throw new Error(`知らない mode です: ${mode}`);

  return submitWork({
    memberId: member,
    formGameId: game,
    files: inboxFiles(readInbox(inputs)),
    origin: { kind: "studio", ticket },
    mainSha,
  });
}

/**
 * 中継が inbox/<受付番号> ブランチに置いた submission.json を読む
 * （起動テストのジョブも同じものを読むので、ブランチは最後の report ジョブで消す）
 */
function readInbox({ ticket, member, game }) {
  git("fetch", "--depth=1", "origin", `refs/heads/inbox/${ticket}`);
  const payload = JSON.parse(git("show", "FETCH_HEAD:submission.json"));
  if (payload.memberId !== member || payload.gameId !== game || typeof payload.code !== "string") {
    throw new Error("受け付けた中身と入力が合いません");
  }
  return payload;
}

/** 受け付けた中身を、ZIP のときと同じファイルの並びにする。サムネイルに使えないものは入れない */
function inboxFiles({ code, cover }) {
  const image = coverBytes(cover);
  return [
    { name: "game.js", data: new TextEncoder().encode(code) },
    ...(image ? [{ name: COVER_FILE, data: image }] : []),
  ];
}

/**
 * 起動テストのジョブ用: 提出された game.js を取り出してファイルに書くだけ（PR もコメントも作らない）。
 * 取り出せないときは何も書かない（チェックの本番のほうが理由を伝える）
 */
async function extract(outFile) {
  let code = null;
  if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    const inputs = event.inputs ?? {};
    if (inputs.mode !== "submit" || !TICKET_RE.test(inputs.ticket ?? "")) return;
    code = readInbox(inputs).code;
  } else {
    const fields = parseForm(event.issue?.body ?? "");
    const dl = await downloadZip(fields["ZIPファイル"] ?? "");
    if (dl.error) return;
    const files = await readZip(dl.bytes, { maxTotal: LIMITS.total + 1024 * 1024 });
    code = checkPackage(files).code;
  }
  if (typeof code === "string" && code.trim()) writeFileSync(outFile, code);
}

async function main() {
  if (process.env.GG_STAGE === "extract") return extract(process.env.GG_EXTRACT_TO || "game.js");
  if (process.env.GG_STAGE === "launch-report") return launchReport();
  git("config", "user.name", "github-actions[bot]");
  git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
  const mainSha = git("rev-parse", "HEAD");

  if (process.env.GITHUB_EVENT_NAME !== "workflow_dispatch") return fromIssue(mainSha);

  const inputs = event.inputs ?? {};
  if (!TICKET_RE.test(inputs.ticket ?? "")) throw new Error("受付番号が正しくありません");
  let result;
  try {
    result = await fromRelay(inputs, mainSha);
  } catch (err) {
    console.error(err);
    result = {
      state: "error",
      message: "自動チェックの途中で問題が起きました。先輩に知らせてください。",
    };
  }
  console.log(result);
  if (inputs.mode === "submit") setOutput(result);
  await report(inputs.ticket, result);
  if (result.state === "error") process.exitCode = 1;
}

main().catch(async (err) => {
  console.error(err);
  if (event.issue && !process.env.GG_STAGE) {
    try {
      await issueComment(
        event.issue.number,
        "⚠️ 自動チェックの途中で問題が起きました。先輩に知らせてください。",
      );
    } catch {
      // コメントもできないときはログだけ残す
    }
  }
  process.exit(1);
});
