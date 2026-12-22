// 表紙（cover.jpg）を自動で撮る。ヘッドレスの Chrome の中で作品を自動で遊び、3枚のうち1枚を選ぶ。
//   node scripts/shoot-cover.mjs <game.js のファイル> <書き出すファイル>
//   node scripts/shoot-cover.mjs --missing    … games/ のうち、表紙のない作品をまとめて撮る
// 先に npm run gg:engine がいる。撮れなければ何も書かず、終了コード 1 で終わる。
// 作品のコードは生徒が書いたものなので、sandbox 付きの枠の中で動かし、返ってきた画像は形を確かめてから書く。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { COVER_FILE, coverBytes } from "../apps/studio/rules.js";
import { listGameRefs } from "./festival-config.mjs";
import { findChrome } from "./find-chrome.mjs";
import { libraryAssets } from "./library-assets.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LIMIT_MS = 45 * 1000;

/** 枠の中のページ。エンジンと作品は大きいので、文化祭プレイヤーと同じように、開いたあとに渡す */
const FRAME_HTML = `<!doctype html><meta charset="utf-8"><body style="margin:0"><div id="gg-root" style="width:100vw;height:100vh"></div>
<script>
  addEventListener("message", ({ data }) => {
    const run = (code) => {
      const s = document.createElement("script");
      s.textContent = code;
      document.body.append(s);
    };
    run(data.engine);
    GG.config({ mode: "studio", capture: true });
    GG.addAssets(data.assets);
    run(data.code);
    GG.boot();
  }, { once: true });
</script>`;

/** 作品を自動で遊んで、表紙にする1枚（JPEG のバイト列）を返す。撮れなければ null */
async function shoot(browser, engine, code) {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } });
  try {
    const page = await context.newPage();
    // about:blank の中に sandbox の枠を作ると Chrome が落ちるので、空のページを開いておく（ネットにはつながない）
    await context.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "" }));
    await page.goto("http://cover.invalid/");
    const run = page.evaluate(
      ({ html, limit, work }) =>
        new Promise((resolve) => {
          const shots = [];
          const frame = document.createElement("iframe");
          frame.setAttribute("sandbox", "allow-scripts");
          frame.style.cssText = "position:fixed;inset:0;width:640px;height:360px;border:0";
          addEventListener("message", (e) => {
            if (e.source !== frame.contentWindow || e.data?.source !== "gg") return;
            if (e.data.type === "shot") shots.push(String(e.data.image));
            if (shots.length >= 3 || ["shots-done", "error"].includes(e.data.type)) resolve(shots);
          });
          setTimeout(() => resolve(shots), limit);
          frame.onload = () => frame.contentWindow.postMessage(work, "*");
          frame.srcdoc = html;
          document.body.append(frame);
        }),
      { html: FRAME_HTML, limit: LIMIT_MS, work: { engine, code, assets: libraryAssets(code) } },
    );
    // 無限ループで返事が来ないときも、時間で切り上げる
    const giveUp = new Promise((r) => setTimeout(r, LIMIT_MS + 5000, []).unref());
    const shots = (await Promise.race([run.catch(() => []), giveUp])).map(coverBytes);
    // いろいろなものが写っている絵ほど、JPEG は大きくなる
    return shots.filter(Boolean).sort((a, b) => b.length - a.length)[0] ?? null;
  } finally {
    await Promise.race([context.close(), new Promise((r) => setTimeout(r, 3000))]);
  }
}

const [from, to] = process.argv.slice(2);
const gameDir = (ref) => join(root, "games", ref);
const jobs =
  from === "--missing"
    ? listGameRefs(join(root, "games"))
        .filter((ref) => !existsSync(join(gameDir(ref), COVER_FILE)))
        .map((ref) => [join(gameDir(ref), "game.js"), join(gameDir(ref), COVER_FILE)])
    : [[from, to]];
if (jobs.some(([a, b]) => !a || !b)) {
  console.error("使い方: node scripts/shoot-cover.mjs <game.js> <書き出すファイル>");
  process.exit(1);
}

const engine = readFileSync(join(root, "dist/engine/gg-engine.js"), "utf8");
const { chromium } = await import("playwright-core");
const browser = await chromium.launch({ executablePath: findChrome(), args: ["--mute-audio"] });
let failed = 0;
async function worker() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const bytes = await shoot(browser, engine, readFileSync(job[0], "utf8")).catch((err) => {
      console.error(err);
      return null;
    });
    if (bytes) writeFileSync(job[1], bytes);
    else failed++;
    console.log(`${bytes ? "ok  " : "撮れませんでした"} ${job[1]}`);
  }
}
await Promise.all([worker(), worker(), worker()]);
// 固まったページがあっても、ブラウザの後片付けを待ち続けない
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
process.exit(failed ? 1 : 0);
