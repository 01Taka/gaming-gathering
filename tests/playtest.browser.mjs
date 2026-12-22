// マージ前の提出を遊ぶページ（playtest.html）を、本物のブラウザで動かして確かめる（npm run test:browser。先に npm run build）
//   ・提出用のブランチの game.js と、使っているライブラリの素材を読んで動かす
//   ・スマホの画面のボタンがキーのかわりになる
//   ・エラーと終わらないくり返しを知らせる
//   ・決まった形でないリンクと、ない提出を断る
// GitHub には本当にはつながず、答えをこのテストが返す
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { findChrome } from "../scripts/find-chrome.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist", "site");
if (!existsSync(join(dist, "playtest.html"))) {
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
  const file = join(dist, new URL(req.url, "http://x").pathname);
  if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const repo = /"repo": "([^"]+)"/.exec(readFileSync(join(dist, "config.js"), "utf8"))[1];
const catalog = JSON.parse(readFileSync(join(root, "library", "catalog.json"), "utf8"));
const se = catalog.assets.find((a) => a.genre === "se").id;
const define = (title, body) =>
  `GG.defineGame({ api: 1, meta: { title: "${title}", author: "2026-maple-otter" }, timeLimit: 30, ${body} });`;
const WORKS = {
  k7q2xm4p: define(
    "ボタン",
    `setup(g) { window.testSe = "${se}"; }, update(g) { for (const k of ["up", "down", "left", "right", "space", "shift"]) if (g.input.isDown(k)) (window.testKeys ||= {})[k] = true; window.testOld = g.input.isDown("a") === g.input.isDown("space") && g.input.isDown("b") === g.input.isDown("shift"); }`,
  ),
  m3q2xm4p: define("エラー", "\nupdate(g) { nothing.x = 1; }"),
  q3q2xm4p: define("ジャンプ", 'controls: "space", update(g) {}'),
  n3q2xm4p: define("くり返し", "\nupdate(g) { while (true) {} }"),
};
const pathOf = (id) => `games/2026/2026-maple-otter/${id}-test`;

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
// 画面の倍率（deviceScaleFactor）は変えない。別のプロセスで動く sandbox の枠には正しく伝わらず、作品がずれて表示される
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
await context.addInitScript(() => {
  addEventListener("message", (e) => {
    if (e.data?.type === "run") window.testAssets = e.data.assets;
  });
});
const asked = [];
await context.route(/^https:/, (route) => {
  const url = route.request().url();
  asked.push(url);
  const id = Object.keys(WORKS).find(
    (k) =>
      url ===
      `https://raw.githubusercontent.com/${repo}/refs/heads/submission/2026-maple-otter/${k}/${pathOf(k)}/game.js`,
  );
  return route.fulfill({
    status: id ? 200 : 404,
    headers: { "access-control-allow-origin": "*" },
    contentType: "text/plain; charset=utf-8",
    body: id ? WORKS[id] : "404: Not Found",
  });
});

const open = async (game) => {
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("console", (m) => m.type() === "warning" && console.log("  画面:", m.text()));
  page.on("pageerror", (e) => console.log("  画面のエラー:", e.message));
  await page.goto(`${base}/playtest.html?game=${encodeURIComponent(game)}`);
  return page;
};
/** 作品が動いている枠 */
async function gameFrame(page) {
  for (let i = 0; i < 100; i++) {
    const f = page.frames().find((x) => x.url().includes("play.html"));
    if (f) return f;
    await page.waitForTimeout(100);
  }
  throw new Error("作品の枠が開きません");
}

/** タイトルが出るまで少しかかるので、始まるまで画面をタップする */
async function startGame(page, started) {
  for (let i = 0; i < 40; i++) {
    if (await started()) return;
    await page.locator("#stage iframe").tap();
    await page.waitForTimeout(500);
  }
  throw new Error("作品が始まりません");
}

