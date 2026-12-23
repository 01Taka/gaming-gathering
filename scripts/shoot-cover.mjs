// games/ のうち、サムネイル（cover.jpg）のない作品のものを、制作ページと同じやり方で撮る（npm run covers）。
// ヘッドレスの Chrome の中で適当に遊び、終わる0.5秒前を1枚撮る。先に npm run gg:engine がいる。
// 作品のコードは生徒が書いたものなので、sandbox 付きの枠の中で動かし、返ってきた画像は形を確かめてから書く。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { COVER_FILE, coverBytes } from "../packages/shared/src/index.ts";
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
    GG.config({ mode: "studio", capture: "random" });
    GG.addAssets(data.assets);
    run(data.code);
    GG.boot();
  }, { once: true });
</script>`;

/** 作品を自動で遊んで、サムネイルにする1枚（JPEG のバイト列）を返す。撮れなければ null */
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
          const frame = document.createElement("iframe");
          frame.setAttribute("sandbox", "allow-scripts");
          frame.style.cssText = "position:fixed;inset:0;width:640px;height:360px;border:0";
          addEventListener("message", (e) => {
            if (e.source !== frame.contentWindow || e.data?.source !== "gg") return;
            if (e.data.type === "shot") resolve(String(e.data.image));
          });
          setTimeout(() => resolve(""), limit);
          frame.onload = () => frame.contentWindow.postMessage(work, "*");
          frame.srcdoc = html;
          document.body.append(frame);
        }),
      { html: FRAME_HTML, limit: LIMIT_MS, work: { engine, code, assets: libraryAssets(code) } },
    );
    // 無限ループで返事が来ないときも、時間で切り上げる
    const giveUp = new Promise((r) => setTimeout(r, LIMIT_MS + 5000, "").unref());
    return coverBytes(await Promise.race([run.catch(() => ""), giveUp]));
  } finally {
    await Promise.race([context.close(), new Promise((r) => setTimeout(r, 3000))]);
  }
}

const jobs = listGameRefs(join(root, "games"))
  .map((ref) => join(root, "games", ref))
  .filter((dir) => !existsSync(join(dir, COVER_FILE)));

const engine = readFileSync(join(root, "dist/engine/gg-engine.js"), "utf8");
const { chromium } = await import("playwright-core");
const browser = await chromium.launch({ executablePath: findChrome(), args: ["--mute-audio"] });
let failed = 0;
async function worker() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const bytes = await shoot(browser, engine, readFileSync(join(job, "game.js"), "utf8")).catch(
      (err) => {
        console.error(err);
        return null;
      },
    );
    if (bytes) writeFileSync(join(job, COVER_FILE), bytes);
    else failed++;
    console.log(`${bytes ? "ok  " : "撮れませんでした"} ${job}`);
  }
}
await Promise.all([worker(), worker(), worker()]);
// 固まったページがあっても、ブラウザの後片付けを待ち続けない
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
process.exit(failed ? 1 : 0);
