// 制作ページに作品と素材を入れて開く、studio・studio-code・studio-controls のテスト共通の準備（読み込むと開く）
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { findChrome } from "../scripts/find-chrome.mjs";
import { noNativeDialogs } from "./studio-page.mjs";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist", "site");
if (!existsSync(join(dist, "studio", "index.html"))) {
  console.error("dist/site がありません。先に npm run build を実行してください。");
  process.exit(1);
}
const executablePath = findChrome();
if (!executablePath) {
  console.error("Chrome が見つかりません（CHROME_PATH で場所を指定できます）");
  process.exit(1);
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  const file = path.endsWith("/") ? join(path, "index.html") : path;
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
export const base = `http://127.0.0.1:${server.address().port}`;

const catalog = JSON.parse(readFileSync(join(root, "library", "catalog.json"), "utf8"));
export const [first, second, third] = catalog.assets.filter((a) => a.genre === "se");
export const songs = catalog.assets.filter((a) => a.genre === "bgm");
export const audio = (a) => readFileSync(join(root, "library", a.file));
export const game = (title, id, body) =>
  `GG.defineGame({ api: 1, gameId: "${id}", meta: { title: "${title}", slug: "test", ver: 1, author: "2026-maple-otter" }, controls: { space: "x" }, timeLimit: 30, setup(g) { ${body} } });`;
const ownAsset = (id, label, body) => ({
  id,
  label,
  ext: "ogg",
  size: 3,
  dataUrl: `data:audio/ogg;base64,${body}`,
  genre: "se",
  folder: "",
  addedAt: 1,
});
const seed = {
  projects: [
    {
      key: "p1",
      updatedAt: 2,
      gameId: "k7q2xm4p",
      code: game("作品いち", "k7q2xm4p", `g.sound.play("coin"); this.s = "${first.id}";`),
    },
    {
      key: "p2",
      updatedAt: 1,
      gameId: "m3q2xm4p",
      code: game("作品に", "m3q2xm4p", ""),
    },
  ],
  own: [ownAsset("se-mine-oaaa", "前の音", "AAAA"), ownAsset("se-mine-obbb", "前の枠", "BBBB")],
  settings: {
    "setting:memberId": "2026-maple-otter",
    "setting:studentId": "A26123",
    "setting:lastProject": "p1",
  },
};

export const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
export const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  acceptDownloads: true,
});
// ゲームの枠に渡された素材を覚えておく
await context.addInitScript(() => {
  addEventListener("message", (e) => {
    if (e.data?.type === "run") window.testAssets = e.data.assets;
  });
});
export const page = await context.newPage();
page.setDefaultTimeout(10000);
export const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(e.message));
noNativeDialogs(page, pageErrors);

/** ブラウザに保存されている中身 */
export const readAll = (target) =>
  target.evaluate(async () => {
    const db = await new Promise((ok, ng) => {
      const r = indexedDB.open("gg-studio");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const all = (name) =>
      new Promise((ok) => {
        const r = db.transaction(name).objectStore(name).getAll();
        r.onsuccess = () => ok(r.result);
      });
    const out = { projects: await all("projects"), own: await all("ownAssets") };
    db.close();
    return out;
  });
export const stored = () => readAll(page);
export const until = async (check, what) => {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`時間切れ: ${what}`);
};
export const shot = (name, target = page) => {
  if (process.env.SHOTS) return target.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
};

export const pasteWith = (button) => async (code) => {
  await page.click(button);
  await page.locator("#paste-box").waitFor();
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData("text", text);
    document
      .getElementById("paste-box")
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
  }, code);
};
export const pasteCode = pasteWith("#paste-run");
export const frameOf = () => page.frames().find((f) => f.url().includes("play.html"));
export const play = async (body) => {
  await page.click('[data-tab="projects"]');
  await page.click("#new-project");
  await pasteCode(
    `GG.defineGame({ api: 1, meta: { title: "くり返し", author: "a" }, timeLimit: 30,\n${body.startsWith("controls:") ? "" : 'controls: { space: "x" },'}\n${body}\n});`,
  );
  await page.locator("#play-status").getByText("を実行中").waitFor();
  // タイトルから始める。遅い環境では、「実行中」になってもタイトルがまだ出ていないことがあるので、出てから押す
  const phase = () => frameOf().evaluate(() => window.GG?.snapshot()?.phase ?? "loading");
  await until(async () => (await phase()) !== "loading", "タイトルが出る");
  await until(async () => {
    if ((await phase()) !== "title") return true;
    await page.locator("#stage iframe").click();
    return false;
  }, "ゲームが始まる");
};

/** 作品と素材を入れて制作ページを開き、scenes を動かす。失敗したら画面を残す */
export async function run(name, scenes) {
  const fail = join(tmpdir(), `gg-${name}-fail.png`);
  try {
    // 作品と素材を入れてから開く
    await page.goto(`${base}/config.js`);
    await page.evaluate(async ({ projects, own, settings }) => {
      await new Promise((ok, ng) => {
        const r = indexedDB.open("gg-studio", 5);
        r.onupgradeneeded = () => {
          r.result.createObjectStore("drafts");
          r.result.createObjectStore("history", { keyPath: "seq", autoIncrement: true });
          r.result.createObjectStore("projects", { keyPath: "key" });
          r.result.createObjectStore("outbox", { keyPath: "fp" });
          r.result.createObjectStore("ownAssets", { keyPath: "id" });
        };
        r.onerror = () => ng(r.error);
        r.onsuccess = () => {
          const tx = r.result.transaction(["projects", "drafts", "ownAssets"], "readwrite");
          for (const p of projects) tx.objectStore("projects").put(p);
          for (const a of own) tx.objectStore("ownAssets").put(a);
          for (const [k, v] of Object.entries(settings)) tx.objectStore("drafts").put(v, k);
          tx.oncomplete = () => {
            r.result.close();
            ok();
          };
        };
      });
    }, seed);
    await page.goto(`${base}/studio/`);
    if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });
    await scenes();
  } catch (err) {
    await page.screenshot({ path: fail }).catch(() => {});
    console.error(`画面: ${fail}`, pageErrors);
    throw err;
  } finally {
    await browser.close();
    server.close();
  }
}