try {
  // 動く作品: タイトル・素材・スマホのボタン
  const page = await open(pathOf("k7q2xm4p"));
  await page.locator("#title").filter({ hasText: "ボタン" }).waitFor();
  await page.locator("#stage iframe").waitFor();
  assert.equal(
    await page.locator("#stage iframe").getAttribute("sandbox"),
    "allow-scripts allow-pointer-lock",
  );
  const frame = await gameFrame(page);
  await frame.waitForFunction((id) => window.testAssets?.[id], se);
  await startGame(page, () => frame.evaluate(() => !!window.testSe));
  const cdp = await context.newCDPSession(page);
  for (const [name, label] of [
    ["up", "▲"],
    ["down", "▼"],
    ["left", "◀"],
    ["right", "▶"],
    ["space", "スペース"],
    ["shift", "シフト"],
  ]) {
    const button = page.locator("#pad button").getByText(label, { exact: true });
    const box = await button.boundingBox();
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await frame.waitForFunction((k) => window.testKeys?.[k], name);
    assert.ok(await frame.evaluate(() => window.testOld)); // 前のボタン名（a・b）も同じに動く
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // 指を離したら、押したままにならない
    await page.waitForTimeout(300);
    await frame.evaluate(() => (window.testKeys = {}));
    await page.waitForTimeout(300);
    assert.deepEqual(await frame.evaluate(() => window.testKeys), {});
  }
  // すばやく叩いても、押したことになる
  await page.locator('#pad [data-key="Space"]').tap();
  await frame.waitForFunction(() => window.testKeys?.space);
  assert.ok(await page.locator("#error").isHidden());
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "playtest.png") });
  await page.close();
  console.log("マージ前の作品を遊ぶ: OK");

  for (const [id, text] of [
    ["m3q2xm4p", "エラーで止まりました"],
    ["n3q2xm4p", "くり返し"],
  ]) {
    const bad = await open(pathOf(id));
    await startGame(bad, () => bad.locator("#error").isVisible());
    await bad.locator("#error").filter({ hasText: text }).waitFor();
    await bad.close();
  }
  console.log("エラーと終わらないくり返しを知らせる: OK");

  const missing = await open(pathOf("p3q2xm4p"));
  await missing.locator("#status").filter({ hasText: "見つかりません" }).waitFor();
  await missing.close();
  asked.length = 0;
  for (const bad of [
    "",
    "games/samples/apple-catch",
    "games/2026/2026-maple-otter/../../x/k7q2xm4p-test",
    "https://example.com/k7q2xm4p-test",
    `${pathOf("k7q2xm4p")}?x`,
  ]) {
    const p = await open(bad);
    await p.locator("#status").filter({ hasText: "リンクが正しくありません" }).waitFor();
    await p.close();
  }
  assert.deepEqual(asked, []);
  console.log("ない提出と、正しくないリンクを断る: OK");

  // 使う操作が決まっている作品では、使わないボタンを出さない
  const few = await open(pathOf("q3q2xm4p"));
  await few.locator("#title").filter({ hasText: "ジャンプ" }).waitFor();
  assert.deepEqual(await few.locator("#pad button:visible").allInnerTexts(), ["スペース"]);
  await few.close();

  // ギャラリーの絞り込み
  const gallery = await context.newPage();
  await gallery.goto(`${base}/gallery.html`);
  const titles = () => gallery.locator(".card:visible strong").allInnerTexts();
  const all = await titles();
  assert.ok(all.includes("りんごキャッチ") && all.includes("ふうせんわり"));
  for (const kind of ["space", "shift", "mouse"]) await gallery.uncheck(`#filter [value=${kind}]`);
  const moveOnly = await titles();
  assert.ok(moveOnly.includes("りんごキャッチ") && !moveOnly.includes("ふうせんわり"));
  assert.ok(moveOnly.length < all.length);
  if (process.env.SHOTS) await gallery.screenshot({ path: join(process.env.SHOTS, "gallery.png") });
  await gallery.close();
  console.log("使わないボタンを隠す・ギャラリーの絞り込み: OK");
} catch (err) {
  console.error(err);
  if (process.env.SHOTS)
    await context.pages()[0]?.screenshot({ path: join(process.env.SHOTS, "playtest-ng.png") });
  for (const p of context.pages()) console.error(await p.locator("main").innerText());
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
