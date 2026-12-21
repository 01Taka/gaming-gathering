// 提出された game.js を、本物のブラウザ（ヘッドレスの Chrome）で文化祭と同じ形で動かして確かめる。
//   node scripts/launch-test.mjs <game.js のファイル>
// 結果を1行の JSON で標準出力に出す:
//   { state: "ok" | "hang" | "boot-error" | "skipped", message, errors: string[] }
//   hang       … 無限ループなどで画面が固まった（提出を止める）
//   boot-error … 起動できなかった（エンジンの「読み込めませんでした」）
//   skipped    … ブラウザが見つからないなどで、テストできなかった
// 作品のコードは生徒が書いたものなので、提出のスクリプトは GitHub のトークンを渡さずにこれを別のプロセスで動かす。
// 作品は data URL の素材だけを使い、ネットにはつながない。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { libraryIdsIn } from "../apps/studio/library.js";
import { ASSET_TYPES, extOf } from "../apps/studio/rules.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 画面が固まったとみなす時間（この間、ページが1度も返事をしない）
const HANG_MS = 8000;
// 起動（タイトル画面）まで待つ時間
const READY_MS = 20000;
// 遊ぶ時間の上限（timeLimit が長くても、ここで打ち切る）
const MAX_PLAY_SEC = 100;
// ゲームの時間を何倍の速さで進めるか（テストを短くするため）
const SPEED = 2;
// タイトル（文化祭では6秒で始まる）・カウントダウン・結果画面の分（ゲームの時間で）
const EXTRA_SEC = 15;
// 押すボタン（code と、Phaser が見る keyCode）
const KEYS = [
  ["ArrowLeft", 37],
  ["ArrowRight", 39],
  ["ArrowUp", 38],
  ["ArrowDown", 40],
  ["Space", 32],
  ["KeyX", 88],
];

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/opt/pw-browsers/chromium",
].filter(Boolean);

function out(result) {
  // 次のジョブに1行で渡すので、長くしない
  const short = {
    ...result,
    message: String(result.message ?? "").slice(0, 500),
    errors: (result.errors ?? []).slice(0, 5).map((e) => String(e).slice(0, 300)),
  };
  process.stdout.write(JSON.stringify(short) + "\n");
}

/** 使っているライブラリの素材を data URL で入れる（ビルドの assets.js と同じ） */
function assetsScript(code) {
  const catalog = JSON.parse(readFileSync(join(root, "library/catalog.json"), "utf8"));
  const byId = new Map(catalog.assets.map((a) => [a.id, a]));
  const entries = {};
  for (const id of libraryIdsIn(code, catalog)) {
    const file = join(root, "library", byId.get(id).file);
    const mime = ASSET_TYPES[extOf(file)].mime;
    entries[id] = `data:${mime};base64,${readFileSync(file).toString("base64")}`;
  }
  return `GG.addAssets(${JSON.stringify(entries)});\n`;
}

/** 外側のページ（作品からの連絡を集める）と、作品を動かす中のページを作る */
function makePages(dir, code) {
  writeFileSync(join(dir, "gg-engine.js"), readFileSync(join(root, "dist/engine/gg-engine.js")));
  writeFileSync(join(dir, "assets.js"), assetsScript(code));
  writeFileSync(join(dir, "game.js"), code);
  writeFileSync(
    join(dir, "runner.html"),
    `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#000}#gg-root{width:100vw;height:100vh}</style>
<div id="gg-root"></div>
<script src="gg-engine.js"></script>
<script>GG.config({ mode: "festival", player: 1, speed: ${SPEED} });</script>
<script src="assets.js"></script>
<script src="game.js"></script>
<script>GG.boot();</script>`,
  );
  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}iframe{border:0;width:1280px;height:720px}</style>
<script>
  window.__gg = [];
  addEventListener("message", (e) => {
    if (e.data && e.data.source === "gg") window.__gg.push(e.data);
  });
