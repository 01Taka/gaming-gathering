// トップページとギャラリーを、本物のブラウザで確かめる（npm run test:browser。先に npm run build）
//   ・サムネイルのカードから、その作品が開く。遊ぶ画面は、選んだときだけ出る
//   ・「今日の1本」は日付で決まり、毎日替わる
//   ・操作のボタンで絞り込める
//   ・スマホの幅でも、横にはみ出さない
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { fromToday } from "../apps/site/works.ts";
import { findChrome } from "../scripts/find-chrome.mjs";

const dist = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "dist", "site");
const executablePath = findChrome();
if (!existsSync(join(dist, "gallery.html")) || !executablePath) {
  console.error("dist/site か Chrome がありません。先に npm run build を実行してください。");
  process.exit(1);
}
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
};
const server = createServer((req, res) => {
  const path = join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  try {
    const body = readFileSync(path.endsWith("/") ? join(path, "index.html") : path);
    res.writeHead(200, { "content-type": MIME[extname(path)] ?? "text/html" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const problems = [];
page.on("pageerror", (e) => problems.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400 && !r.url().endsWith("favicon.ico")) problems.push(r.url());
});
const shot = async (name) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
/** 見えているサムネイルが読み込めているか */
const coversLoaded = () =>
  page.waitForFunction(() => {
    const all = [...document.querySelectorAll(".cover img")].filter((i) => i.checkVisibility());
    const seen = all.filter((i) => i.getBoundingClientRect().top < innerHeight);
    return seen.length > 0 && seen.every((i) => i.complete && i.naturalWidth === 640);
  });
const noOverflow = async () =>
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "横にはみ出している",
  );
const titles = () => page.locator(".card:visible strong").allInnerTexts();

try {
  if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });

  // トップページ: 3つの入り口と、サムネイルのカード
  await page.goto(`${base}/`);
  assert.deepEqual(
    await page.locator(".door").evaluateAll((all) => all.map((a) => a.getAttribute("href"))),
    ["studio/", "gallery.html", "festival/"],
  );
  await coversLoaded();
  await shot("top");
  const first = page.locator(".card").first();
  const title = await first.locator("strong").innerText();
  await first.click();
  await page.waitForURL(/gallery\.html\?play=/);
  assert.equal(await page.innerText("#player-title"), title);
  assert.ok(await page.isHidden("#today"));
  assert.equal(await page.locator('.card[aria-current="true"] strong').innerText(), title);
  const sandbox = await page.locator("#stage iframe").getAttribute("sandbox");
  assert.equal(sandbox, "allow-scripts allow-pointer-lock");
  await page.frameLocator("#stage iframe").locator("canvas").waitFor();
  await page.waitForTimeout(500);
  await shot("gallery-play");
  console.log("トップページから遊ぶ: OK");

  // 閉じると、ゲームは止まり、今日の1本に戻る
  await page.click("#player-close");
  assert.ok(await page.isHidden("#player"));
  assert.equal(await page.locator("#stage iframe").count(), 0);
  assert.equal(new URL(page.url()).search, "");
  await coversLoaded();
  await shot("gallery");
  const today = await page.innerText("#today h2");
  assert.equal(today, title, "トップページの先頭も、今日の1本");
  await page.click("#today button");
  assert.equal(await page.innerText("#player-title"), today);
  await page.reload();
  assert.equal(await page.innerText("#player-title"), today, "開き直しても同じ作品");
  await page.goto(`${base}/gallery.html?play=games/none`);
  assert.ok(await page.isVisible("#today"), "ない作品のリンクなら、いつもの画面");
  console.log("ギャラリーで遊ぶ・閉じる: OK");

  // 今日の1本は、日本時間で日が変わると次へ進み、全部の作品に回る
  const at = (iso) => fromToday(["a", "b", "c"], Date.parse(iso))[0];
  const picks = [
    "2026-12-23T00:00",
    "2026-12-23T23:59",
    "2026-12-24T00:00",
    "2026-12-25T12:00",
  ].map((t) => at(`${t}:00+09:00`));
  assert.equal(picks[0], picks[1]);
  assert.equal(new Set(picks).size, 3);
  assert.deepEqual(fromToday([]), []);
  console.log("今日の1本: OK");

  // 絞り込み
  const all = await titles();
  assert.ok(all.includes("りんごキャッチ") && all.includes("ふうせんわり"));
  for (const kind of ["space", "shift", "mouse"]) await page.click(`#filter [value=${kind}]`);
  const moveOnly = await titles();
  assert.ok(moveOnly.includes("りんごキャッチ") && !moveOnly.includes("ふうせんわり"));
  assert.match(await page.innerText("#filter-count"), new RegExp(`${moveOnly.length} 本`));
  await shot("gallery-filter");
  await page.click("#filter [value=move]");
  assert.deepEqual(await titles(), []);
  assert.match(await page.innerText("#filter-count"), /ありません/);
  for (const kind of ["move", "space", "shift", "mouse"])
    await page.click(`#filter [value=${kind}]`);
  assert.deepEqual(await titles(), all);
  console.log("絞り込み: OK");

  // スマホの幅
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`${base}/`);
  await coversLoaded();
  await noOverflow();
  await shot("top-phone");
  await page.goto(`${base}/gallery.html`);
  await coversLoaded();
  await noOverflow();
  await shot("gallery-phone");
  await page.click("#today button");
  await noOverflow();
  assert.deepEqual(problems, []);
  console.log("スマホの幅: OK");

  // タッチの端末: 画面いっぱいに出し、横に持つとゲームを大きく出して、スティックとボタンを重ねる
  const phone = await browser.newPage({
    viewport: { width: 844, height: 340 },
    hasTouch: true,
    isMobile: true,
  });
  await phone.goto(`${base}/gallery.html?play=games/samples/ball-dodge`);
  const inside = phone.frameLocator(".player.full iframe");
  await inside.locator("canvas").waitFor();
  const boxOf = (selector) => inside.locator(selector).boundingBox();
  const layout = async () => ({
    game: await boxOf("canvas"),
    stick: await boxOf(".gg-stick"),
    space: await boxOf(".gg-space"),
  });
  const onScreen = ({ stick, space }) => {
    assert.ok(stick.x >= 0 && stick.x + stick.width < 422);
    assert.ok(space.x > 422 && space.x + space.width <= 844 && space.y + space.height <= 340);
  };
  const wide = await layout();
  onScreen(wide);
  assert.equal(Math.round(wide.game.height), 340, "高さいっぱいに出す");
  for (const box of [wide.stick, wide.space])
    assert.equal(Math.round(box.y + box.height), 340 - 24, "横持ちでは下に寄せる");
  for (const selector of ["#player-close", ".player-settings"]) {
    const box = await phone.locator(selector).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 844 && box.y + box.height <= wide.stick.y);
  }
  // 画面の小さいスマホでも、高さいっぱいのまま、ボタンが重なる
  await phone.setViewportSize({ width: 667, height: 330 });
  await phone.waitForTimeout(700);
  const small = await layout();
  assert.equal(Math.round(small.game.height), 330);
  assert.ok(small.stick.x + small.stick.width > small.game.x);
  if (process.env.SHOTS) await phone.screenshot({ path: join(process.env.SHOTS, "small.png") });
  // 設定で、ゲームの左右の外に置ける。すぐに変わる
  await phone.setViewportSize({ width: 844, height: 340 });
  await phone.click(".player-settings");
  await phone.uncheck('.touch-settings [name="overlay"]');
  await phone.click(".touch-settings button");
  await phone.waitForTimeout(700);
  const beside = await layout();
  onScreen(beside);
  assert.ok(beside.stick.x + beside.stick.width <= beside.game.x);
  assert.ok(beside.space.x >= beside.game.x + beside.game.width);
  await phone.click(".player-settings");
  await phone.check('.touch-settings [name="overlay"]');
  await phone.click(".touch-settings button");
  // 縦に持ちかえると、ゲームの下に移る
  await phone.setViewportSize({ width: 390, height: 664 });
  await phone.waitForTimeout(500);
  const tall = await layout();
  assert.equal(Math.round(tall.game.width), 390);
  assert.ok(Math.min(tall.stick.y, tall.space.y) >= tall.game.y + tall.game.height);
  // あいている所（案内の下）の、縦のまん中
  const hint = await boxOf(".gg-hint");
  const free = (hint.y + hint.height + 12 + 664) / 2;
  assert.ok(Math.abs(tall.stick.y + tall.stick.height / 2 - free) < 3);
  await phone.click("#player-close");
  assert.ok(await phone.isHidden("#player"));
  // 閉じたら、一覧をまたスクロールできる
  const from = await phone.evaluate(() => scrollY);
  await phone.mouse.wheel(0, from ? -200 : 200);
  await phone.waitForFunction((y) => scrollY !== y, from, { timeout: 3000 });
  // 縦持ちで、スティックだけ・ボタンだけの作品なら、まん中に置く。横持ちでは端のまま
  for (const [title, selector] of [
    ["いん石よけ", ".gg-stick"],
    ["だるまさんがころんだ", ".gg-space"],
  ]) {
    await phone.setViewportSize({ width: 390, height: 664 });
    await phone.locator("#groups .card", { hasText: title }).first().click();
    await inside.locator("canvas").waitFor();
    const center = async () => {
      const box = await boxOf(selector);
      return box.x + box.width / 2;
    };
    assert.ok(Math.abs((await center()) - 195) < 2, `${title}: まん中にない`);
    if (process.env.SHOTS)
      await phone.screenshot({ path: join(process.env.SHOTS, `phone${selector}.png`) });
    await phone.setViewportSize({ width: 844, height: 340 });
    await phone.waitForTimeout(300);
    assert.ok(Math.abs((await center()) - 422) > 300, `${title}: 横持ちで端にない`);
    await phone.click("#player-close");
  }
  await phone.close();
  console.log("スマホのスティックとボタン: OK");
} catch (err) {
  console.error(problems);
  throw err;
} finally {
  await browser.close();
  server.close();
}
