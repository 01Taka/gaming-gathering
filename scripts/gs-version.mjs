// Apps Script（tools/*/Code.gs）を変えたのに、先頭の VERSION を変え忘れた PR を止める。
// Code.gs は手で貼って更新するので、シートに残る版だけが「本番で動いているのはどれか」の手がかりになる。
// 使い方: node scripts/gs-version.mjs <比べる相手（例: origin/main）>
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// 版を付けない Code.gs（文章をそのまま残すだけで、版による違いがほとんどない。taka01）
const NO_VERSION = ["tools/feedback-sheet/Code.gs"];

/** 版: 日付か、同じ日の2回目からは「日付.番号」。比べられる形 [日付, 番号] にして返す。なければ null */
function readVersion(code) {
  const m = /^const VERSION = "(\d{4}-\d\d-\d\d)(?:\.(\d+))?";/m.exec(code);
  return m && [m[1], Number(m[2] ?? 1)];
}

/**
 * @param {string | null} before 変える前の中身（新しいファイルなら null）
 * @param {string} after 変えたあとの中身
 * @returns {string} 直すこと。問題がなければ ""
 */
export function versionProblem(before, after) {
  const now = readVersion(after);
  if (!now) return '先頭に const VERSION = "2026-12-25"; の形で、日付の版を書いてください';
  if (before === null || before === after) return "";
  const old = readVersion(before);
  if (!old || now[0] > old[0] || (now[0] === old[0] && now[1] > old[1])) return "";
  return `中身を変えたので、VERSION を前（${old[0]}${old[1] > 1 ? `.${old[1]}` : ""}）より新しくしてください。同じ日なら "${old[0]}.${old[1] + 1}" にします`;
}

function main(base) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  if (!base) throw new Error("比べる相手を指定してください（例: origin/main）");
  const old = new Set(git("ls-tree", "-r", "--name-only", base, "tools").split("\n"));
  const files = git("ls-files", "tools")
    .split("\n")
    .filter((f) => f.endsWith(".gs") && !NO_VERSION.includes(f) && existsSync(f));
  for (const file of files) {
    const before = old.has(file) ? git("show", `${base}:${file}`) : null;
    const problem = versionProblem(before, readFileSync(file, "utf8"));
    console.log(`${file}: ${problem || "OK"}`);
    if (problem) process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv[2]);