</script>
<iframe id="frame" src="runner.html" allow="autoplay"></iframe>`,
  );
}

/** timeout ミリ秒のうちに終わらなければ "timeout" を返す */
function within(ms, promise) {
  return Promise.race([
    promise.then(
      (v) => ({ ok: true, v }),
      (err) => ({ ok: false, err }),
    ),
    new Promise((r) => setTimeout(() => r("timeout"), ms)),
  ]);
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    out({ state: "skipped", message: "game.js の場所がありません", errors: [] });
    return;
  }
  let chromium;
  try {
    ({ chromium } = await import("playwright-core"));
  } catch {
    out({
      state: "skipped",
      message: "playwright-core がありません（npm ci を忘れた？）",
      errors: [],
    });
    return;
  }
  const { existsSync } = await import("node:fs");
  const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
  if (!executablePath) {
    out({ state: "skipped", message: "Chrome が見つかりません", errors: [] });
    return;
  }
  if (!existsSync(join(root, "dist/engine/gg-engine.js"))) {
    out({
      state: "skipped",
      message: "エンジンがビルドされていません（npm run gg:engine）",
      errors: [],
    });
    return;
  }

  const code = readFileSync(file, "utf8");
  const timeLimit = Math.min(90, Number(/\btimeLimit\s*:\s*(\d+)/.exec(code)?.[1]) || 60);
  const dir = mkdtempSync(join(tmpdir(), "gg-launch-"));
  makePages(dir, code);

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    // 音は鳴らさない。作品のページはファイルから開く
    args: [
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      "--allow-file-access-from-files",
    ],
  });
  let result;
  try {
    result = await run(browser, dir, timeLimit);
  } finally {
    // 固まったページがあっても、ブラウザごと止める
    await within(5000, browser.close());
    rmSync(dir, { recursive: true, force: true });
  }
  out(result);
  // ブラウザの後片付けを待たずに終える
  process.exit(0);
}

async function run(browser, dir, timeLimit) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // 読み込みで固まる作品もあるので、読み込みの終わりは待たない
  await page.goto(pathToFileURL(join(dir, "index.html")).href, { waitUntil: "commit" });
  const messages = async () => {
    const r = await within(
      HANG_MS,
      page.evaluate(() => window.__gg.splice(0)),
    );
    return r === "timeout" ? null : r.ok ? r.v : [];
  };
  const frame = () => page.frames().find((f) => f !== page.mainFrame());
  // 中のページ（作品）が返事をするか。無限ループのときは返事が来ない
  const alive = async () => {
    const f = frame();
    if (!f) return true;
    const r = await within(
      HANG_MS,
      f.evaluate(() => 1),
    );
    return r !== "timeout";
  };
  const seen = [];
  const take = async () => {
    const list = await messages();
    if (list === null) return false;
    seen.push(...list);
    return true;
  };
  const hang = (when) => ({
    state: "hang",
    message: `${when}、ゲームが固まりました（${HANG_MS / 1000}秒以上、画面が止まったまま）。無限ループ（終わらない while や for）がないか確かめてください。`,
    errors,
  });
  const bootError = () => {
    const e = seen.find((m) => m.type === "error" && m.code === 400);
    return e ? { state: "boot-error", message: String(e.message || ""), errors } : null;
  };

  // 1) 起動（タイトル画面）まで
  const start = Date.now();
  while (!seen.some((m) => m.type === "ready")) {
    if (!(await alive()) || !(await take())) return hang("起動するときに");
    const failed = bootError();
    if (failed) return failed;
    if (Date.now() - start > READY_MS) {
      return {
        state: "ok",
        message: "起動の合図が来ませんでした（テストを打ち切りました）",
        errors,
      };
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  // 2) 遊ぶ: ボタンを適当に押しながら、終わる（結果が出る）まで
  const playUntil = Date.now() + ((Math.min(timeLimit, MAX_PLAY_SEC) + EXTRA_SEC) * 1000) / SPEED;
  let i = 0;
  while (Date.now() < playUntil) {
    const f = frame();
    if (f) {
      const key = KEYS[i++ % KEYS.length];
      // 固まったページにキーを送ると返事を待ち続けるので、時間で区切る
      const pressed = await within(
        HANG_MS,
        f.evaluate(([code, keyCode]) => {
          for (const type of ["keydown", "keyup"]) {
            const e = new KeyboardEvent(type, { code, key: code, bubbles: true });
            Object.defineProperty(e, "keyCode", { get: () => keyCode });
            Object.defineProperty(e, "which", { get: () => keyCode });
            window.dispatchEvent(e);
          }
        }, key),
      );
      if (pressed === "timeout") return hang("遊んでいる途中で");
    }
    if (!(await alive()) || !(await take())) return hang("遊んでいる途中で");
    if (seen.some((m) => m.type === "result")) break;
    const runtimeError = seen.find((m) => m.type === "error");
    if (runtimeError) {
      errors.push(String(runtimeError.message || "エラー"));
      break;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return { state: "ok", message: "", errors };
}

main().catch((err) => {
  out({ state: "skipped", message: `テストの途中で問題が起きました: ${err.message}`, errors: [] });
  process.exit(0);
});
