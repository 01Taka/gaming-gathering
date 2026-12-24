// 制作ページを本物のブラウザで開く、テスト共通の準備（studio-*.browser.mjs が使う）
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";

import { chromium } from "playwright-core";

import { findChrome } from "../scripts/find-chrome.mjs";

const dist = resolve(import.meta.dirname, "..", "dist", "site");
export const RELAY = "https://script.google.com/macros/s/test/exec";
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".ogg": "audio/ogg", // これがないと、エンジンが音として読み込まない
};

export async function until(check, what, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`時間切れ: ${what}`);
}

/** 確認や警告の画面で、ボタンを押す（label がなければ、1つだけのボタン）。出ていた文章を返す */
export async function choose(page, label) {
  const dialog = page.locator("#choice-dialog");
  await dialog.waitFor();
  const text = await dialog.locator("#choice-message").innerText();
  await dialog.getByRole("button", label && { name: label, exact: true }).click();
  return text;
}

/** ブラウザの alert・confirm・prompt は使わない。出たら errors に入れて、テストを失敗にする */
export const noNativeDialogs = (page, errors) =>
  page.on("dialog", (d) => {
    errors.push(`ブラウザの画面が出ました: ${d.message()}`);
    d.dismiss().catch(() => {});
  });

/** 開いてある制作ページの保存場所（IndexedDB）に、1つ書き込む */
export const putStored = (page, store, value, key) =>
  page.evaluate(
    async ({ store, value, key }) => {
      const db = await new Promise((ok) => {
        const r = indexedDB.open("gg-studio");
        r.onsuccess = () => ok(r.result);
      });
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value, key);
      await new Promise((ok) => (tx.oncomplete = ok));
      db.close();
    },
    { store, value, key },
  );

/** dist/site を配るサーバーとブラウザを用意する。ワンクリック提出は、にせの中継（onRelay）につなぐ */
export async function openBrowser({ onRelay } = {}) {
  const executablePath = findChrome();
  if (!existsSync(join(dist, "studio", "index.html")) || !executablePath) {
    console.error("先に npm run build を実行してください（Chrome もいります）。");
    process.exit(1);
  }
  const server = createServer((req, res) => {
    const path = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
    const file = path.endsWith("/") ? join(path, "index.html") : path;
    if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    if (onRelay && path.endsWith("config.js"))
      return res.end(readFileSync(file) + `;GG_SITE.submitUrl = "${RELAY}";`);
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });

  /** 作品と設定を入れてから、制作ページを開く（作品の cover: true は、黒いサムネイルになる。site は config.js の値の上書き、device は画面の大きさなど）。ほかの場面と混ざらないよう、毎回まっさらなブラウザにする */
  async function openStudio({ projects = [], settings = {}, site, device } = {}) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      ...device,
    });
    if (onRelay)
      await context.route(`${RELAY}**`, (route) =>
        route.fulfill({
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(onRelay(JSON.parse(route.request().postData()))),
        }),
      );
    if (site)
      await context.addInitScript((site) => {
        let value;
        Object.defineProperty(window, "GG_SITE", {
          get: () => value,
          set: (v) => {
            value = { ...v, ...site };
          },
        });
      }, site);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    noNativeDialogs(page, errors);
    await page.goto(`${base}/config.js`);
    await page.evaluate(
      async ({ projects, settings }) => {
        const db = await new Promise((ok, ng) => {
          const r = indexedDB.open("gg-studio", 5);
          r.onupgradeneeded = () => {
            r.result.createObjectStore("drafts");
            r.result.createObjectStore("history", { keyPath: "seq", autoIncrement: true });
            r.result.createObjectStore("projects", { keyPath: "key" });
            r.result.createObjectStore("outbox", { keyPath: "fp" });
            r.result.createObjectStore("ownAssets", { keyPath: "id" });
          };
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ng(r.error);
        });
        const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
        canvas.getContext("2d").fillRect(0, 0, 640, 360);
        const cover = { image: canvas.toDataURL("image/jpeg") };
        const tx = db.transaction(["projects", "drafts"], "readwrite");
        for (const p of projects)
          tx.objectStore("projects").put(p.cover === true ? { ...p, cover } : p);
        for (const [k, v] of Object.entries(settings))
          tx.objectStore("drafts").put(v, `setting:${k}`);
        await new Promise((ok) => (tx.oncomplete = ok));
        db.close();
      },
      { projects, settings },
    );
    await page.goto(`${base}/studio/`);

    return {
      page,
      errors,
      /** ブラウザに保存されている作品 */
      saved: () =>
        page.evaluate(async () => {
          const db = await new Promise((ok) => {
            const r = indexedDB.open("gg-studio");
            r.onsuccess = () => ok(r.result);
          });
          const all = await new Promise((ok) => {
            const r = db.transaction("projects").objectStore("projects").getAll();
            r.onsuccess = () => ok(r.result);
          });
          db.close();
          return all;
        }),
      code: () => page.inputValue("#code"),
      // スマホの幅では、隠れていることもある
      playing: () =>
        page.locator("#play-status").getByText("を実行中").waitFor({ state: "attached" }),
      /** 「貼り付けて実行」で貼る */
      async paste(text, button = "#paste-run") {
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
        }, text);
      },
      close: () => context.close(),
      fail: () => page.screenshot({ path: join(tmpdir(), "gg-studio-fail.png") }).catch(() => {}),
    };
  }

  return {
    openStudio,
    async close() {
      await browser.close();
      server.close();
    },
  };
}
